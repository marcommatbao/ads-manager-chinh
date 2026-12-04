import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import ts from "typescript";
import { createScheduledShadow } from "../lib/automation/scheduled-shadow";
import { createBoundedPolicyDraftRepository } from "../lib/automation/bounded-policy-store";
import type { GoogleCampaignState } from "../lib/campaigns/mutations";

const policy = { schemaVersion: 1, revision: "1", mode: "shadow", ownerRef: "owner", approverRef: "approver", companyIds: ["MBC"], accountIds: ["123"], campaignIds: ["456"], action: "google_daily_budget", currency: "USD", moneyScale: 100, validFromMs: 0, expiresAtMs: 8000000000000, direction: "lower_only", maxChangeBps: 500, maxAbsoluteChange: 100, floor: 100, ceiling: 2000, maxDailyAbsoluteDelta: 100, maxDailyAttempts: 2, cooldownMs: 100, maxDataAgeMs: 500, sourceIds: ["source"], minSamples: 10 };
const state: GoogleCampaignState = { accountId: "123", campaignId: 456, resourceName: "customers/123/campaigns/456", dailyBudget: 10, currency: "USD", name: "fixture", status: "ENABLED", budgetOwnership: { safe: true, explicitlyShared: false, referenceCount: 1, linkedCampaigns: ["customers/123/campaigns/456"] } };
let dir: string, filePath: string, draftPath: string, clock: number, enabled: boolean;
let read: ReturnType<typeof vi.fn<(...args: string[]) => Promise<GoogleCampaignState>>>;
let repository: ReturnType<typeof createBoundedPolicyDraftRepository>, service: ReturnType<typeof createScheduledShadow>;
let config: { enabled: boolean; killed: boolean; intervalMinutes: number; startsAtMs: number; endsAtMs: number; maxReadsPerRun: number; targets: {policyId: string; revision: number; policyHash: string; companyId: string; accountId: string; campaignId: string; proposedValue: number}[] };
function make() { return createScheduledShadow({ filePath, draftPath, now: () => clock, readCampaign: read, jobEnabled: () => enabled, authorizeAdmin: async () => "human-fixture" }); }
async function inspect() { return await service.admin({ operation: "inspect" }) as { history: { observation: {status: string; currentValue: number | null; sampleCount: null; reasons: string[]; executionAllowed: false} | null }[]; missedOccurrences: number; uncertainOrInFlight: number; heartbeatAtMs: number }; }
async function configure(expectedRevision = 0, patch = {}) { return service.admin({ operation: "configure", expectedRevision, config: { ...config, ...patch } }); }
beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("NETWORK_FORBIDDEN"); }));
  dir = await fs.mkdtemp(join(tmpdir(), "scheduled-shadow-")); filePath = join(dir, "scheduled.json"); draftPath = join(dir, "drafts.json"); clock = 6000000; enabled = true;
  read = vi.fn().mockResolvedValue(state);
  repository = createBoundedPolicyDraftRepository({ filePath: draftPath, now: () => clock, verifyDraftCaller: async () => ({ subjectRef: "human-fixture" }) });
  await fs.writeFile(`${draftPath}.initialized`, "fixture"); await repository.initialize(null);
  const record = await repository.save({ policyId: "draft", expectedRevision: 0, policy }, null);
  config = { enabled: true, killed: false, intervalMinutes: 15, startsAtMs: clock, endsAtMs: clock + 86400000, maxReadsPerRun: 2,
    targets: [{ policyId: "draft", revision: 1, policyHash: record.hash, companyId: "MBC", accountId: "123", campaignId: "456", proposedValue: 950 }] };
  service = make(); await service.admin({ operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" });
});
afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); await fs.rm(dir, { recursive: true, force: true }); });
it("distinguishes first use from lost ledger or marker without creating storage", async () => {
  await fs.unlink(filePath); await fs.unlink(`${filePath}.initialized`);
  expect(await service.admin({ operation: "inspect" })).toMatchObject({ readiness: "not_provisioned", executionAllowed: false });
  await expect(fs.stat(filePath)).rejects.toMatchObject({ code: "ENOENT" });
  await fs.writeFile(`${filePath}.initialized`, "existing-marker");
  expect(await service.admin({ operation: "inspect" })).toMatchObject({ readiness: "ledger_missing" });
  await expect(service.admin({ operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" })).rejects.toThrow();
  await fs.unlink(`${filePath}.initialized`); await fs.writeFile(filePath, "preserve-unmarked-file");
  expect(await service.admin({ operation: "inspect" })).toMatchObject({ readiness: "marker_missing" });
  expect(read).not.toHaveBeenCalled();
});
it("defaults disabled without enrollment; job and config switches independently stop reads", async () => {
  await service.run(); expect(read).not.toHaveBeenCalled();
  await configure(); enabled = false; await service.run(); expect(read).not.toHaveBeenCalled();
  enabled = true; await configure(1, { enabled: false }); await service.run(); expect(read).not.toHaveBeenCalled();
});
it("persists only BLOCKED, unknown freshness/sample and exact configured value; restart dedupes", async () => {
  await configure(); expect(await service.run()).toMatchObject({ reads: 1, executionAllowed: false });
  expect((await inspect()).history[0].observation).toMatchObject({ status: "BLOCKED", currentValue: 1000, sampleCount: null, dataObservedAtMs: null, executionAllowed: false });
  expect(await make().run()).toMatchObject({ reads: 0, duplicates: 1 }); expect(read).toHaveBeenCalledTimes(1);
});
it("no catch-up, reports missed occurrences and heartbeat without claiming seven-day coverage", async () => {
  await configure(); clock += 16 * 60000; await service.run();
  expect(read).not.toHaveBeenCalled(); expect(await inspect()).toMatchObject({ missedOccurrences: 2, heartbeatAtMs: clock, coverageAccepted: false });
});
it("strict schemas reject client authority, excessive reads/targets and invalid cadence/window", async () => {
  for (const patch of [{ runtimeAttested: true }, { maxReadsPerRun: 7 }, { intervalMinutes: 1 }, { targets: Array(4).fill(config.targets[0]) }, { targets: [config.targets[0], config.targets[0]] }, { endsAtMs: clock + 31 * 86400000 }])
    await expect(configure(0, patch)).rejects.toThrow();
  for (const patch of [{ companyId: "MBI" }, { accountId: "999" }, { campaignId: "999" }, { revision: 2 }, { policyHash: "0".repeat(64) }])
    await expect(configure(0, { targets: [{ ...config.targets[0], ...patch }] })).rejects.toThrow("SHADOW_POLICY_DENIED");
  expect(read).not.toHaveBeenCalled();
});
it("stale config revision and shadow mode off/archive prevent reads", async () => {
  await configure(); await expect(configure()).rejects.toThrow("SHADOW_CONFIG_CONFLICT");
  await repository.save({ policyId: "draft", expectedRevision: 1, policy: { ...policy, revision: "2", mode: "off" } }, null);
  await service.run(); expect(read).not.toHaveBeenCalled();
});
it.each(["kill", "config", "job", "archive", "policy"])("revocation during read: %s leaves permanent uncertain claim and no observation", async kind => {
  await configure();
  read.mockImplementation(async () => {
    if (kind === "job") enabled = false;
    if (kind === "kill") await configure(1, { enabled: false, killed: true });
    if (kind === "config") await configure(1, { targets: [{ ...config.targets[0], proposedValue: 975 }] });
    if (kind === "archive") await repository.archive({ policyId: "draft", expectedRevision: 1 }, null);
    if (kind === "policy") await repository.save({ policyId: "draft", expectedRevision: 1, policy: { ...policy, revision: "2" } }, null);
    return state;
  });
  await service.run(); expect((await inspect()).history[0].observation).toBeNull();
  expect((await inspect()).uncertainOrInFlight).toBe(1);
});
it("sanitizes read failures and mapping errors", async () => {
  await configure(); read.mockRejectedValue(new Error("secret-provider-payload")); await service.run();
  expect((await inspect()).history[0].observation).toMatchObject({ status: "read_failed", currentValue: null, reasons: expect.arrayContaining(["SOURCE_READ_FAILED"]) });
  expect(await fs.readFile(filePath, "utf8")).not.toContain("secret-provider-payload");
  clock += 15 * 60000; read.mockResolvedValue({ ...state, accountId: "999" }); await service.run();
  expect((await inspect()).history[0].observation!.reasons).toContain("CURRENT_MAPPING_MISMATCH");
});
it("five second timeout has no late persistence continuation or replay", async () => {
  await configure(); let resolve!: (s: GoogleCampaignState) => void, started!: () => void;
  const adapterStarted = new Promise<void>(r => { started = r; });
  read.mockImplementation(() => new Promise(r => { resolve = r; started(); }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const pending = service.run();
  // File I/O remains real: wait until the adapter actually starts before moving monotonic time.
  await adapterStarted;
  expect(read).toHaveBeenCalledOnce(); await vi.advanceTimersByTimeAsync(5001); await pending;
  const before = await fs.readFile(filePath, "utf8"); resolve(state); await Promise.resolve();
  expect(await fs.readFile(filePath, "utf8")).toBe(before);
  expect((await inspect()).history[0].observation!.reasons).toContain("SOURCE_READ_TIMEOUT");
  await make().run(); expect(read).toHaveBeenCalledOnce();
});
it("lost/corrupt journal, marker, and locks fail closed without resetting", async () => {
  await configure(); await fs.unlink(filePath); await expect(service.run()).rejects.toThrow();
  await expect(service.admin({ operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" })).rejects.toThrow(); expect(read).not.toHaveBeenCalled();
});

async function nativeWorker(crash = false) {
  const require = createRequire(import.meta.url);
  for (const name of ["locked-journal", "bounded-policy", "bounded-policy-store", "scheduled-shadow"]) {
    const source = await fs.readFile(new URL(`../lib/automation/${name}.ts`, import.meta.url), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText.replaceAll('require("zod")', `require(${JSON.stringify(require.resolve("zod"))})`);
    await fs.writeFile(join(dir, `${name}.js`), compiled);
  }
  const child = spawn(process.execPath, ["-e", `
    const { createScheduledShadow } = require(${JSON.stringify(join(dir, "scheduled-shadow.js"))});
    const s = createScheduledShadow({filePath:${JSON.stringify(filePath)},draftPath:${JSON.stringify(draftPath)},now:()=>${clock},jobEnabled:()=>true,
      authorizeAdmin:async()=>{throw Error('CRON_MUST_NOT_IMPERSONATE_ADMIN')},readCampaign:async()=>{
        process.send({read:true}); ${crash ? "process.exit(0);" : "await new Promise(r=>setTimeout(r,100));"}
        return ${JSON.stringify(state)};
      }});
    process.once('message',async()=>{ try { process.send({result:await s.run()}); } catch {process.send({failed:true})} process.disconnect(); });
    process.send({ready:true});
  `], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let count = 0, result: unknown, stderr = "";
  child.stderr!.on("data", d => { stderr += d; });
  const ready = new Promise<void>((resolve, reject) => { child.on("message", m => { if ((m as {ready?: boolean}).ready) resolve(); }); child.once("error", reject); child.once("exit", () => reject(new Error(stderr || "early exit"))); });
  const done = new Promise<unknown>((resolve, reject) => { child.on("message", m => { const v = m as {read?:boolean; result?:unknown}; if (v.read) count++; if (v.result) result = v.result; }); child.once("error", reject); child.once("exit", code => code === 0 ? resolve(result) : reject(new Error(stderr))); });
  return { child, ready, done, reads: () => count };
}
it("two native processes claim before provider read; only one reads", async () => {
  await configure(); const a = await nativeWorker(), b = await nativeWorker();
  try { await Promise.all([a.ready,b.ready]); a.child.send("go"); b.child.send("go"); await Promise.all([a.done,b.done]);
    expect(a.reads()+b.reads()).toBe(1); expect((await inspect()).history).toHaveLength(1); expect((await inspect()).history[0].observation).not.toBeNull();
  } finally { a.child.kill(); b.child.kill(); }
}, 15000);
it("native crash after claim, restart does not replay or TTL reclaim", async () => {
  await configure(); const a = await nativeWorker(true);
  try { await a.ready; a.child.send("go"); await a.done; expect(a.reads()).toBe(1); }
  finally { a.child.kill(); }
  const b = await nativeWorker();
  try { await b.ready; b.child.send("go"); await b.done; expect(b.reads()).toBe(0); expect((await inspect()).history[0].observation).toBeNull(); }
  finally { b.child.kill(); }
}, 15000);

it("job kill after final temporary-file sync is checked immediately before publication", async () => {
  await configure();
  const originalOpen = fs.open.bind(fs);
  vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
    const handle = await originalOpen(...args);
    if (String(args[0]).startsWith(filePath + ".") && String(args[0]).endsWith(".tmp")) {
      const originalSync = handle.sync.bind(handle);
      handle.sync = async () => { await originalSync(); if (read.mock.calls.length) enabled = false; };
    }
    return handle;
  });
  await service.run(); expect(read).toHaveBeenCalledOnce(); expect((await inspect()).history[0].observation).toBeNull();
});

// Acceptance evidence uses only isolated journals and synthetic reads.
async function evidence(revision?: number) {
  const result = await service.admin({ operation: "inspect", ...(revision ? { configRevision: revision } : {}) });
  return result as { evidence: { expectedOccurrences: number; claimedOccurrences: number; successfulReadObservations: number; readFailed: number; unresolvedClaims: number; missedOccurrences: number; state: string; endExclusiveMs: number }; nextCursor: string | null; history: { key: string }[] };
}
it("completed-minute boundary excludes the current due minute and includes it one minute later", async () => {
  await configure();
  expect((await evidence()).evidence.expectedOccurrences).toBe(0);
  clock += 59999; expect((await evidence()).evidence.expectedOccurrences).toBe(0);
  clock += 1; expect((await evidence()).evidence).toMatchObject({ expectedOccurrences: 1, claimedOccurrences: 0, readFailed: 0, missedOccurrences: 1 });
  clock += 14 * 60000; expect((await evidence()).evidence.expectedOccurrences).toBe(1);
  clock += 60000; expect((await evidence()).evidence.expectedOccurrences).toBe(2);
});
it("mid-minute publication rounds to the next cadence and never catches up", async () => {
  clock += 1; await configure(); await service.run();
  clock += 60000; expect((await evidence()).evidence.expectedOccurrences).toBe(0);
  clock = config.startsAtMs + 15 * 60000; await service.run();
  expect(read).toHaveBeenCalledOnce(); clock += 60000;
  expect((await evidence()).evidence).toMatchObject({ expectedOccurrences: 1, successfulReadObservations: 1, missedOccurrences: 0 });
});
it("superseding kill ends old coverage exclusively and has zero expected itself, surviving restart", async () => {
  await configure(); clock += 15 * 60000;
  await configure(1, { enabled: false, killed: true }); clock += 60 * 60000;
  service = make();
  expect((await evidence(1)).evidence).toMatchObject({ expectedOccurrences: 1, missedOccurrences: 1, endExclusiveMs: config.startsAtMs + 15 * 60000, state: "superseded" });
  expect((await evidence(2)).evidence).toMatchObject({ expectedOccurrences: 0, missedOccurrences: 0, state: "killed" });
  expect(read).not.toHaveBeenCalled();
});
it("end is exclusive; expired evidence remains known even when the current config is disabled", async () => {
  await configure(0, { endsAtMs: clock + 15 * 60000 }); clock += 30 * 60000;
  expect((await evidence()).evidence).toMatchObject({ expectedOccurrences: 1, state: "expired" });
  await configure(1, { enabled: false });
  expect((await evidence(1)).evidence.expectedOccurrences).toBe(1);
  expect((await evidence(2)).evidence.expectedOccurrences).toBe(0);
});
it("partitions successful reads, failed reads, unresolved claims and missing identities", async () => {
  await configure(); await service.run();
  clock += 15 * 60000; read.mockRejectedValue(new Error("synthetic")); await service.run();
  clock += 15 * 60000; read.mockImplementation(async () => { enabled = false; return state; }); await service.run();
  clock += 16 * 60000;
  expect((await evidence()).evidence).toMatchObject({ expectedOccurrences: 4, claimedOccurrences: 3, successfulReadObservations: 1, readFailed: 1, unresolvedClaims: 1, missedOccurrences: 1 });
});
it("bounded maximum window enumerates three target identities, without provider calls", async () => {
  await configure(0, { endsAtMs: clock + 30 * 86400000 });
  // Fixture-only existing-ledger setup: distinct exact target bindings; no live state.
  const ledger = JSON.parse(await fs.readFile(filePath, "utf8"));
  ledger.configs[0].config.targets = ["456", "457", "458"].map(campaignId => ({ ...config.targets[0], campaignId }));
  ledger.configs[0].config.maxReadsPerRun = 6;
  await fs.writeFile(filePath, JSON.stringify(ledger));
  clock += 31 * 86400000;
  expect((await evidence()).evidence.expectedOccurrences).toBe(8640);
  expect(read).not.toHaveBeenCalled();
});
it("claim pages retain an append-stable snapshot, filter binding and strict malformed-input rejection", async () => {
  await configure(); await service.run(); clock += 15 * 60000; await service.run();
  const first = await service.admin({ operation: "inspect", configRevision: 1, limit: 1 }) as Awaited<ReturnType<typeof evidence>>;
  expect(first.nextCursor).toBeTruthy();
  clock += 15 * 60000; await service.run();
  const second = await service.admin({ operation: "inspect", configRevision: 1, limit: 1, cursor: first.nextCursor }) as Awaited<ReturnType<typeof evidence>>;
  const altered = JSON.parse(Buffer.from(first.nextCursor!, "base64url").toString("utf8"));
  altered.offset = 0;
  await expect(service.admin({ operation: "inspect", configRevision: 1, limit: 1, cursor: Buffer.from(JSON.stringify(altered)).toString("base64url") })).rejects.toThrow();
  expect(second.history).toHaveLength(1); expect(second.history[0].key).not.toBe(first.history[0].key); expect(second.nextCursor).toBeNull();
  for (const patch of [{ cursor: "bad" }, { cursor: first.nextCursor, limit: 2 }, { cursor: first.nextCursor, configRevision: undefined }, { now: clock + 1 }, { limit: 101 }, { limit: 0 }, { limit: 1.5 }, { limit: "1" }, { cursor: "" }, { configRevision: -1 }, { configRevision: null }, { offset: 1 }, { configLimit: 51 }, { configRevision: 999 }, { replay: true }])
    await expect(service.admin({ operation: "inspect", configRevision: 1, limit: 1, ...patch })).rejects.toThrow();
});
it("config pages are bounded and revision-anchored when another configuration appends", async () => {
  await configure(); await configure(1, { enabled: false });
  const first = await service.admin({ operation: "inspect", configLimit: 1 }) as { configs: { revision: number }[]; nextConfigBeforeRevision: number };
  expect(first.configs.map(x => x.revision)).toEqual([2]);
  await configure(2, { enabled: false, killed: true });
  const older = await service.admin({ operation: "inspect", configLimit: 1, configBeforeRevision: first.nextConfigBeforeRevision }) as typeof first;
  expect(older.configs.map(x => x.revision)).toEqual([1]);
});
it.each(["UNAUTHORIZED", "FORBIDDEN"])("rechecks historical company and current config permissions after reading: %s", async error => {
  await configure(); await configure(1, { enabled: false, targets: [] });
  let calls = 0;
  const scoped = createScheduledShadow({ filePath, draftPath, now: () => clock, readCampaign: read, jobEnabled: () => enabled,
    authorizeAdmin: async companies => { calls++; if (calls >= 4 && companies.includes("MBC")) throw new Error(error); return "human-fixture"; } });
  await expect(scoped.admin({ operation: "inspect", configRevision: 1 })).rejects.toThrow(error);
  expect(calls).toBe(4); expect(read).not.toHaveBeenCalled();
});
