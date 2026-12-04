import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
const s=vi.hoisted(()=>({token:"",amount:"100",currency:"USD",resource:"customers/1/campaignBudgets/3",members:[] as unknown[], afterRead:undefined as undefined|(()=>void),update:vi.fn(), memberRead:undefined as undefined|(()=>void)}));
vi.mock("node:fs",async original=>{const fs=await original<typeof import("node:fs")>();return {...fs,readFileSync:(p: string,...args:unknown[])=>{if(String(p).endsWith("/data/team-members.json"))s.memberRead?.();return Reflect.apply(fs.readFileSync,fs,[p,...args]);}};});
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:s.token})})}));
vi.mock("../lib/team",()=>({getMember:async(id:string)=>s.members.find(m=>(m as {id:string}).id===id)??null}));
vi.mock("google-ads-api",()=>({Customer:class {},GoogleAdsApi:class {Customer(){return {campaignBudgets:{update:s.update},query:async(sql:string)=>{
 if(sql.includes("FROM customer"))return [{customer:{id:"1",currency_code:s.currency}}];
 if(sql.includes("amount_micros"))return [{customer:{id:"1"},campaign:{resource_name:"customers/1/campaigns/2"},campaign_budget:{resource_name:s.resource,amount_micros:s.amount,explicitly_shared:false,reference_count:1,period:2}}];
 s.afterRead?.();return [{campaign:{resource_name:"customers/1/campaigns/2"}}];
 }}}}}));
vi.mock("../lib/settings/google-credentials",()=>({effectiveGoogleEnv:()=>({GOOGLE_ADS_CUSTOMER_ID_MBC:"1",GOOGLE_ADS_CLIENT_ID:"fixture",GOOGLE_ADS_CLIENT_SECRET:"fixture"})}));
vi.mock("../lib/connect/gateway",()=>({gatewayEnabled:()=>false}));
import { createSessionToken, type SessionUser } from "../lib/auth";
import { POST } from "../app/api/automation/human-approval/route";
import { enrollmentPaths, prepareBudgetEnrollmentOffline } from "../lib/automation/budget-enrollment";
import { ExecutionCoordinator, RECONCILIATION_SCHEMA, V1_SCHEMA } from "../lib/automation/execution-coordinator";
import { testOnlyPreparedGoogleBudgetTransport } from "../lib/automation/google-budget-transport";
import { openIntegratedBudgetComposition, testOnlyIntegratedBudgetComposition } from "../lib/automation/integrated-budget";
import { getGoogleAdsCustomer } from "../lib/google-ads-client";
const user:SessionUser={id:"fixture-human",name:"Fixture",email:"fixture@matbao.com",role:"super_admin",companies:["MBC"]};
let root:string, c:ExecutionCoordinator, server:Server, origin:string, requests:number;
let response:"ok"|"503"|"timeout"|"disconnect";
const member=()=>({...user,company_access:["MBC"],status:"active",is_active:true,session_version:0});
function members(value:unknown[]){s.members=value;writeFileSync(join(root,"data/team-members.json"),JSON.stringify(value));}
function db<T>(fn:(d:DatabaseSync)=>T){const d=new DatabaseSync(enrollmentPaths().database);try{return fn(d);}finally{d.close();}}
async function call(body:unknown){const r=await POST(new Request("https://fixture.test/api/automation/human-approval",{method:"POST",headers:{host:"fixture.test",origin:"https://fixture.test","content-type":"application/json"},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()};}
async function approved(){
 const p=await call({operation:"prepare",company:"MBC",accountId:"1",campaignId:"2",currency:"USD",moneyScale:1000000,proposedBudgetMinor:110,expiresAt:new Date(Date.now()+300000).toISOString(),limits:{maxMutationsPerDay:2,maxMutationsPerRun:1,cooldownHours:1,maxAbsoluteBudgetDeltaPerDayMinor:20,maxAbsoluteBudgetDeltaPerRunMinor:10}});
 expect(p.status).toBe(200);
 expect((await call({operation:"approve",company:"MBC",id:p.body.id,expectedHash:p.body.hash})).body.status).toBe("registered");return p.body;
}
async function composition(){return testOnlyIntegratedBudgetComposition(async target=>testOnlyPreparedGoogleBudgetTransport(target,{token:"fixture-only"},origin));}
function retained(){for(const table of ["execution_claims","resource_fences","execution_budget_reservations"])expect(db(d=>d.prepare(`SELECT count(*) n FROM ${table}`).get()?.n)).toBe(1);expect(db(d=>d.prepare("SELECT delta_minor FROM execution_budget_reservations").get()?.delta_minor)).toBe(10);}
beforeEach(async()=>{
 root=mkdtempSync(join(tmpdir(),"integrated-budget-"));mkdirSync(join(root,"data"));mkdirSync(join(root,"operations"));vi.spyOn(process,"cwd").mockReturnValue(root);
 const p=prepareBudgetEnrollmentOffline(root,[{company:"MBC",accountId:"1"}],"fixture-operator");renameSync(p.candidatePath,enrollmentPaths().database);renameSync(p.markerCandidatePath,enrollmentPaths().marker);
 db(d=>d.exec(RECONCILIATION_SCHEMA));c=new ExecutionCoordinator();c.setExecutionControl("MBC",0,true);
 s.token=createSessionToken(user);s.amount="100";s.currency="USD";s.resource="customers/1/campaignBudgets/3";s.afterRead=undefined;s.memberRead=undefined;members([member()]);s.update.mockReset();requests=0;response="ok";
 server=createServer(async(req,res)=>{requests++;let body="";for await(const chunk of req)body+=chunk;
 expect(req.url).toBe("/v23/customers/1/campaignBudgets:mutate");expect(JSON.parse(body).operations[0].update).toEqual({resourceName:"customers/1/campaignBudgets/3",amountMicros:"110"});
 if(response==="timeout")return;if(response==="disconnect"){req.socket.destroy();return;}if(response==="503"){res.writeHead(503);res.end();return;}
 s.amount="110";res.end(JSON.stringify({results:[{resourceName:s.resource}]}));});
 await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));origin=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
 // All native fetches in this test must target this bounded fixture.
 const native=globalThis.fetch;vi.spyOn(globalThis,"fetch").mockImplementation((url,init)=>{if(!String(url).startsWith(origin+"/"))throw Error("EXTERNAL_NETWORK_DENIED");return native(url,init);});
});
afterEach(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));c.close();vi.restoreAllMocks();rmSync(root,{recursive:true,force:true});});
it("real authenticated approval -> exact collector -> canonical enrollment -> admission -> REST -> readback -> immutable reconciliation",async()=>{
 const p=await approved(), x=await composition();expect(x.readiness(p.id,p.hash).blockers).toEqual([]);
 const legacy=getGoogleAdsCustomer("MBC","1");await expect(legacy.campaignBudgets.update([{resource_name:s.resource,amount_micros:999}] as never)).rejects.toThrow("COMMON_WRITER_DENIED");expect(s.update).not.toHaveBeenCalled();
 expect(await x.dispatch(p.id,p.hash,500)).toMatchObject({status:"needs_reconciliation",submission:"returned",readback:"desired",audit:"recorded"});expect(requests).toBe(1);retained();
 expect(c.reconciliationStatus(p.id)).toBe("needs_reconciliation");
 const r=c.registeredHumanRequest(p.id), claim=db(d=>d.prepare("SELECT identity FROM execution_claims").get()!);
 const evidence={evidenceId:"fixture-observation",approvalId:p.id,claimIdentity:String(claim.identity),decisionId:r.decisionId,approverId:user.id,company:r.company,provider:r.provider,accountId:r.accountId,resource:r.budgetResource,epoch:r.authorityEpoch,evidenceType:"humanEvidence" as const,evidenceReference:"fixture-readback"};
 expect(c.reconcile(evidence)).toBe("recorded");expect(()=>c.reconcile({...evidence,evidenceId:"release"},true)).toThrow("RECONCILIATION_REJECTED");
 for(const table of ["execution_outcomes","execution_reconciliations","human_intents","human_events"])expect(()=>db(d=>d.exec(`DELETE FROM ${table}`))).toThrow("immutable");
 await expect(x.dispatch(p.id,p.hash,500)).rejects.toThrow("SOURCE_CHANGED");expect(requests).toBe(1);retained();
 const runtime=await openIntegratedBudgetComposition();expect(runtime.readiness(p.id,p.hash).blockers).toContain("outside_writer_exclusion_unqualified");expect(await runtime.dispatch(p.id,p.hash,500)).toMatchObject({status:"integration_blocked",executionAllowed:false});
 expect(await Reflect.apply(runtime.dispatch,{readiness:()=>({blockers:[]})},[p.id,p.hash,500])).toMatchObject({status:"integration_blocked"});expect(requests).toBe(1);
});
it.each(["revoke","kill","session","source","currency","resource"])("combined trace denies %s after source read before reservation/admission",async kind=>{
 const p=await approved(),x=await composition();
 if(kind==="source")s.amount="101";if(kind==="currency")s.currency="EUR";if(kind==="resource")s.resource="customers/1/campaignBudgets/9";
 s.afterRead=()=>{if(kind==="revoke")c.revokeExecution(p.id);if(kind==="kill"){c.setExecutionControl("MBC",1,false);c.setExecutionControl("MBC",2,true);}if(kind==="session")members([{...member(),session_version:1}]);};
 await expect(x.dispatch(p.id,p.hash,500)).rejects.toThrow();expect(requests).toBe(0);expect(db(d=>d.prepare("SELECT count(*) n FROM execution_submissions").get()?.n)).toBe(0);
});
it.each(["503","timeout","disconnect"] as const)("combined %s makes one request, retains fences/quota, never replays on restart",async mode=>{
 const p=await approved();response=mode;const x=await composition();expect(await x.dispatch(p.id,p.hash,100)).toMatchObject({status:"needs_reconciliation",audit:"recorded"});expect(requests).toBe(1);retained();
 const restarted=await composition();expect(await restarted.dispatch(p.id,p.hash,500)).toMatchObject({status:"already_claimed"});expect(requests).toBe(1);retained();
});
it("crash after durable claim restarts without submission or false refund",async()=>{
 const p=await approved();c.reserveAndClaim(c.registeredHumanRequest(p.id));c.close();c=new ExecutionCoordinator();
 expect(await (await composition()).dispatch(p.id,p.hash,500)).toMatchObject({status:"already_claimed"});expect(requests).toBe(0);retained();
});
it.each(["marker","old-schema","hash","session"])("readiness fails closed for %s",async kind=>{
 const p=await approved(),x=await composition();
 if(kind==="marker")rmSync(enrollmentPaths().marker);
 if(kind==="old-schema"){c.close();rmSync(enrollmentPaths().database);const old=new DatabaseSync(enrollmentPaths().database);old.exec(V1_SCHEMA);old.close();c={close(){}} as ExecutionCoordinator;}
 if(kind==="session")members([{...member(),session_version:1}]);
 const result=await x.dispatch(p.id,kind==="hash"?"0".repeat(64):p.hash,100);expect(result).toMatchObject({status:"integration_blocked",executionAllowed:false});expect(requests).toBe(0);
});
it("actual handler rejects scale mismatch before authority registration",async()=>{
 const r=await call({operation:"prepare",company:"MBC",accountId:"1",campaignId:"2",currency:"USD",moneyScale:100,proposedBudgetMinor:110,expiresAt:new Date(Date.now()+10000).toISOString(),limits:{maxMutationsPerDay:1,maxMutationsPerRun:1,cooldownHours:1,maxAbsoluteBudgetDeltaPerDayMinor:10,maxAbsoluteBudgetDeltaPerRunMinor:10}});expect(r.status).toBe(400);expect(requests).toBe(0);
});

it("fresh locked proof denies session change AFTER durable reservation and before admission",async()=>{
 const p=await approved(),x=await composition();let reads=0;
 // Auth evidence seam only; actual coordinator methods/transactions are untouched.
 s.memberRead=()=>{if(++reads===4)members([{...member(),session_version:1}]);};
 await expect(x.dispatch(p.id,p.hash,500)).rejects.toThrow();
 expect(requests).toBe(0);retained();expect(db(d=>d.prepare("SELECT count(*) n FROM execution_submissions").get()?.n)).toBe(0);
});
it.each(["revoke","kill"])("durable claim followed by %s cannot admit or restart dispatch",async kind=>{
 const p=await approved(),r=c.registeredHumanRequest(p.id);c.reserveAndClaim(r);
 if(kind==="revoke")c.revokeExecution(p.id);else c.setExecutionControl("MBC",1,false);
 expect(()=>c.admitSubmission(r)).toThrow();
 expect(await (await composition()).dispatch(p.id,p.hash,500)).toMatchObject({status:"integration_blocked"});
 expect(requests).toBe(0);retained();expect(db(d=>d.prepare("SELECT count(*) n FROM execution_submissions").get()?.n)).toBe(0);
});
