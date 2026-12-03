import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import ts from "typescript";
import { createBoundedPolicyDraftRepository, type BoundedDraftRecord } from "../lib/automation/bounded-policy-store";

const policy = {
  schemaVersion: 1, revision: "1", mode: "shadow", ownerRef: "owner", approverRef: "approver",
  companyIds: ["company"], accountIds: ["account"], campaignIds: ["campaign"],
  action: "google_daily_budget", currency: "USD", moneyScale: 100,
  validFromMs: 100, expiresAtMs: 1000, direction: "lower_only", maxChangeBps: 500,
  maxAbsoluteChange: 50, floor: 100, ceiling: 2000, maxDailyAbsoluteDelta: 100,
  maxDailyAttempts: 2, cooldownMs: 100, maxDataAgeMs: 500, sourceIds: ["source"], minSamples: 10,
};
const session = Symbol("fixture verified server session");
let dir: string, filePath: string;
function repo() {
  return createBoundedPolicyDraftRepository({ filePath, now: () => 123,
    verifyDraftCaller: async context => {
      if (context !== session) throw new Error("UNVERIFIED_CALLER");
      return { subjectRef: "human-fixture" };
    } });
}
const save = (repository = repo(), expectedRevision = 0, patch = {}) => repository.save({
  policyId: "draft", expectedRevision, policy: { ...policy, revision: String(expectedRevision + 1), ...patch },
}, session);
beforeEach(async () => { dir = await fs.mkdtemp(join(tmpdir(), "bounded-draft-")); filePath = join(dir, "store.json"); });
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(dir, { recursive: true, force: true }); });

// Compile the actual source with the installed compiler; children are independent native
// Node processes, without Vitest's module cache or in-process lock state.
async function nativeWorkers(actions: string[], expectedRevision = 0, wait = 1000) {
  const require = createRequire(import.meta.url);
  for (const name of ["locked-journal", "bounded-policy", "bounded-policy-store"]) {
    const source = await fs.readFile(new URL(`../lib/automation/${name}.ts`, import.meta.url), "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
      .replaceAll('require("zod")', `require(${JSON.stringify(require.resolve("zod"))})`);
    await fs.writeFile(join(dir, `${name}.js`), compiled);
  }
  const workers = actions.map(action => {
    const script = `
      const { createBoundedPolicyDraftRepository } = require(${JSON.stringify(join(dir, "bounded-policy-store.js"))});
      const repository = createBoundedPolicyDraftRepository({ filePath: ${JSON.stringify(filePath)}, lockWaitMs: ${wait},
        now: () => 123, verifyDraftCaller: async () => ({ subjectRef: 'native-fixture' }) });
      process.once('message', async () => {
        try {
          const action = ${JSON.stringify(action)};
          if (action === 'initialize') await repository.initialize(null);
          else if (action === 'observe') {
            const prior = await repository.read('draft');
            await repository.appendObservation({ policyId: 'draft', revision: prior.revision, policyHash: prior.hash,
              nonce: '11111111-1111-4111-8111-111111111111', companyId: 'company', accountId: '123', campaignId: '456',
              proposedValue: 950, currentValue: 1000, currency: 'USD', policyCurrency: 'USD', moneyScale: 100,
              startedAtMs: 100, readCompletedAtMs: 110, dataObservedAtMs: null, sourceAdapter: 'readGoogleCampaignState',
              status: 'blocked', reasons: ['AUTHORITY_UNVERIFIED', 'RUNTIME_UNVERIFIED', 'SOURCE_UNVERIFIED', 'QUOTA_UNVERIFIED'] }, null);
          }
          else if (action === 'archive') await repository.archive({ policyId: 'draft', expectedRevision: ${expectedRevision} }, null);
          else await repository.save({ policyId: 'draft', expectedRevision: ${expectedRevision},
            policy: ${JSON.stringify({ ...policy, revision: String(expectedRevision + 1) })} }, null);
          process.send({ ok: true });
        } catch (error) { process.send({ ok: false, error: error.message }); }
        process.disconnect();
      });
      process.send({ ready: true });
    `;
    const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
    let stderr = "";
    child.stderr!.on("data", data => { stderr += data; });
    let result: { ok: boolean; error?: string };
    const ready = new Promise<void>((resolve, reject) => {
      child.on("message", message => { if ((message as { ready?: boolean }).ready) resolve(); });
      child.once("error", reject);
      child.once("exit", () => reject(new Error(`child exited before ready: ${stderr}`)));
    });
    const done = new Promise<{ ok: boolean; error?: string }>((resolve, reject) => {
      child.on("message", message => { if ("ok" in (message as object)) result = message as typeof result; });
      child.once("error", reject);
      child.once("exit", code => code === 0 && result ? resolve(result) : reject(new Error(`child failed: ${code} ${stderr}`)));
    });
    return { child, ready, done };
  });
  try {
    await Promise.all(workers.map(w => w.ready));
    workers.forEach(w => w.child.send("go"));
    return await Promise.all(workers.map(w => w.done));
  } finally { workers.forEach(w => { if (w.child.exitCode === null) w.child.kill(); }); }
}

describe("nonexecuting draft repository", () => {
  it("requires explicit setup; supports restart, update, archive and historical audit", async () => {
    await expect(repo().list()).rejects.toThrow();
    await repo().initialize(session);
    expect(await repo().list()).toEqual([]);
    expect(await repo().read("unknown")).toBeNull();
    const first = await save();
    const second = await save(repo(), 1, { mode: "off" });
    expect(second.previousHash).toBe(first.hash);
    expect(second.hash).not.toBe(first.hash);
    const archived = await repo().archive({ policyId: "draft", expectedRevision: 2 }, session);
    expect(archived).toMatchObject({ revision: 3, lifecycle: "revoked", operation: "archive" });
    expect(await repo().read("draft")).toEqual(archived);
    expect((await repo().audit())[0]).toEqual(first);
    await repo().initialize(session);
    expect(await repo().audit()).toHaveLength(3);
    await expect(save(repo(), 3)).rejects.toThrow("DRAFT_ARCHIVED");
    await expect(repo().archive({ policyId: "draft", expectedRevision: 3 }, session)).rejects.toThrow("DRAFT_ARCHIVED");
  });
  it("deduplicates immutable shadow events across independent native processes and restart", async () => {
    await repo().initialize(session);
    await save(repo(), 0, { accountIds: ["123"], campaignIds: ["456"] });
    const before = await repo().audit();
    expect(await nativeWorkers(["observe", "observe", "observe"])).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    const journal = JSON.parse(await fs.readFile(filePath, "utf8"));
    expect(journal.observations).toHaveLength(1);
    expect(await repo().audit()).toEqual(before);
    expect((await repo().shadow({ policyId: "draft" }, session)).records[0].eventId).toBe(journal.observations[0].eventId);
    journal.observations[0].proposedValue++;
    await fs.writeFile(filePath, JSON.stringify(journal));
    await expect(repo().read("draft")).rejects.toThrow("INVALID_SHADOW_JOURNAL");
  });
  it("checks current revision under the shared lock across repository instances", async () => {
    await repo().initialize(session);
    const results = await Promise.allSettled([save(repo()), save(repo())]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    expect(await repo().audit()).toHaveLength(1);
    await expect(save(repo(), 0)).rejects.toThrow("DRAFT_REVISION_CONFLICT");
    await expect(repo().archive({ policyId: "draft", expectedRevision: 2 }, session)).rejects.toThrow("DRAFT_REVISION_CONFLICT");
  });
  it.each([{ mode: undefined }, { mode: "canary" }, { approved: true }, { token: "secret" },
    { schemaVersion: 2 }, { maxDailyAttempts: undefined }, { revision: "wrong" }])("rejects unknown/default/activation input %j", async patch => {
    await repo().initialize(session);
    const before = await fs.readFile(filePath, "utf8");
    await expect(save(repo(), 0, patch)).rejects.toThrow();
    expect(await fs.readFile(filePath, "utf8")).toBe(before);
  });
  it("never accepts a raw actor string or forged actor object as authentication", async () => {
    await expect(repo().initialize("admin")).rejects.toThrow("UNVERIFIED_CALLER");
    await repo().initialize(session);
    for (const context of ["admin", { subjectRef: "admin", approved: true }]) {
      await expect(repo().save({ policyId: "draft", expectedRevision: 0, policy }, context)).rejects.toThrow("UNVERIFIED_CALLER");
    }
    expect(await repo().audit()).toEqual([]);
  });
  it("returns detached snapshots and retains all old audit entries", async () => {
    await repo().initialize(session);
    const first = await save();
    first.policy.companyIds.push("tampered");
    const audit = await repo().audit();
    audit.length = 0;
    expect((await repo().read("draft"))?.policy.companyIds).toEqual(["company"]);
    expect(await repo().audit()).toHaveLength(1);
  });
  it.each(["{", "{}", '{"schemaVersion":2,"audit":[]}', '{"schemaVersion":1,"audit":[],"extra":true}'])("fails closed on malformed storage %s", async content => {
    await fs.writeFile(filePath, content);
    await expect(repo().list()).rejects.toThrow();
    await expect(repo().initialize(session)).rejects.toThrow();
    await expect(save()).rejects.toThrow();
    expect(await fs.readFile(filePath, "utf8")).toBe(content);
  });
  it("detects hash, version, sequence and lifecycle corruption", async () => {
    await repo().initialize(session); await save(); await save(repo(), 1);
    const original = await fs.readFile(filePath, "utf8");
    for (const mutate of [
      (s: { audit: BoundedDraftRecord[] }) => { s.audit[0].policy.floor++; },
      (s: { audit: BoundedDraftRecord[] }) => { s.audit[1].previousHash = null; },
      (s: { audit: BoundedDraftRecord[] }) => { s.audit[1].revision = 9; },
      (s: { audit: BoundedDraftRecord[] }) => { Object.assign(s.audit[1], { lifecycle: "active" }); },
      (s: { audit: BoundedDraftRecord[] }) => { Reflect.deleteProperty(s.audit[0].policy, "mode"); },
    ]) {
      const state = JSON.parse(original); mutate(state);
      await fs.writeFile(filePath, JSON.stringify(state));
      await expect(repo().audit()).rejects.toThrow();
    }
  });
  it("preserves committed data on read failure and atomic rename failure; retry works", async () => {
    await repo().initialize(session); await save();
    const before = await fs.readFile(filePath, "utf8");
    const read = vi.spyOn(fs, "readFile").mockRejectedValueOnce(new Error("read denied"));
    await expect(save(repo(), 1)).rejects.toThrow("read denied"); read.mockRestore();
    // Fail at the actual atomic commit boundary after the temporary file is written.
    const rename = vi.spyOn(fs, "rename").mockRejectedValueOnce(new Error("rename denied"));
    await expect(save(repo(), 1)).rejects.toThrow("rename denied"); rename.mockRestore();
    expect(await fs.readFile(filePath, "utf8")).toBe(before);
    expect(await repo().audit()).toHaveLength(1);
    await save(repo(), 1);
    expect(await repo().audit()).toHaveLength(2);
  });
  it("propagates write failure without changing the prior journal", async () => {
    await repo().initialize(session); const before = await fs.readFile(filePath, "utf8");
    vi.spyOn(fs, "open").mockImplementationOnce(async () => { throw new Error("disk full"); });
    await expect(save()).rejects.toThrow("disk full");
    expect(await fs.readFile(filePath, "utf8")).toBe(before);
  });
});

describe("OS process locking and fail-closed paths", () => {
  it("serializes concurrent native initialization without resetting a journal", async () => {
    expect(await nativeWorkers(["initialize", "initialize", "initialize"])).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    await save();
    expect(await nativeWorkers(["initialize", "initialize"])).toEqual([{ ok: true }, { ok: true }]);
    expect(await repo().audit()).toHaveLength(1);
  });
  it("allows one native same-revision winner and retains the complete hash chain", async () => {
    await repo().initialize(session); await save();
    const first = (await repo().audit())[0];
    const results = await nativeWorkers(["save", "archive", "save"], 1);
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.filter(r => !r.ok).map(r => r.error)).toEqual(["DRAFT_REVISION_CONFLICT", "DRAFT_REVISION_CONFLICT"]);
    const audit = await repo().audit();
    expect(audit).toHaveLength(2);
    expect(audit[0]).toEqual(first);
    expect(audit[1].previousHash).toBe(first.hash);
  });
  it("times out native writers without unlinking or reclaiming an existing lock", async () => {
    await repo().initialize(session);
    await fs.writeFile(`${filePath}.lock`, "operator-owned stuck lock");
    const before = await fs.stat(`${filePath}.lock`);
    const results = await nativeWorkers(["save", "initialize", "archive"], 1, 50);
    expect(results.every(r => !r.ok && r.error === "DRAFT_LOCK_UNAVAILABLE")).toBe(true);
    expect((await fs.stat(`${filePath}.lock`)).ino).toBe(before.ino);
    expect(await fs.readFile(`${filePath}.lock`, "utf8")).toBe("operator-owned stuck lock");
    expect(await repo().audit()).toEqual([]);
  });
  it("native operations preserve corrupt storage", async () => {
    await fs.writeFile(filePath, "{broken");
    expect((await nativeWorkers(["initialize", "save", "archive"])).every(r => !r.ok)).toBe(true);
    expect(await fs.readFile(filePath, "utf8")).toBe("{broken");
  });
  it("never clobbers a file created at the initialization publication boundary", async () => {
    let calls = 0;
    const repository = createBoundedPolicyDraftRepository({ filePath, verifyDraftCaller: async () => {
      if (++calls === 2) await fs.writeFile(filePath, "concurrent external file", { flag: "wx" });
      return { subjectRef: "fixture" };
    } });
    await expect(repository.initialize(null)).rejects.toThrow();
    expect(await fs.readFile(filePath, "utf8")).toBe("concurrent external file");
  });
  it.each(["initialize", "save", "archive"])("rechecks current authority before publishing %s", async operation => {
    await repo().initialize(session); await save();
    const before = await fs.readFile(filePath, "utf8");
    if (operation === "initialize") await fs.unlink(filePath);
    let calls = 0;
    const repository = createBoundedPolicyDraftRepository({ filePath, verifyDraftCaller: async () => {
      if (++calls === 2) throw new Error("AUTHORITY_REVOKED");
      return { subjectRef: "fixture" };
    } });
    const request = operation === "initialize" ? repository.initialize(null) : operation === "save" ? save(repository, 1) : repository.archive({ policyId: "draft", expectedRevision: 1 }, null);
    await expect(request).rejects.toThrow("AUTHORITY_REVOKED");
    if (operation === "initialize") await expect(fs.lstat(filePath)).rejects.toMatchObject({ code: "ENOENT" });
    else expect(await fs.readFile(filePath, "utf8")).toBe(before);
  });
  it("checks authority after waiting for an OS lock", async () => {
    await repo().initialize(session);
    await fs.writeFile(`${filePath}.lock`, "held by fixture");
    let authorized = true;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const originalOpen = fs.open.bind(fs);
    const spy = vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      if (args[0] === `${filePath}.lock`) release();
      return originalOpen(...args);
    });
    const repository = createBoundedPolicyDraftRepository({ filePath, verifyDraftCaller: async () => {
      if (!authorized) throw new Error("AUTHORITY_REVOKED");
      return { subjectRef: "fixture" };
    } });
    const pending = save(repository);
    const rejection = expect(pending).rejects.toThrow("AUTHORITY_REVOKED");
    await waiting;
    authorized = false;
    await fs.unlink(`${filePath}.lock`); // Explicit fixture owner release, never repository recovery.
    await rejection;
    spy.mockRestore();
    expect(await repo().audit()).toEqual([]);
  });
  it("does not unlink a replacement lock when ownership is lost", async () => {
    await repo().initialize(session);
    const repository = createBoundedPolicyDraftRepository({ filePath, verifyDraftCaller: async () => {
      await fs.rename(`${filePath}.lock`, `${filePath}.original-lock`);
      await fs.writeFile(`${filePath}.lock`, "replacement lock", { flag: "wx" });
      throw new Error("fixture replaced lock");
    } });
    await expect(save(repository)).rejects.toThrow("DRAFT_LOCK_OWNERSHIP_LOST");
    expect(await fs.readFile(`${filePath}.lock`, "utf8")).toBe("replacement lock");
    expect(await repo().audit()).toEqual([]);
  });
  it("rejects symlink store, parent and lock paths without touching targets", async () => {
    const target = join(dir, "target");
    await fs.writeFile(target, "untouched");
    await fs.symlink(target, filePath);
    await expect(repo().initialize(session)).rejects.toThrow();
    await expect(repo().list()).rejects.toThrow("UNSAFE_DRAFT_PATH");
    await fs.unlink(filePath);
    await fs.symlink(target, `${filePath}.lock`);
    await expect(repo().initialize(session)).rejects.toThrow("UNSAFE_DRAFT_PATH");
    await fs.unlink(`${filePath}.lock`);
    const alias = join(dir, "alias");
    await fs.symlink(dir, alias);
    const repository = createBoundedPolicyDraftRepository({ filePath: join(alias, "store.json"), verifyDraftCaller: async () => ({ subjectRef: "fixture" }) });
    await expect(repository.initialize(null)).rejects.toThrow("UNSAFE_DRAFT_PATH");
    expect(await fs.readFile(target, "utf8")).toBe("untouched");
  });
});
