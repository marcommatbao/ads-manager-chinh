import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
const m = vi.hoisted(() => ({ path: "", draft: "", user: vi.fn(), read: vi.fn(), control: vi.fn(), traced: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: m.user }));
vi.mock("@/lib/campaigns/mutations", () => ({ readGoogleCampaignState: m.read }));
vi.mock("@/lib/google-ads-client", () => ({ GOOGLE_CUSTOMER_IDS: { MBC: "123" } }));
vi.mock("@/lib/jobs/store", () => ({ getJobControl: m.control }));
vi.mock("@/lib/jobs/runner", () => ({ withJobTracing: m.traced }));
vi.mock("@/lib/logger", () => ({ log: { warn: vi.fn() }, logCronRejected: vi.fn() }));
vi.mock("@/lib/automation/scheduled-shadow", async original => {
  const actual = await original<typeof import("../lib/automation/scheduled-shadow")>();
  return { ...actual, createScheduledShadow: (deps: Parameters<typeof actual.createScheduledShadow>[0]) => actual.createScheduledShadow({ ...deps, filePath: m.path, draftPath: m.draft, now: () => 6000000 }) };
});
import { GET } from "../app/api/cron/scheduled-shadow/route";
import { POST } from "../app/api/settings/scheduled-shadow/route";
import { JOBS_BY_ID } from "../lib/jobs/registry";
import { dueJobs } from "../lib/jobs/tick";
const human = { id: "fixture-human", role: "super_admin", companies: ["ALL"], mustChangePassword: false };
let dir: string;
const cron = (suffix = "", headers: Record<string,string> = { authorization: "Bearer fixture-private-cron-secret-0123456789" }) => new NextRequest(`https://fixture.invalid/api/cron/scheduled-shadow${suffix}`, { headers });
const admin = (body: unknown, headers: Record<string,string> = { origin: "https://fixture.invalid", "content-type": "application/json" }) => POST(new Request("https://fixture.invalid/api/settings/scheduled-shadow", { method: "POST", headers, body: JSON.stringify(body) }));
beforeEach(async () => {
  vi.resetAllMocks(); vi.stubEnv("CRON_SECRET", "fixture-private-cron-secret-0123456789");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("NETWORK_FORBIDDEN"); }));
  dir = await fs.mkdtemp(join(tmpdir(), "scheduled-routes-")); m.path = join(dir, "schedule.json"); m.draft = join(dir, "draft.json");
  m.user.mockResolvedValue(human); m.control.mockReturnValue({ enabled: true });
  m.traced.mockImplementation(async (_id, fn) => m.control().enabled ? fn() : Response.json({ paused: true }, { status: 423 }));
});
afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await fs.rm(dir, { recursive: true, force: true }); });
it("real cron auth requires configured secret even in dev; rejects session/query/wrong bearer", async () => {
  for (const req of [cron("?secret=fixture-private-cron-secret-0123456789", {}), cron("", { cookie: "session=fixture" }), cron("", {authorization:"Bearer wrong"})]) expect((await GET(req)).status).toBe(401);
  vi.stubEnv("CRON_SECRET", ""); expect((await GET(cron())).status).toBe(401);
  expect(m.traced).not.toHaveBeenCalled(); expect(m.read).not.toHaveBeenCalled();
});
it("authenticated route rejects body, query, catch-up and caller authority", async () => {
  for (const req of [cron("?runtimeAttested=true"), cron("", {authorization: "Bearer fixture-private-cron-secret-0123456789", "x-cron-catchup":"old"}), cron("", {authorization: "Bearer fixture-private-cron-secret-0123456789", "x-manual-trigger":"true"})]) expect((await GET(req)).status).toBe(400);
  const req = cron(); Object.defineProperty(req, "body", { value: new ReadableStream() }); expect((await GET(req)).status).toBe(400);
  expect(m.traced).not.toHaveBeenCalled(); expect(m.read).not.toHaveBeenCalled();
});
it("disabled tracing job never reaches service; disabled initialized config invokes no provider/session", async () => {
  m.control.mockReturnValue({enabled:false}); expect((await GET(cron())).status).toBe(423);
  expect(m.read).not.toHaveBeenCalled();
  expect((await admin({ operation:"initialize", confirmation:"FIRST_USE_PERSISTENT_VOLUME" })).status).toBe(200);
  m.user.mockClear(); m.control.mockReturnValue({enabled:true});
  const res = await GET(cron()); expect(res.status).toBe(200); expect(await res.json()).toMatchObject({executionAllowed:false});
  expect(m.user).not.toHaveBeenCalled(); expect(m.read).not.toHaveBeenCalled();
});
it("Admin config remains session only with real CSRF, size and strict body checks", async () => {
  m.user.mockResolvedValue(null); expect((await admin({operation:"inspect"})).status).toBe(401);
  m.user.mockResolvedValue({...human,role:"admin"}); expect((await admin({operation:"inspect"})).status).toBe(403);
  m.user.mockResolvedValue(human);
  expect((await admin({operation:"inspect"}, { origin:"https://evil.invalid", "content-type":"application/json" })).status).toBe(403);
  expect((await admin({operation:"inspect"}, { authorization:"Bearer fixture-private-cron-secret-0123456789", "content-type":"application/json" })).status).toBe(403);
  expect((await admin({operation:"initialize",confirmation:"FIRST_USE_PERSISTENT_VOLUME",approved:true})).status).toBe(400);
  expect((await admin({x:"x".repeat(17000)})).status).toBe(413);
  expect((await admin({operation:"initialize",confirmation:"FIRST_USE_PERSISTENT_VOLUME"})).status).toBe(200);
  const res = await admin({operation:"inspect"}); expect(res.headers.get("cache-control")).toBe("no-store"); expect(await res.json()).toMatchObject({config:null,coverageAccepted:false,executionAllowed:false});
  expect(m.read).not.toHaveBeenCalled();
});
it("missing journal only disables this endpoint, sanitized failure; registry ticks with opt-in off", async () => {
  const res = await GET(cron()); expect(res.status).toBe(503); expect(await res.json()).toEqual({error:"SHADOW_UNAVAILABLE",executionAllowed:false});
  expect(JOBS_BY_ID.scheduled_shadow).toMatchObject({defaultEnabled:false, manualTriggerAllowed:false});
  expect(dueJobs(new Date("2026-12-03T00:01:00Z")).some(j=>j.id==="scheduled_shadow")).toBe(true);
});

it.each(["123", "999"])("actual server adapter checks account %s before provider read; cron never uses human identity", async account => {
  const { createBoundedPolicyDraftRepository } = await import("../lib/automation/bounded-policy-store");
  const repo = createBoundedPolicyDraftRepository({filePath:m.draft,now:()=>6000000,verifyDraftCaller:async()=>({subjectRef:"fixture-human"})});
  await fs.writeFile(m.draft + ".initialized", "fixture"); await repo.initialize(null);
  const record = await repo.save({policyId:"draft",expectedRevision:0,policy:{schemaVersion:1,revision:"1",mode:"shadow",ownerRef:"owner",approverRef:"approver",companyIds:["MBC"],accountIds:[account],campaignIds:["456"],action:"google_daily_budget",currency:"USD",moneyScale:100,validFromMs:0,expiresAtMs:8000000000000,direction:"lower_only",maxChangeBps:500,maxAbsoluteChange:100,floor:100,ceiling:2000,maxDailyAbsoluteDelta:100,maxDailyAttempts:2,cooldownMs:100,maxDataAgeMs:500,sourceIds:["source"],minSamples:10}},null);
  expect((await admin({operation:"initialize",confirmation:"FIRST_USE_PERSISTENT_VOLUME"})).status).toBe(200);
  expect((await admin({operation:"configure",expectedRevision:0,config:{enabled:true,killed:false,intervalMinutes:15,startsAtMs:6000000,endsAtMs:9000000,maxReadsPerRun:2,targets:[{policyId:"draft",revision:1,policyHash:record.hash,companyId:"MBC",accountId:account,campaignId:"456",proposedValue:950}]}})).status).toBe(200);
  m.read.mockResolvedValue({accountId:"123",campaignId:456,resourceName:"customers/123/campaigns/456",dailyBudget:10,currency:"USD"});
  m.user.mockClear(); const res = await GET(cron()); expect(res.status).toBe(200);
  expect(m.user).not.toHaveBeenCalled(); expect(m.read).toHaveBeenCalledTimes(account==="123"?1:0);
  const ledger = JSON.parse(await fs.readFile(m.path,"utf8"));
  expect(ledger.claims[0].observation).toMatchObject({executionAllowed:false,status:account==="123"?"BLOCKED":"read_failed"});
});

it.each([401, 403])("historical inspection returns %s if session/scope is revoked after ledger reads", async status => {
  await admin({ operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" });
  const target = { policyId: "fixture", revision: 1, policyHash: "a".repeat(64), companyId: "MBC", accountId: "123", campaignId: "456", proposedValue: 950 };
  const cfg = { enabled: false, killed: true, intervalMinutes: 15, startsAtMs: 6000000, endsAtMs: 9000000, maxReadsPerRun: 2, targets: [target] };
  expect((await admin({ operation: "configure", expectedRevision: 0, config: cfg })).status).toBe(200);
  expect((await admin({ operation: "configure", expectedRevision: 1, config: { ...cfg, targets: [] } })).status).toBe(200);
  // Route gate, service gate, readiness recheck, pre-summary auth; then revoke at final recheck.
  m.user.mockReset();
  for (let i = 0; i < 4; i++) m.user.mockResolvedValueOnce(human);
  m.user.mockResolvedValue(status === 401 ? null : { ...human, role: "admin", companies: ["MBI"] });
  const response = await admin({ operation: "inspect", configRevision: 1, limit: 1 });
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: status === 401 ? "UNAUTHORIZED" : "FORBIDDEN" });
  expect(m.read).not.toHaveBeenCalled();
});
it("strict inspection HTTP rejects malformed cursors, future time and replay", async () => {
  await admin({ operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" });
  for (const patch of [{ cursor: "bad" }, { now: 9000000 }, { replay: true }, { limit: 101 }]) {
    const response = await admin({ operation: "inspect", ...patch });
    expect(response.status).toBe(400);
  }
  expect(m.read).not.toHaveBeenCalled();
});
