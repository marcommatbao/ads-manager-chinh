import { performance } from "node:perf_hooks";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Socket } from "node:net";
const state = vi.hoisted(() => ({ token:"", members:[] as unknown[], collector:vi.fn(), open:vi.fn(), query:vi.fn(), mapping:"1", policyRevision:"server-policy-v1" }));
vi.mock("../lib/automation/policy",()=>({readAutomationPolicy:()=>({version:state.policyRevision})}));
vi.mock("../lib/google-ads-client",()=>({GOOGLE_CUSTOMER_IDS:new Proxy({}, {get:()=>state.mapping}),getGoogleAdsCustomer:()=>({query:state.query})}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>state.token?{value:state.token}:undefined})}));
vi.mock("node:fs",async importOriginal=> { const fs=await importOriginal<typeof import("node:fs")>(); return {...fs,readFileSync:(p: string,...args: unknown[])=>String(p).endsWith("/data/team-members.json")?JSON.stringify(state.members):Reflect.apply(fs.readFileSync,fs,[p,...args])}; });
vi.mock("../lib/team",()=>({getMember:async(id:string)=>state.members.find((m:unknown)=>(m as {id:string}).id===id)??null}));
vi.mock("../lib/automation/human-approval",async importOriginal=>({...await importOriginal<typeof import("../lib/automation/human-approval")>(),collectHumanBudget:state.collector,openHumanCoordinator:state.open}));
import { createSessionToken, type SessionUser } from "../lib/auth";
import { ExecutionCoordinator, initializeCoordinatorOffline, V1_SCHEMA, V2_ADDITIONS } from "../lib/automation/execution-coordinator";
import { migrateCoordinatorHumanOffline } from "../lib/automation/execution-coordinator-migration";
import { createHumanApprovalService, executeRegisteredHumanBudget } from "../lib/automation/human-approval";
import { POST } from "../app/api/automation/human-approval/route";
let dir:string, file:string, c:ExecutionCoordinator;
const user:SessionUser={id:"human",name:"Human",email:"human@matbao.com",role:"super_admin",companies:["MBC"]};
const member=()=>({...user,company_access:["MBC"],status:"active",is_active:true,session_version:0});
const input=()=>({operation:"prepare",company:"MBC",accountId:"1",campaignId:"2",proposedBudgetMinor:110,currency:"USD",moneyScale:1000000,expiresAt:new Date(Date.now()+300000).toISOString(),limits:{maxMutationsPerDay:2,maxMutationsPerRun:1,cooldownHours:1,maxAbsoluteBudgetDeltaPerDayMinor:20,maxAbsoluteBudgetDeltaPerRunMinor:10}});
const evidence=()=>({budget:{company:"MBC",provider:"google" as const,accountId:"1",campaignId:"2",budgetResource:"customers/1/campaignBudgets/3",currency:"USD",moneyScale:1000000,budgetMinor:100,explicitlyShared:false,linkedCampaignIds:["2"]},provenance:"test-exact-provider-reader",observedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+25000).toISOString()});
async function call(body:unknown,headers:Record<string,string>={}) { const r=await POST(new Request("https://admin.test/api/automation/human-approval",{method:"POST",headers:{host:"admin.test",origin:"https://admin.test","content-type":"application/json",...headers},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()}; }
async function prepare() { const r=await call(input());expect(r.status).toBe(200);return r.body; }
const exact=(p:{id:string;hash:string},operation="approve")=>({operation,company:"MBC",id:p.id,expectedHash:p.hash});
beforeEach(()=>{
 vi.spyOn(Socket.prototype,"connect").mockImplementation(()=>{throw Error("NETWORK_FORBIDDEN")}); vi.stubGlobal("fetch",()=>{throw Error("NETWORK_FORBIDDEN")});
 dir=mkdtempSync(join(tmpdir(),"human-approval-"));file=join(dir,"ledger.sqlite");initializeCoordinatorOffline(file);c=new ExecutionCoordinator(file);c.setExecutionControl("MBC",null,true);
 state.policyRevision="server-policy-v1";state.token=createSessionToken(user);state.members=[member()];state.collector.mockReset().mockImplementation(async()=>evidence());state.open.mockReset().mockImplementation(()=>{const handle=new ExecutionCoordinator(file);return handle;});
});
afterEach(()=>{c.close();rmSync(dir,{recursive:true,force:true});vi.restoreAllMocks();vi.unstubAllGlobals();});
it("actual POST authenticates session, persists exact human authorization and composes registered one-shot execution",async()=>{
 const p=await prepare();expect((await call(exact(p))).body).toMatchObject({status:"registered",executionAllowed:false,integrationStatus:"integration_blocked"});
 const db=new DatabaseSync(file);expect(db.prepare("SELECT approver_id FROM decision_authorizations").get()?.approver_id).toBe("human");expect(db.prepare("SELECT count(*) n FROM human_events WHERE operation='approve'").get()?.n).toBe(1);db.close();
 const read=vi.fn(async()=>evidence().budget),submit=vi.fn(async()=>{throw Error("unknown")});const adapter={transportContract:"single-attempt-no-retry-v1" as const,read,submit};
 expect((await executeRegisteredHumanBudget(c,p.id,adapter,100)).status).toBe("needs_reconciliation");
 expect((await executeRegisteredHumanBudget(c,p.id,adapter,100)).status).toBe("already_claimed");expect(submit).toHaveBeenCalledTimes(1);
 expect((await call(exact(p,"readiness"))).body).toMatchObject({status:"integration_blocked",executionAllowed:false});
 await expect(executeRegisteredHumanBudget(c,"arbitrary",adapter,100)).rejects.toThrow("AUTHORIZATION_REQUIRED");
});
it.each(["none","role","seo","password","mcp","session_version","company"])("POST rejects %s authority regardless of client actor flags",async kind=>{
 if(kind==="none")state.token="";
 if(kind==="role")state.members=[{...member(),role:"viewer"}];
 if(kind==="seo")state.token=createSessionToken({...user,id:"seo_forged"});
 if(kind==="password")state.members=[{...member(),must_change_password:true}];
 if(kind==="mcp")state.token=createSessionToken({...user,mustChangePassword:true});
 if(kind==="session_version")state.members=[{...member(),session_version:1}];
 if(kind==="company")state.members=[{...member(),company_access:["MBI"]}];
 expect((await call({...input(),actorId:"human",approved:true,ownerRef:"owner"})).status).toBeGreaterThanOrEqual(400);expect(state.collector).not.toHaveBeenCalled();
});
it.each(["actorId","ownerRef","approved","executionAllowed","policyIdentity","policyRevision"])("strict input rejects spoofed %s",async key=>{expect((await call({...input(),[key]:true})).status).toBe(400);});
it("denies forwarded host substitution, absent actual Host, cross origin and oversized body",async()=>{
 for(const headers of ([{origin:"https://evil.test"},{host:"", "x-forwarded-host":"admin.test"},{host:"other.test","x-forwarded-host":"admin.test"},{"sec-fetch-site":"cross-site"}] as Record<string,string>[]))expect((await call(input(),headers)).status).toBe(403);
 expect((await call({padding:"x".repeat(9000)})).status).toBe(413);
});
it("requires exact hash, source fingerprint and rechecks member after provider read",async()=>{
 const p=await prepare();expect((await call({...exact(p),expectedHash:"0".repeat(64)})).status).toBe(409);
 state.collector.mockImplementation(async()=>({...evidence(),budget:{...evidence().budget,budgetMinor:101}}));expect((await call(exact(p))).body.error).toBe("SOURCE_CHANGED");
 state.collector.mockImplementation(async()=>{state.members=[{...member(),company_access:["MBI"]}];return evidence()});expect((await call(exact(p))).status).toBe(403);
 const db=new DatabaseSync(file);expect(db.prepare("SELECT count(*) n FROM decision_authorizations").get()?.n).toBe(0);db.close();
});
it("fresh proof under transaction rejects access withdrawn after async recheck",async()=>{
 const p=await prepare();const real=ExecutionCoordinator.prototype.humanTransaction;
 vi.spyOn(ExecutionCoordinator.prototype,"humanTransaction").mockImplementation(function(this:ExecutionCoordinator,proof,op){state.members=[{...member(),is_active:false}];return Reflect.apply(real,this,[proof,op]);});
 expect((await call(exact(p))).status).toBe(401);
});
it("revoke and kill never reactivate approval; cross-company and duplicate edits rejected",async()=>{
 const p=await prepare();expect((await call(exact(p))).status).toBe(200);expect((await call(exact(p))).body.status).toBe("already_registered");
 expect((await call({...exact(p,"revoke"),company:"MBI"})).status).toBe(403);
 expect((await call(exact(p,"revoke"))).status).toBe(200);expect((await call(exact(p))).status).toBe(409);
 expect(()=>c.reserveAndClaim(c.registeredHumanRequest(p.id))).toThrow("EXECUTION_REVOKED");
 expect((await call({operation:"kill",company:"MBC",expectedEpoch:0})).body.epoch).toBe(1);c.setExecutionControl("MBC",1,true);
 expect(()=>c.reserveAndClaim(c.registeredHumanRequest(p.id))).toThrow("EXECUTION_EPOCH_STALE");
});
it("missing ledger fails closed; explicit offline candidate retains old submissions",()=>{
 expect(()=>new ExecutionCoordinator(join(dir,"missing.sqlite"))).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
 const source=join(dir,"v2.sqlite"),db=new DatabaseSync(source);db.exec(V1_SCHEMA+V2_ADDITIONS);db.exec("INSERT INTO execution_claims VALUES ('old','identity','MBC','google','1','2','run','2020-01-01',1); INSERT INTO execution_submissions VALUES ('old',1)");db.close();
 expect(()=>new ExecutionCoordinator(source)).toThrow("MIGRATION_REQUIRED");const result=migrateCoordinatorHumanOffline(source);const migrated=new ExecutionCoordinator(result.candidatePath);migrated.close();const check=new DatabaseSync(result.candidatePath);expect(check.prepare("SELECT approval_id FROM execution_submissions").get()?.approval_id).toBe("old");check.close();
});
it.each(["ownership","mapping","currency","scale","expiry"])("rejects collector %s ambiguity",async kind=>{
 const s=evidence();
 if(kind==="ownership")s.budget.linkedCampaignIds.push("other");
 if(kind==="mapping")s.budget.accountId="9";
 if(kind==="currency")s.budget.currency="INVALID";
 if(kind==="scale")s.budget.moneyScale=3;
 if(kind==="expiry")s.expiresAt="invalid";
 state.collector.mockResolvedValue(s);expect((await call(input())).body.error).toBe("SOURCE_UNVERIFIED");
});

it.each(["omittedScale","wrongScale","omittedCurrency","wrongCurrency"])("actual handler rejects %s without guessing money units",async kind=>{
 const raw:Record<string,unknown>={...input()};
 if(kind==="omittedScale")delete raw.moneyScale;
 if(kind==="wrongScale")raw.moneyScale=100;
 if(kind==="omittedCurrency")delete raw.currency;
 if(kind==="wrongCurrency")raw.currency="VND";
 expect((await call(raw)).status).toBe(400);
 const db=new DatabaseSync(file);expect(db.prepare("SELECT count(*) n FROM decision_authorizations").get()?.n).toBe(0);db.close();
});
it("actual human handler binds real SELECT collector micros and detects provider money changes",async()=>{
 const real=await vi.importActual<typeof import("../lib/automation/human-approval")>("../lib/automation/human-approval");
 state.collector.mockImplementation(real.collectHumanBudget);state.mapping="1";
 const provider=(amount:string)=>{
 state.query.mockReset().mockResolvedValueOnce([{customer:{id:"1",currency_code:"USD"}}])
 .mockResolvedValueOnce([{customer:{id:"1"},campaign:{resource_name:"customers/1/campaigns/2"},campaign_budget:{resource_name:"customers/1/campaignBudgets/3",amount_micros:amount,explicitly_shared:false,period:2,reference_count:1}}])
 .mockResolvedValueOnce([{campaign:{resource_name:"customers/1/campaigns/2"}}]);
 };
 provider("100");const p=await prepare();expect(p.request).toMatchObject({currency:"USD",moneyScale:1000000,beforeBudgetMinor:100,proposedBudgetMinor:110});
 provider("101");expect((await call(exact(p))).body.error).toBe("SOURCE_CHANGED");
 provider("100");expect((await call(exact(p))).body.status).toBe("registered");
 expect(state.query).toHaveBeenCalledTimes(3);
});
it("late provider completion cannot register an approval",async()=>{
 const p=await prepare();vi.useFakeTimers();
 try {
 let finish!:(v:ReturnType<typeof evidence>)=>void;state.collector.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
 const pending=call(exact(p));
 // Let request parsing and fresh authentication reach the collector first.
 for(let i=0;i<100 && !finish;i++)await Promise.resolve();
 expect(finish).toBeTypeOf("function");
 await vi.advanceTimersByTimeAsync(5001);expect((await pending).status).toBe(504);
 finish(evidence());await Promise.resolve();
 const db=new DatabaseSync(file);expect(db.prepare("SELECT count(*) n FROM decision_authorizations").get()?.n).toBe(0);db.close();
 } finally {vi.useRealTimers();}
});

it("late fresh-user callback cannot register after total monotonic deadline",async()=>{
 const p=await prepare();let elapsed=0,calls=0;
 vi.spyOn(performance,"now").mockImplementation(()=>elapsed);
 const service=createHumanApprovalService({coordinator:c,sessionProofHash:"a".repeat(64),lockedUser:()=>user,currentUser:async()=>{if(++calls===2)elapsed=5001;return user;},collect:async()=>evidence()});
 await expect(service.handle(exact(p))).rejects.toThrow("SOURCE_READ_TIMEOUT");
 const db=new DatabaseSync(file);expect(db.prepare("SELECT count(*) n FROM decision_authorizations").get()?.n).toBe(0);db.close();
});

it("two exact-resource approvals share server policy and remain independently executable",async()=>{
 const first=await prepare();
 state.collector.mockImplementation(async target=>({...evidence(),budget:{...evidence().budget,campaignId:target.campaignId,budgetResource:`customers/1/campaignBudgets/${target.campaignId}`,linkedCampaignIds:[target.campaignId]}}));
 // Preserve A's original evidence while preparing/approving B on another resource.
 const second=await call({...input(),campaignId:"4"});expect(second.status).toBe(200);
 state.collector.mockImplementation(async target=>target.campaignId==="2"?evidence():({...evidence(),budget:{...evidence().budget,campaignId:"4",budgetResource:"customers/1/campaignBudgets/4",linkedCampaignIds:["4"]}}));
 expect(first.request.policyIdentity).toBe("server-policy-v1");
 expect(second.body.request.policyIdentity).toBe(first.request.policyIdentity);
 expect(second.body.request.approvalId).not.toBe(first.request.approvalId);
 expect((await call(exact(first))).body.status).toBe("registered");
 expect((await call(exact(second.body))).body.status).toBe("registered");
 const submit=vi.fn(async()=>{throw Error("unknown")});
 for(const p of [first,second.body]) {
   const budget=p.request.campaignId==="2"?evidence().budget:{...evidence().budget,campaignId:"4",budgetResource:"customers/1/campaignBudgets/4",linkedCampaignIds:["4"]};
   expect((await executeRegisteredHumanBudget(c,p.id,{transportContract:"single-attempt-no-retry-v1",read:async()=>budget,submit},100)).status).toBe("needs_reconciliation");
 }
 expect(submit).toHaveBeenCalledTimes(2);
 expect((await executeRegisteredHumanBudget(c,first.id,{transportContract:"single-attempt-no-retry-v1",read:async()=>evidence().budget,submit},100)).status).toBe("already_claimed");
});
it("trusted coordinator policy replacement cannot be undone by approving an old intent",async()=>{
 const old=await prepare();expect((await call(exact(old))).body.status).toBe("registered");
 c.registerCurrentPolicy("MBC","trusted-replacement");
 expect((await call(exact(old))).status).toBe(409);
 expect(()=>c.reserveAndClaim(c.registeredHumanRequest(old.id))).toThrow("POLICY_REVISION_STALE");
 expect(()=>c.registerCurrentPolicy("MBC",old.request.policyIdentity)).toThrow("POLICY_REVISION_STALE");
});
it("server policy changes stale old approvals and cannot reactivate a superseded revision",async()=>{
 const old=await prepare();expect((await call(exact(old))).body.status).toBe("registered");
 state.policyRevision="server-policy-v2";const current=await prepare();
 expect(()=>c.reserveAndClaim(c.registeredHumanRequest(old.id))).toThrow("POLICY_REVISION_STALE");
 expect((await call(exact(old))).body.error).toBe("APPROVAL_REJECTED");
 expect((await call(exact(current))).body.status).toBe("registered");
 state.policyRevision="server-policy-v1";
 expect((await call(input())).body.error).toBe("APPROVAL_REJECTED");
 expect((await call(exact(old))).status).toBe(409);
 expect(()=>c.reserveAndClaim(c.registeredHumanRequest(old.id))).toThrow("POLICY_REVISION_STALE");
 c.revokeExecution(current.id);
 expect(()=>c.reserveAndClaim(c.registeredHumanRequest(current.id))).toThrow("EXECUTION_REVOKED");
});
function streamRequest(body:ReadableStream<Uint8Array>) {
 return new Request("https://admin.test/api/automation/human-approval",{method:"POST",headers:{host:"admin.test",origin:"https://admin.test","content-type":"application/json"},body,duplex:"half"} as RequestInit);
}
it("actual handler times out a stalled body, cancels without awaiting and never opens authority",async()=>{
 vi.useFakeTimers();
 try {
 const cancel=vi.fn(()=>new Promise<void>(()=>{}));
 const stream=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode('{"operation":'));},cancel});
 const pending=POST(streamRequest(stream));
 await vi.advanceTimersByTimeAsync(5001);
 const response=await pending;expect(response.status).toBe(504);expect(await response.json()).toEqual({error:"BODY_READ_TIMEOUT"});
 expect(cancel).toHaveBeenCalledOnce();expect(state.open).not.toHaveBeenCalled();expect(state.collector).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(5000);
 expect(state.open).not.toHaveBeenCalled();expect(state.collector).not.toHaveBeenCalled();
 } finally {vi.useRealTimers();}
});
it("oversized body rejects even when stream cancel never resolves",async()=>{
 const cancel=vi.fn(()=>new Promise<void>(()=>{}));
 const response=await POST(streamRequest(new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new Uint8Array(8193));},cancel})));
 expect(response.status).toBe(413);expect(await response.json()).toEqual({error:"BODY_TOO_LARGE"});
 expect(cancel).toHaveBeenCalledOnce();expect(state.open).not.toHaveBeenCalled();expect(state.collector).not.toHaveBeenCalled();
});
it.each([new Uint8Array([0xff]),new TextEncoder().encode("{invalid")])("invalid body encoding or JSON is sanitized before opening coordinator",async bytes=>{
 const response=await POST(streamRequest(new ReadableStream<Uint8Array>({start(controller){controller.enqueue(bytes);controller.close();}})));
 expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"INVALID_INPUT"});
 expect(state.open).not.toHaveBeenCalled();expect(state.collector).not.toHaveBeenCalled();
});
