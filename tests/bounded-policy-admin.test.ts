import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { createBoundedPolicyDraftRepository } from "../lib/automation/bounded-policy-store";
import { join } from "node:path";
import { createBoundedPolicyAdmin } from "../lib/automation/bounded-policy-admin";
import type { SessionUser } from "../lib/auth";
import type { GoogleCampaignState } from "../lib/campaigns/mutations";

const mocks = vi.hoisted(() => ({ currentUser: vi.fn(), read: vi.fn(), path: "" }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.currentUser }));
vi.mock("@/lib/campaigns/mutations", () => ({ readGoogleCampaignState: mocks.read }));
vi.mock("@/lib/automation/bounded-policy-admin", async importOriginal => {
  const actual = await importOriginal<typeof import("../lib/automation/bounded-policy-admin")>();
  return { ...actual, createBoundedPolicyAdmin: (deps: Parameters<typeof actual.createBoundedPolicyAdmin>[0]) => actual.createBoundedPolicyAdmin({ ...deps, filePath: mocks.path }) };
});
import { POST } from "../app/api/settings/bounded-policy/route";
const human: SessionUser = { id: "human", name: "Fixture", email: "fixture@example.invalid", role: "super_admin", companies: ["ALL"] };
const policy = { schemaVersion: 1, revision: "1", mode: "shadow", ownerRef: "owner", approverRef: "approver", companyIds: ["MBC"], accountIds: ["123"], campaignIds: ["456"], action: "google_daily_budget", currency: "USD", moneyScale: 100, validFromMs: 0, expiresAtMs: 8000000000000, direction: "lower_only", maxChangeBps: 500, maxAbsoluteChange: 100, floor: 100, ceiling: 2000, maxDailyAbsoluteDelta: 100, maxDailyAttempts: 2, cooldownMs: 100, maxDataAgeMs: 500, sourceIds: ["source"], minSamples: 10 };
const state: GoogleCampaignState = { accountId: "123", campaignId: 456, resourceName: "customers/123/campaigns/456", dailyBudget: 10, currency: "USD", name: "fixture", status: "ENABLED", budgetOwnership: { safe: true, explicitlyShared: false, referenceCount: 1, linkedCampaigns: ["customers/123/campaigns/456"] } };
const nonce = "11111111-1111-4111-8111-111111111111";
const candidate = { companyId: "MBC", accountId: "123", campaignId: "456", proposedValue: 950 };
let dir: string, path: string, service: ReturnType<typeof createBoundedPolicyAdmin>;
const save = () => service.handle({ operation: "save", policyId: "draft", expectedRevision: 0, policy });
const evaluate = () => service.handle({ operation: "evaluate", nonce, policyId: "draft", expectedRevision: 1, candidate });
beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("NETWORK_FORBIDDEN"); })); mocks.currentUser.mockResolvedValue(human); mocks.read.mockResolvedValue(state);
  dir = await fs.mkdtemp(join(tmpdir(), "bounded-admin-")); path = join(dir, "drafts.json"); mocks.path = path;
  service = createBoundedPolicyAdmin({ filePath: path, currentUser: mocks.currentUser, readCampaign: mocks.read });
});
afterEach(async () => { vi.unstubAllGlobals(); await fs.rm(dir, { recursive: true, force: true }); });
async function setup() { await service.handle({ operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" }); await save(); }
describe("Admin temporary store and manual observations", () => {
  it("initializes explicitly, saves, validates and observes actual adapter state with honest blockers", async () => {
    await setup(); const result = await evaluate();
    expect(result).toMatchObject({ executionAllowed: false, status: "BLOCKED", currentValue: 1000, difference: -50, persisted: true });
    expect(result).toHaveProperty("reasons", expect.arrayContaining(["AUTHORITY_UNVERIFIED", "RUNTIME_UNVERIFIED", "SOURCE_UNVERIFIED"]));
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith("MBC", "456");
  });
  it("does not recreate a lost journal with surviving marker", async () => {
    await setup(); await fs.unlink(path);
    await expect(service.handle({ operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" })).rejects.toThrow();
    await expect(fs.stat(path)).rejects.toMatchObject({ code: "ENOENT" });
  });
  it.each([null, { ...human, role: "admin" }, { ...human, mustChangePassword: true }])("denies non-current-human-admin %j", async user => {
    mocks.currentUser.mockResolvedValue(user); await expect(save()).rejects.toThrow(); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("rejects every unknown company including secondary policy scope", async () => {
    await setup(); await expect(service.handle({ operation: "save", policyId: "other", expectedRevision: 0, policy: { ...policy, companyIds: ["MBC", "UNKNOWN"] } })).rejects.toThrow("COMPANY_SCOPE_DENIED");
  });
  it("denies cross-scope candidate before read", async () => {
    await setup(); await expect(service.handle({ operation: "evaluate", nonce, policyId: "draft", expectedRevision: 1, candidate: { ...candidate, accountId: "999" } })).rejects.toThrow("SCOPE_MISMATCH"); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("rechecks authorization after provider read", async () => {
    await setup(); mocks.read.mockImplementation(async () => { mocks.currentUser.mockResolvedValue({ ...human, mustChangePassword: true }); return state; });
    await expect(evaluate()).rejects.toThrow("FORBIDDEN");
  });
  it("rejects changed session subject after provider read", async () => {
    await setup(); mocks.read.mockImplementation(async () => { mocks.currentUser.mockResolvedValue({ ...human, id: "other-human" }); return state; });
    await expect(evaluate()).rejects.toThrow("FORBIDDEN");
  });
  it("rejects changed current mapping", async () => {
    await setup(); mocks.read.mockResolvedValue({ ...state, accountId: "999" }); expect(await evaluate()).toMatchObject({ status: "read_failed", reasons: expect.arrayContaining(["CURRENT_MAPPING_MISMATCH"]), currentValue: null });
  });
  it.each(["archive", "save"])("rejects policy %s during read", async operation => {
    await setup(); mocks.read.mockImplementation(async () => {
      await service.handle({ operation, policyId: "draft", expectedRevision: 1, ...(operation === "save" ? { policy: { ...policy, revision: "2" } } : {}) }); return state;
    }); await expect(evaluate()).rejects.toThrow("DRAFT_REVISION_CONFLICT");
  });
  it("rejects stale revision and archived policy before read", async () => {
    await setup(); await service.handle({ operation: "archive", policyId: "draft", expectedRevision: 1 });
    await expect(evaluate()).rejects.toThrow("DRAFT_REVISION_CONFLICT");
    await expect(service.handle({ operation: "evaluate", nonce, policyId: "draft", expectedRevision: 2, candidate })).rejects.toThrow("DRAFT_ARCHIVED");
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it.each([{ trustedSnapshot: { runtimeAttested: true } }, { actor: "admin" }, { approved: true }])("rejects forged flags %j", async flags => {
    await setup(); await expect(service.handle({ operation: "evaluate", nonce, policyId: "draft", expectedRevision: 1, candidate, ...flags })).rejects.toThrow(); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("bounds a stalled provider read and never persists a late result", async () => {
    await setup();
    const before = await fs.readFile(path, "utf8");
    let resolve!: (value: GoogleCampaignState) => void;
    let entered!: () => void;
    const started = new Promise<void>(done => { entered = done; });
    mocks.read.mockImplementation(() => { entered(); return new Promise<GoogleCampaignState>(done => { resolve = done; }); });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const pending = evaluate();
      const completed = expect(pending).resolves.toMatchObject({ status: "read_failed", reasons: expect.arrayContaining(["SOURCE_READ_TIMEOUT"]) });
      await started;
      await vi.advanceTimersByTimeAsync(5000);
      await completed;
      const timedOut = await fs.readFile(path, "utf8");
      expect(timedOut).not.toBe(before);
      resolve(state);
      await Promise.resolve();
      expect(await fs.readFile(path, "utf8")).toBe(timedOut);
      expect(mocks.read).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it("rejects canary drafts", async () => { await setup(); await expect(service.handle({ operation: "save", policyId: "other", expectedRevision: 0, policy: { ...policy, mode: "canary" } })).rejects.toThrow(); });
});
describe("durable manual shadow", () => {
  const history = (offset = 0, limit = 20) => service.handle({ operation: "history", policyId: "draft", offset, limit }) as Promise<{ records: { eventId: string }[]; nextOffset: number | null }>;
  it("retains one event through restart and concurrent duplicate requests without another read", async () => {
    await setup();
    const results = await Promise.all(Array.from({ length: 6 }, () => evaluate()));
    expect(results.every(r => (r as { eventId: string }).eventId === (results[0] as { eventId: string }).eventId)).toBe(true);
    expect(mocks.read).toHaveBeenCalledTimes(1);
    service = createBoundedPolicyAdmin({ filePath: path, currentUser: mocks.currentUser, readCampaign: mocks.read });
    expect(await evaluate()).toMatchObject({ duplicate: true, persisted: true });
    expect(mocks.read).toHaveBeenCalledTimes(1);
    expect((await history()).records).toHaveLength(1);
  });
  it("binds nonce to candidate, policy hash and actor", async () => {
    await setup(); await evaluate();
    await expect(service.handle({ operation: "evaluate", nonce, policyId: "draft", expectedRevision: 1, candidate: { ...candidate, proposedValue: 940 } })).rejects.toThrow("SHADOW_NONCE_CONFLICT");
    mocks.currentUser.mockResolvedValue({ ...human, id: "other" });
    await expect(evaluate()).rejects.toThrow("SHADOW_NONCE_CONFLICT");
    mocks.currentUser.mockResolvedValue(human);
    await service.handle({ operation: "save", policyId: "draft", expectedRevision: 1, policy: { ...policy, revision: "2" } });
    await expect(service.handle({ operation: "evaluate", nonce, policyId: "draft", expectedRevision: 2, candidate })).rejects.toThrow("SHADOW_NONCE_CONFLICT");
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });
  it("paginates without repeats when newer observations arrive", async () => {
    await setup();
    for (let i = 0; i < 3; i++) await service.handle({ operation: "evaluate", nonce: randomUUID(), policyId: "draft", expectedRevision: 1, candidate });
    const first = await history(0, 2);
    await service.handle({ operation: "evaluate", nonce: randomUUID(), policyId: "draft", expectedRevision: 1, candidate });
    const next = await history(first.nextOffset!, 2);
    expect(next.records).toHaveLength(1);
    expect(new Set([...first.records, ...next.records].map(r => r.eventId)).size).toBe(3);
    expect(next.nextOffset).toBeNull();
  });
  it("sanitizes provider errors and never stores raw state or PII", async () => {
    await setup(); mocks.read.mockRejectedValue(new Error("private-token fixture@example.invalid"));
    expect(await evaluate()).toMatchObject({ status: "read_failed", currentValue: null, currency: null });
    const bytes = await fs.readFile(path, "utf8");
    expect(bytes).not.toMatch(/private-token|fixture@example|linkedCampaigns|resourceName/);
  });
  it.each(["archive", "save", "revoke"])("appends nothing when %s occurs during read", async action => {
    await setup();
    mocks.read.mockImplementation(async () => {
      if (action === "revoke") mocks.currentUser.mockResolvedValue({ ...human, role: "viewer" });
      else await service.handle({ operation: action, policyId: "draft", expectedRevision: 1, ...(action === "save" ? { policy: { ...policy, revision: "2" } } : {}) });
      return state;
    });
    await expect(evaluate()).rejects.toThrow();
    expect(JSON.parse(await fs.readFile(path, "utf8")).observations).toEqual([]);
  });
  it("rechecks current authority under the append lock immediately before publication", async () => {
    await setup();
    mocks.read.mockImplementation(async () => {
      let checks = 0;
      mocks.currentUser.mockImplementation(async () => ++checks < 3 ? human : { ...human, role: "viewer" });
      return state;
    });
    await expect(evaluate()).rejects.toThrow("FORBIDDEN");
    expect(JSON.parse(await fs.readFile(path, "utf8")).observations).toEqual([]);
  });
  it("does not append a timeout when authority was revoked; a late result cannot recover it", async () => {
    await setup();
    let finish!: (s: GoogleCampaignState) => void, entered!: () => void;
    const started = new Promise<void>(r => { entered = r; });
    mocks.read.mockImplementation(() => { entered(); return new Promise<GoogleCampaignState>(r => { finish = r; }); });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const pending = evaluate(); const rejected = expect(pending).rejects.toThrow("FORBIDDEN");
      await started; mocks.currentUser.mockResolvedValue({ ...human, role: "viewer" });
      await vi.advanceTimersByTimeAsync(5000); await rejected;
      finish(state); await Promise.resolve();
      expect(JSON.parse(await fs.readFile(path, "utf8")).observations).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it("requires offline migration without disabling v1 draft operations and restores backup", async () => {
    await setup();
    const initial = JSON.parse(await fs.readFile(path, "utf8"));
    await fs.writeFile(path, JSON.stringify({ schemaVersion: 1, audit: initial.audit }));
    const original = await fs.readFile(path, "utf8");
    const marker = await fs.readFile(`${path}.initialized`, "utf8");
    await expect(evaluate()).rejects.toThrow("SHADOW_MIGRATION_REQUIRED");
    expect(mocks.read).not.toHaveBeenCalled();
    expect(await fs.readFile(path, "utf8")).toBe(original);
    await service.handle({ operation: "inspect" });
    await service.handle({ operation: "save", policyId: "other", expectedRevision: 0, policy });
    const backup = join(dir, "backup.json");
    const repo = createBoundedPolicyDraftRepository({ filePath: path, verifyDraftCaller: async () => ({ subjectRef: "offline-operator" }) });
    const before = await repo.audit();
    await repo.migrateOffline({ confirmation: "OFFLINE_BACKUP_VERIFIED", backupPath: backup }, null);
    expect(await repo.audit()).toEqual(before);
    expect(await fs.readFile(`${path}.initialized`, "utf8")).toBe(marker);
    expect(await fs.readFile(`${backup}.initialized`, "utf8")).toBe(marker);
    const restored = join(dir, "restored.json");
    await fs.copyFile(backup, restored); await fs.copyFile(`${backup}.initialized`, `${restored}.initialized`);
    const restoreRepo = createBoundedPolicyDraftRepository({ filePath: restored, verifyDraftCaller: async () => ({ subjectRef: "offline-operator" }) });
    expect(await restoreRepo.audit()).toEqual(before);
    await evaluate();
    expect((await history()).records).toHaveLength(1);
    await expect(repo.migrateOffline({ confirmation: "OFFLINE_BACKUP_VERIFIED", backupPath: backup }, null)).rejects.toThrow("MIGRATION_NOT_REQUIRED");
    expect(await restoreRepo.audit()).toEqual(before);
  });
  it("runs the explicit offline CLI on a temporary v1 store only", async () => {
    await setup();
    const original = JSON.parse(await fs.readFile(path, "utf8"));
    await fs.writeFile(path, JSON.stringify({ schemaVersion: 1, audit: original.audit }));
    const backup = join(dir, "cli-backup.json");
    const result = await promisify(execFile)(process.execPath, ["scripts/migrate-bounded-shadow.mjs", "--offline-writers-stopped", path, backup, "fixture-operator"], { timeout: 15000 });
    expect(result.stdout).toContain("Migration validated");
    expect(JSON.parse(await fs.readFile(path, "utf8"))).toEqual({ ...original, schemaVersion: 2 });
    expect(JSON.parse(await fs.readFile(backup, "utf8"))).toEqual({ schemaVersion: 1, audit: original.audit });
    expect(mocks.read).not.toHaveBeenCalled();
    await expect(promisify(execFile)(process.execPath, ["scripts/migrate-bounded-shadow.mjs", "--offline-writers-stopped", path, backup, "fixture-operator"], { timeout: 15000 })).rejects.toThrow();
  }, 30000);
  it("actual route history requires current session/company and strict bounded body", async () => {
    await setup(); await evaluate();
    const response = await POST(request({ operation: "history", policyId: "draft", limit: 1 }));
    expect(response.status).toBe(200); expect((await response.json()).records).toHaveLength(1);
    for (const extra of [{ limit: 51 }, { actor: "forged" }, { trusted: true }, { offset: -1 }]) {
      expect((await POST(request({ operation: "history", policyId: "draft", ...extra }))).status).toBe(400);
    }
    mocks.currentUser.mockResolvedValue({ ...human, role: "viewer" });
    expect((await POST(request({ operation: "history", policyId: "draft" }))).status).toBe(403);
    mocks.currentUser.mockResolvedValue(null);
    expect((await POST(request({ operation: "history", policyId: "draft" }))).status).toBe(401);
  });
});

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://bind:3000/api/settings/bounded-policy", { method: "POST", headers: { origin: "https://admin.invalid", host: "admin.invalid", "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}
const csrfCases: Record<string, string>[] = [{ origin: "https://evil.invalid" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "content-type": "text/plain" }, { host: "other.invalid", "x-forwarded-host": "admin.invalid" }];
describe("actual route guards — rejected requests never reach runtime store", () => {
  it.each(csrfCases)("rejects CSRF %j", async headers => {
    expect((await POST(request({ operation: "inspect" }, headers))).status).toBe(403);
  });
  it("runs actual handler initialize/save/inspect/evaluate/archive on temporary storage", async () => {
    for (const command of [
      { operation: "initialize", confirmation: "FIRST_USE_PERSISTENT_VOLUME" },
      { operation: "save", policyId: "draft", expectedRevision: 0, policy },
      { operation: "inspect" },
      { operation: "evaluate", nonce, policyId: "draft", expectedRevision: 1, candidate },
      { operation: "archive", policyId: "draft", expectedRevision: 1 },
    ]) {
      const response = await POST(request(command)); expect(response.status).toBe(200);
      expect(await response.json()).toHaveProperty("executionAllowed", false);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect((await POST(request({ operation: "save", policyId: "draft", expectedRevision: 0, policy }))).status).toBe(409);
  });
  it("compares actual Host even when request URL is a bind hostname", async () => {
    const response = await POST(request({ operation: "inspect", forged: true })); expect(response.status).toBe(400);
  });
  it("bounds bytes despite a forged Content-Length", async () => {
    expect((await POST(request({ operation: "inspect", text: "x".repeat(17000) }, { "content-length": "1" }))).status).toBe(413);
  });
  it("rejects bearer-only authorization", async () => {
    mocks.currentUser.mockResolvedValue(null); expect((await POST(request({ operation: "inspect" }, { authorization: "Bearer fixture" }))).status).toBe(401);
  });
  it.each([{ role: "viewer" }, { mustChangePassword: true }, { id: "seo_external" }])("rejects session guard %j", async patch => {
    mocks.currentUser.mockResolvedValue({ ...human, ...patch }); expect((await POST(request({ operation: "inspect" }))).status).toBe(403);
  });
  it("rejects client current values and trusted flags", async () => {
    expect((await POST(request({ operation: "evaluate", nonce, policyId: "draft", expectedRevision: 1, candidate: { ...candidate, currentValue: 1000, sourceVerified: true } }))).status).toBe(400);
  });
});
