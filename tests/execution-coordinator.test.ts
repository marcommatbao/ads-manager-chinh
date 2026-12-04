import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { Socket } from "node:net";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { initializeCoordinatorOffline, ExecutionCoordinator, type CoordinationRequest, V1_SCHEMA } from "../lib/automation/execution-coordinator";
import { migrateCoordinatorV1Offline } from "../lib/automation/execution-coordinator-migration";
const dirs: string[] = [];
const fixturePaths = new WeakMap<ExecutionCoordinator, string>();
function fixture(initialize = true) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "coordinator-")); dirs.push(dir);
  const db = path.join(dir, "claims.sqlite");
  if (initialize) initializeCoordinatorOffline(db);
  const modulePath = path.join(dir, "coordinator.mjs");
  writeFileSync(modulePath, `import { Socket } from "node:net"; Socket.prototype.connect = function(){throw new Error("OUTBOUND_NETWORK_FORBIDDEN")}; globalThis.fetch = async function(){throw new Error("OUTBOUND_NETWORK_FORBIDDEN")};\n` + ts.transpileModule(readFileSync("lib/automation/execution-coordinator.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  return { db, module: modulePath };
}
const request = (extra: Partial<CoordinationRequest> = {}): CoordinationRequest => ({ approvalId: "a", decisionId: "decision", approvalSnapshotHash: "approval-hash", currency: "USD", moneyScale: 100, authorityEpoch: 0, budgetResource: "customers/1/campaignBudgets/1", budgetKind: "campaign_daily_budget", beforeBudgetMinor: 100, proposedBudgetMinor: 110, company: "MBC", provider: "google", accountId: "account", campaignId: "campaign", runId: "run", sourceScope: "registry-id", sourceHash: "sensitive-hash", sourceReadAt: new Date(Date.now() - 60000).toISOString(), expiresAt: new Date(Date.now() + 3600000).toISOString(), policyIdentity: "revision-1", limits: { maxMutationsPerDay: 5, maxMutationsPerRun: 5, cooldownHours: 24, maxAbsoluteBudgetDeltaPerDayMinor: 100, maxAbsoluteBudgetDeltaPerRunMinor: 100 }, ...extra });
function authorize(c: ExecutionCoordinator, r: CoordinationRequest) {
  const db = new DatabaseSync(fixturePaths.get(c)!);
  const control = db.prepare("SELECT 1 FROM execution_controls WHERE company=?").get(r.company); db.close();
  if (!control) c.setExecutionControl(r.company, null, true);
  c.registerCurrentPolicy(r.company, r.policyIdentity);
  c.registerSource(r, r.expiresAt);
  c.registerAuthorization(r, "trusted-approver");
}
function registeredFixtureClaim(c: ExecutionCoordinator, r: CoordinationRequest) {
  // Fixture ingestion is explicit and separate from the production claim API.
  const db = new DatabaseSync(fixturePaths.get(c)!);
  const exists = db.prepare("SELECT 1 FROM decision_authorizations WHERE approval_id=?").get(r.approvalId);
  db.close();
  if (!exists) authorize(c, r);
  return c.reserveAndClaim(r);
}
function coordinator(db: string) {
  const c = new ExecutionCoordinator(db);
  fixturePaths.set(c, db);
  return c;
}
function child(f: ReturnType<typeof fixture>, r: CoordinationRequest) {
  const c = coordinator(f.db);
  const db = new DatabaseSync(f.db);
  const exists = db.prepare("SELECT 1 FROM decision_authorizations WHERE approval_id=?").get(r.approvalId); db.close();
  if (!exists) authorize(c, r);
  c.close();
  return new Promise<string>((resolve, reject) => {
    const code = `import {ExecutionCoordinator} from ${JSON.stringify(f.module)}; try { const c=new ExecutionCoordinator(${JSON.stringify(f.db)}); console.log(c.reserveAndClaim(${JSON.stringify(r)}).status); c.close(); } catch(e) { console.log(e.message); }`;
    const p = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "pipe"] });
    let output = ""; p.stdout.on("data", b => output += b); p.on("error", reject); p.on("exit", code => code === 0 ? resolve(output.trim()) : reject(new Error(`child exit ${code}`)));
  });
}
it("process death during an uncommitted write rolls back and leaves no phantom quota", async () => {
  const f = fixture(); const c = coordinator(f.db); c.close();
  const code = `import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync(${JSON.stringify(f.db)}); db.exec("BEGIN IMMEDIATE; INSERT INTO execution_claims VALUES ('crashed','identity','MBC','google','account','campaign','run','2000-01-01',1)"); process.kill(process.pid,'SIGKILL');`;
  await new Promise<void>((resolve, reject) => {
    const processChild = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: "ignore" });
    processChild.on("error", reject);
    processChild.on("exit", (_code, signal) => signal === "SIGKILL" ? resolve() : reject(new Error("Crash fixture did not reach SIGKILL")));
  });
  const db = new DatabaseSync(f.db);
  expect(db.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(0);
  db.close();
  expect(await child(f, request())).toBe("claimed");
});

beforeEach(() => {
  vi.spyOn(Socket.prototype, "connect").mockImplementation(() => { throw new Error("OUTBOUND_NETWORK_FORBIDDEN"); });
  vi.stubGlobal("fetch", () => { throw new Error("OUTBOUND_NETWORK_FORBIDDEN"); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
it("competing OS processes: distinct approvals on same campaign have exactly one winner", async () => {
  const f = fixture(); const c = coordinator(f.db); c.close();
  const r = request(); const results = await Promise.all([child(f, r), child(f, { ...r, approvalId: "b", decisionId: "decision-b", sourceScope: "source-b" })]);
  expect(results.sort()).toEqual(["CAMPAIGN_EXECUTION_LOCKED", "claimed"].sort());
});
it.each(["daily", "run"])("competing OS processes enforce company %s cap across campaigns", async kind => {
  const f = fixture(); const c = coordinator(f.db); c.close();
  const r = request({ limits: { maxMutationsPerDay: kind === "daily" ? 1 : 5, maxMutationsPerRun: 1, cooldownHours: 0, maxAbsoluteBudgetDeltaPerDayMinor: 100, maxAbsoluteBudgetDeltaPerRunMinor: 100 } });
  const results = await Promise.all([child(f, r), child(f, { ...r, approvalId: "b", decisionId: "decision-b", sourceScope: "source-b", campaignId: "other", budgetResource: "customers/1/campaignBudgets/2", runId: kind === "daily" ? "other" : "run" })]);
  expect(results.filter(x => x === "claimed")).toHaveLength(1);
  expect(results).toContain(kind === "daily" ? "DAILY_MUTATION_LIMIT" : "RUN_MUTATION_LIMIT");
});
it("restart preserves replay and rejects changed identity without exposing hash", async () => {
  const f = fixture(), r = request();
  expect(await child(f, r)).toBe("claimed");
  expect(await child(f, r)).toBe("already_claimed");
  expect(await child(f, { ...r, sourceHash: "changed" })).toBe("EXECUTION_IDENTITY_CONFLICT");
});
it("company/provider/account scopes differ while company quotas span providers", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  try {
    registeredFixtureClaim(c, r);
    for (const extra of [{ company: "MBI" }, { provider: "meta" as const, budgetResource: null }, { accountId: "other" }]) expect(registeredFixtureClaim(c, { ...r, ...extra, approvalId: JSON.stringify(extra), decisionId: JSON.stringify(extra), sourceScope: JSON.stringify(extra) }).status).toBe("claimed");
    expect(() => registeredFixtureClaim(c, { ...r, approvalId: "cap", decisionId: "decision-cap", sourceScope: "source-cap", provider: "meta", budgetResource: null, campaignId: "other", limits: { ...r.limits, maxMutationsPerDay: 3, maxMutationsPerRun: 3 } })).toThrow("DAILY_MUTATION_LIMIT");
  } finally { c.close(); }
});
it("failed insert rolls back quota and claim atomically", () => {
  const f = fixture(), c = coordinator(f.db), admin = new DatabaseSync(f.db), r = request();
  admin.exec("CREATE TRIGGER fail BEFORE INSERT ON execution_claims BEGIN SELECT RAISE(ABORT, 'private failure'); END");
  expect(() => registeredFixtureClaim(c, r)).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
  expect(admin.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(0);
  admin.exec("DROP TRIGGER fail");
  expect(registeredFixtureClaim(c, r).status).toBe("claimed"); admin.close(); c.close();
});
it("fails closed for invalid dates, future source clocks and malformed limits", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  for (const patch of [{ sourceReadAt: "2026-02-30T00:00:00.000Z" }, { sourceReadAt: new Date(Date.now() + 60000).toISOString() }, { expiresAt: "invalid" }, { sourceScope: "" }, { policyIdentity: "" }, ...[NaN, Infinity, -1, 0.5, 10001].map(n => ({ limits: { ...r.limits, maxMutationsPerDay: n } }))]) expect(() => c.reserveAndClaim({ ...r, ...patch })).toThrow("INVALID_EXECUTION_COORDINATION");
  c.close();
});
it("future persisted claims, corruption and bounded busy locks fail closed", () => {
  const f = fixture(), c = coordinator(f.db), r = request(), admin = new DatabaseSync(f.db);
  registeredFixtureClaim(c, r); admin.prepare("UPDATE execution_claims SET claimed_at=?").run(Date.now() + 60000);
  expect(() => registeredFixtureClaim(c, r)).toThrow("EXECUTION_CLOCK_INVALID");
  admin.exec("BEGIN IMMEDIATE"); const start = Date.now();
  expect(() => registeredFixtureClaim(c, r)).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
  expect(Date.now() - start).toBeLessThan(4000); admin.exec("ROLLBACK"); admin.close(); c.close();
  writeFileSync(f.db, "private corrupt contents");
  expect(() => coordinator(f.db)).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
});
it("cooldown survives day rollover and uncertain claims never become replayable execution", () => {
  const f = fixture(), c = coordinator(f.db), r = request(), admin = new DatabaseSync(f.db);
  try {
    registeredFixtureClaim(c, r);
    admin.prepare("UPDATE execution_claims SET day=?, claimed_at=?").run("2000-01-01", Date.now() - 3600000);
    expect(() => registeredFixtureClaim(c, { ...r, approvalId: "b", decisionId: "decision-b", sourceScope: "source-b" })).toThrow("CAMPAIGN_EXECUTION_LOCKED");
    admin.prepare("UPDATE execution_claims SET claimed_at=?").run(Date.now() - 48 * 3600000);
    expect(registeredFixtureClaim(c, r).status).toBe("already_claimed");
    expect(() => registeredFixtureClaim(c, { ...r, approvalId: "b", decisionId: "decision-b", sourceScope: "source-b" })).toThrow("RESOURCE_EXECUTION_LOCKED");
  } finally { admin.close(); c.close(); }
});

it.each(["daily", "run"])("OS processes reserve absolute delta under %s cap", async kind => {
  const f = fixture(); const c = coordinator(f.db); c.close();
  const r = request();
  r.limits = { ...r.limits, maxAbsoluteBudgetDeltaPerDayMinor: kind === "daily" ? 15 : 100, maxAbsoluteBudgetDeltaPerRunMinor: 15 };
  const results = await Promise.all([child(f, r), child(f, { ...r, approvalId: "decrease", decisionId: "decision-decrease", sourceScope: "source-decrease", campaignId: "other", budgetResource: "customers/1/campaignBudgets/2", proposedBudgetMinor: 90, runId: kind === "daily" ? "other" : r.runId })]);
  expect(results.filter(x => x === "claimed")).toHaveLength(1);
  expect(results).toContain(kind === "daily" ? "DAILY_BUDGET_DELTA_LIMIT" : "RUN_BUDGET_DELTA_LIMIT");
});
it("binds all provenance and monetary identities on replay", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  try {
    registeredFixtureClaim(c, r);
    for (const patch of [{ decisionId: "other" }, { approvalSnapshotHash: "other" }, { sourceScope: "other" }, { sourceHash: "other" }, { policyIdentity: "other" }, { currency: "EUR" }, { beforeBudgetMinor: 99 }, { proposedBudgetMinor: 109 }, { limits: { ...r.limits, maxAbsoluteBudgetDeltaPerRunMinor: 50 } }]) {
      expect(() => c.reserveAndClaim({ ...r, ...patch })).toThrow("EXECUTION_IDENTITY_CONFLICT");
    }
  } finally { c.close(); }
});
it("requires explicit safe monetary units and limits", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  try {
    for (const patch of [{ currency: "usd" }, { currency: "XYZ" }, { budgetKind: "shared_budget" }, ...[0, -1, NaN, Infinity, 0.1, Number.MAX_SAFE_INTEGER + 1].flatMap(n => [{ beforeBudgetMinor: n }, { proposedBudgetMinor: n }]), ...[undefined, NaN, Infinity, -1, 0.1, Number.MAX_SAFE_INTEGER + 1].map(n => ({ limits: { ...r.limits, maxAbsoluteBudgetDeltaPerDayMinor: n } }))]) {
      expect(() => c.reserveAndClaim({ ...r, ...patch } as CoordinationRequest)).toThrow("INVALID_EXECUTION_COORDINATION");
    }
  } finally { c.close(); }
});
it("currency ledgers stay separate and exact integer totals do not overflow", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  const cap = Number.MAX_SAFE_INTEGER;
  r.beforeBudgetMinor = 1; r.proposedBudgetMinor = cap;
  r.limits = { ...r.limits, maxAbsoluteBudgetDeltaPerDayMinor: cap, maxAbsoluteBudgetDeltaPerRunMinor: cap };
  try {
    registeredFixtureClaim(c, r);
    expect(registeredFixtureClaim(c, { ...r, approvalId: "eur", decisionId: "decision-eur", sourceScope: "source-eur", campaignId: "eur", budgetResource: "customers/1/campaignBudgets/3", currency: "EUR" }).status).toBe("claimed");
    expect(() => registeredFixtureClaim(c, { ...r, approvalId: "overflow", decisionId: "decision-overflow", sourceScope: "source-overflow", campaignId: "other", budgetResource: "customers/1/campaignBudgets/2" })).toThrow("DAILY_BUDGET_DELTA_LIMIT");
  } finally { c.close(); }
});
it("budget insert rollback leaves neither claim nor quota", () => {
  const f = fixture(), c = coordinator(f.db), db = new DatabaseSync(f.db), r = request();
  try {
    db.exec("CREATE TRIGGER fail_budget BEFORE INSERT ON execution_budget_reservations BEGIN SELECT RAISE(ABORT, 'private'); END");
    expect(() => registeredFixtureClaim(c, r)).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
    expect(db.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(0);
    db.exec("DROP TRIGGER fail_budget");
    expect(registeredFixtureClaim(c, r).status).toBe("claimed");
  } finally { db.close(); c.close(); }
});
it("uncertain outcomes persist across restart without releasing claim or quota", () => {
  const f = fixture(), r = request(); r.limits.maxAbsoluteBudgetDeltaPerDayMinor = 10; r.limits.maxAbsoluteBudgetDeltaPerRunMinor = 10;
  let c = coordinator(f.db);
  registeredFixtureClaim(c, r);
  expect(c.reconciliationStatus(r.approvalId)).toBe("needs_reconciliation");
  expect(c.recordOutcome({ eventId: "timeout", approvalId: r.approvalId, kind: "timeout" })).toBe("recorded");
  c.close(); c = coordinator(f.db);
  try {
    expect(c.reconciliationStatus(r.approvalId)).toBe("needs_reconciliation");
    expect(c.recordOutcome({ eventId: "timeout", approvalId: r.approvalId, kind: "timeout" })).toBe("already_recorded");
    expect(registeredFixtureClaim(c, r).status).toBe("already_claimed");
    expect(() => registeredFixtureClaim(c, { ...r, approvalId: "new", decisionId: "decision-new", sourceScope: "source-new", campaignId: "other", budgetResource: "customers/1/campaignBudgets/2" })).toThrow("DAILY_BUDGET_DELTA_LIMIT");
    expect(() => c.recordOutcome({ eventId: "equality", approvalId: r.approvalId, kind: "provider_confirmed" })).toThrow("INVALID_EXECUTION_OUTCOME");
    c.recordOutcome({ eventId: "receipt", approvalId: r.approvalId, kind: "provider_confirmed", providerReceiptId: "trusted-receipt" });
    expect(c.reconciliationStatus(r.approvalId)).toBe("provider_confirmed");
    expect(() => registeredFixtureClaim(c, { ...r, approvalId: "new", decisionId: "decision-new", sourceScope: "source-new", campaignId: "other", budgetResource: "customers/1/campaignBudgets/2" })).toThrow("DAILY_BUDGET_DELTA_LIMIT");
    const db = new DatabaseSync(f.db);
    expect(() => db.exec("DELETE FROM execution_outcomes")).toThrow();
    expect(() => db.exec("UPDATE execution_outcomes SET kind='unknown'")).toThrow();
    expect(db.prepare("SELECT count(*) n FROM execution_outcomes").get()?.n).toBe(2);
    db.close();
  } finally { c.close(); }
});
it("concurrent OS outcome writers cannot overwrite or disagree on final receipt", async () => {
  const f = fixture(), c = coordinator(f.db), r = request(); registeredFixtureClaim(c, r); c.close();
  const outcomeChild = (receipt: string) => new Promise<string>((resolve, reject) => {
    const code = `import {ExecutionCoordinator} from ${JSON.stringify(f.module)}; const c=new ExecutionCoordinator(${JSON.stringify(f.db)}); try {console.log(c.recordOutcome({eventId:"event",approvalId:"a",kind:"provider_confirmed",providerReceiptId:${JSON.stringify(receipt)}}))} catch(e) {console.log(e.message)} finally {c.close()}`;
    const p = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "ignore"] });
    let output = ""; p.stdout.on("data", b => output += b); p.on("error", reject); p.on("exit", code => code === 0 ? resolve(output.trim()) : reject(new Error("child failed")));
  });
  expect((await Promise.all([outcomeChild("one"), outcomeChild("two")])).sort()).toEqual(["recorded", "EXECUTION_OUTCOME_CONFLICT"].sort());
});

it("requires registered authority; rejected identity and quota leave authorization approved", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  const db = new DatabaseSync(f.db);
  try {
    expect(() => c.reserveAndClaim(r)).toThrow("AUTHORIZATION_REQUIRED");
    authorize(c, r);
    expect(() => c.reserveAndClaim({ ...r, proposedBudgetMinor: 120 })).toThrow("EXECUTION_IDENTITY_CONFLICT");
    const denied = request({ approvalId: "zero", decisionId: "zero", sourceScope: "zero", limits: { ...r.limits, maxMutationsPerDay: 0, maxMutationsPerRun: 0 } });
    authorize(c, denied);
    expect(() => c.reserveAndClaim(denied)).toThrow("DAILY_MUTATION_LIMIT");
    expect(db.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(0);
    expect(db.prepare("SELECT count(*) n FROM execution_budget_reservations").get()?.n).toBe(0);
    expect(db.prepare("SELECT count(*) n FROM decision_authorizations WHERE status='approved'").get()?.n).toBe(2);
    expect(c.reserveAndClaim(r).status).toBe("claimed");
  } finally { db.close(); c.close(); }
});

it.each(["policy", "source", "source_expiry", "approval_expiry", "revocation"])("transactionally rejects %s invalidation without consuming authority", kind => {
  const f = fixture(), c = coordinator(f.db), r = request();
  const db = new DatabaseSync(f.db);
  try {
    c.setExecutionControl(r.company, null, true);
    c.registerCurrentPolicy(r.company, r.policyIdentity);
    c.registerSource(r, new Date(Date.now() + 1000).toISOString());
    c.registerAuthorization(r, "approver");
    if (kind === "policy") c.registerCurrentPolicy(r.company, "revision-2");
    if (kind === "source") c.invalidateSource(r.sourceScope);
    if (kind === "revocation") c.revokeAuthorization(r.approvalId);
    if (kind === "source_expiry") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
    if (kind === "approval_expiry") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 7200000);
    expect(() => c.reserveAndClaim(r)).toThrow(kind === "policy" ? "POLICY_REVISION_STALE" : kind === "source" || kind === "source_expiry" ? "SOURCE_NOT_CURRENT" : kind === "approval_expiry" ? "INVALID_EXECUTION_COORDINATION" : "AUTHORIZATION_NOT_APPROVED");
    expect(db.prepare("SELECT status FROM decision_authorizations").get()?.status).toBe(kind === "revocation" ? "revoked" : "approved");
    expect(db.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(0);
    expect(db.prepare("SELECT count(*) n FROM execution_budget_reservations").get()?.n).toBe(0);
  } finally { vi.restoreAllMocks(); db.close(); c.close(); }
});

it("immutable registration rejects approval/decision replay and cannot restore terminal state", () => {
  const f = fixture(), c = coordinator(f.db), r = request(), db = new DatabaseSync(f.db);
  try {
    authorize(c, r);
    expect(c.registerAuthorization(r, "trusted-approver")).toBe("already_registered");
    expect(() => c.registerAuthorization({ ...r, proposedBudgetMinor: 120 }, "trusted-approver")).toThrow("AUTHORITY_IDENTITY_CONFLICT");
    expect(() => c.registerAuthorization({ ...r, approvalId: "other" }, "trusted-approver")).toThrow("AUTHORITY_IDENTITY_CONFLICT");
    expect(() => c.registerAuthorization(r, "other-approver")).toThrow("AUTHORITY_IDENTITY_CONFLICT");
    expect(() => c.registerSource({ ...r, sourceHash: "different" }, r.expiresAt)).toThrow("AUTHORITY_IDENTITY_CONFLICT");
    c.revokeAuthorization(r.approvalId);
    expect(c.registerAuthorization(r, "trusted-approver")).toBe("already_registered");
    expect(() => c.reserveAndClaim(r)).toThrow("AUTHORIZATION_NOT_APPROVED");
    expect(() => db.exec("UPDATE decision_authorizations SET status='approved'")).toThrow();
    expect(() => db.exec("UPDATE decision_authorizations SET identity='changed'")).toThrow();
    expect(() => db.exec("DELETE FROM decision_authorizations")).toThrow();
    c.registerCurrentPolicy(r.company, "revision-2");
    expect(() => c.registerCurrentPolicy(r.company, r.policyIdentity)).toThrow("POLICY_REVISION_STALE");
  } finally { db.close(); c.close(); }
});

it("failed authorization and reservation inserts roll back registration and consumption", () => {
  const f = fixture(), c = coordinator(f.db), r = request(), db = new DatabaseSync(f.db);
  try {
    c.setExecutionControl(r.company, null, true);
    c.registerCurrentPolicy(r.company, r.policyIdentity); c.registerSource(r, r.expiresAt);
    db.exec("CREATE TRIGGER fail_auth BEFORE INSERT ON decision_authorizations BEGIN SELECT RAISE(ABORT,'private'); END");
    expect(() => c.registerAuthorization(r, "approver")).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
    expect(db.prepare("SELECT count(*) n FROM decision_authorizations").get()?.n).toBe(0);
    db.exec("DROP TRIGGER fail_auth"); c.registerAuthorization(r, "approver");
    db.exec("CREATE TRIGGER fail_reservation BEFORE INSERT ON execution_budget_reservations BEGIN SELECT RAISE(ABORT,'private'); END");
    expect(() => c.reserveAndClaim(r)).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
    expect(db.prepare("SELECT status FROM decision_authorizations").get()?.status).toBe("approved");
    expect(db.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(0);
    db.exec("DROP TRIGGER fail_reservation");
    expect(c.reserveAndClaim(r).status).toBe("claimed");
    expect(() => c.revokeAuthorization(r.approvalId)).toThrow("AUTHORIZATION_NOT_REVOCABLE");
  } finally { db.close(); c.close(); }
});

it("actual competing OS processes serialize revoke versus claim with exactly one winner", async () => {
  for (let i = 0; i < 8; i++) {
    const f = fixture(), c = coordinator(f.db), r = request(); authorize(c, r); c.close();
    const run = (operation: string) => new Promise<string>((resolve, reject) => {
      const code = `import {ExecutionCoordinator} from ${JSON.stringify(f.module)}; const c=new ExecutionCoordinator(${JSON.stringify(f.db)}); try {console.log(${operation})} catch(e) {console.log(e.message)} finally {c.close()}`;
      const p = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "ignore"] });
      let output = ""; p.stdout.on("data", b => output += b); p.on("error", reject); p.on("exit", code => code === 0 ? resolve(output.trim()) : reject(new Error("race child failed")));
    });
    const results = await Promise.all([run(`c.reserveAndClaim(${JSON.stringify(r)}).status`), run('c.revokeAuthorization("a")')]);
    expect([["claimed", "AUTHORIZATION_NOT_REVOCABLE"], ["AUTHORIZATION_NOT_APPROVED", "revoked"]]).toContainEqual(results);
    const db = new DatabaseSync(f.db);
    const consumed = results[0] === "claimed";
    expect(db.prepare("SELECT status FROM decision_authorizations").get()?.status).toBe(consumed ? "consumed" : "revoked");
    expect(db.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(consumed ? 1 : 0);
    expect(db.prepare("SELECT count(*) n FROM execution_budget_reservations").get()?.n).toBe(consumed ? 1 : 0);
    db.close();
  }
});

it("shared Google resource serializes distinct campaigns in real processes, survives UTC rollover, unknown and restart", async () => {
  const f = fixture(), r = request();
  const other = { ...r, approvalId: "shared-b", decisionId: "shared-b", sourceScope: "shared-b", campaignId: "second-campaign" };
  const results = await Promise.all([child(f, r), child(f, other)]);
  expect([...results].sort()).toEqual(["RESOURCE_EXECUTION_LOCKED", "claimed"].sort());
  const winner = results[0] === "claimed" ? r : other;
  let c = coordinator(f.db);
  c.admitSubmission(winner);
  c.recordOutcome({ eventId: "unknown", approvalId: winner.approvalId, kind: "unknown" });
  c.close();
  const admin = new DatabaseSync(f.db);
  // Real stored claim from previous UTC day and beyond cooldown, not a new clock convention.
  admin.prepare("UPDATE execution_claims SET day=?,claimed_at=?").run("2000-01-01", Date.now() - 72 * 3600000);
  admin.close();
  const later = request({ approvalId: "later", decisionId: "later", sourceScope: "later", campaignId: "third-campaign", limits: { ...r.limits, cooldownHours: 0 } });
  expect(await child(f, later)).toBe("RESOURCE_EXECUTION_LOCKED");
  c = coordinator(f.db);
  c.recordOutcome({ eventId: "terminal", approvalId: winner.approvalId, kind: "provider_confirmed", providerReceiptId: "fixture-only" }); c.close();
  expect(await child(f, later)).toBe("RESOURCE_EXECUTION_LOCKED");
});

it("unknown exact binding quarantines the account without guessing a campaign resource", async () => {
  const f = fixture(), r = request({ budgetResource: null });
  expect(await child(f, r)).toBe("claimed");
  expect(await child(f, request({ approvalId: "known", decisionId: "known", sourceScope: "known", campaignId: "different", budgetResource: "customers/1/campaignBudgets/99" }))).toBe("RESOURCE_EXECUTION_LOCKED");
});

it("checks explicit scale and currency at authorization and reservation, without conversion", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  try {
    authorize(c, r);
    for (const patch of [{ moneyScale: undefined }, { moneyScale: 0 }, { moneyScale: 1.5 }, { moneyScale: Number.MAX_SAFE_INTEGER + 1 }]) {
      expect(() => c.registerAuthorization({ ...r, ...patch } as CoordinationRequest, "approver")).toThrow("INVALID_EXECUTION_COORDINATION");
      expect(() => c.reserveAndClaim({ ...r, ...patch } as CoordinationRequest)).toThrow("INVALID_EXECUTION_COORDINATION");
    }
    expect(() => c.reserveAndClaim({ ...r, currency: "EUR" })).toThrow("EXECUTION_IDENTITY_CONFLICT");
    expect(() => c.reserveAndClaim({ ...r, moneyScale: 1000000 })).toThrow("EXECUTION_IDENTITY_CONFLICT");
    const different = request({ approvalId: "scale", decisionId: "scale", sourceScope: "scale", moneyScale: 1000000 });
    c.registerSource(different, different.expiresAt);
    expect(() => c.registerAuthorization(different, "approver")).toThrow("MONEY_SCALE_CONFLICT");
    expect(() => c.registerSource({ ...r, moneyScale: 1000000 }, r.expiresAt)).toThrow("AUTHORITY_IDENTITY_CONFLICT");
  } finally { c.close(); }
});

it.each(["revoked", "killed", "stale"])("consumed authority cannot submit when %s, including after restart", kind => {
  const f = fixture(), r = request(); let c = coordinator(f.db);
  registeredFixtureClaim(c, r);
  if (kind === "revoked") c.revokeExecution(r.approvalId);
  else {
    expect(c.setExecutionControl(r.company, 0, false)).toBe(1);
    if (kind === "stale") expect(c.setExecutionControl(r.company, 1, true)).toBe(2);
  }
  c.close(); c = coordinator(f.db);
  try {
    expect(() => c.admitSubmission(r)).toThrow(kind === "revoked" ? "EXECUTION_REVOKED" : kind === "killed" ? "EXECUTION_DISABLED" : "EXECUTION_EPOCH_STALE");
    const db = new DatabaseSync(f.db);
    expect(db.prepare("SELECT status FROM decision_authorizations").get()?.status).toBe("consumed");
    expect(db.prepare("SELECT count(*) n FROM execution_submissions").get()?.n).toBe(0);
    expect(db.prepare("SELECT count(*) n FROM execution_budget_reservations").get()?.n).toBe(1); db.close();
    expect(() => c.setExecutionControl(r.company, 99, true)).toThrow("EXECUTION_EPOCH_STALE");
  } finally { c.close(); }
});

it("submission is one-shot, durable and does not claim to cancel in-flight work", () => {
  const f = fixture(), r = request(); let c = coordinator(f.db);
  registeredFixtureClaim(c, r); c.admitSubmission(r); c.close(); c = coordinator(f.db);
  try {
    expect(() => c.admitSubmission(r)).toThrow("EXECUTION_ALREADY_SUBMITTED");
    c.revokeExecution(r.approvalId);
    const db = new DatabaseSync(f.db);
    expect(db.prepare("SELECT count(*) n FROM execution_submissions").get()?.n).toBe(1); db.close();
  } finally { c.close(); }
});

it("v1 requires explicit additive offline migration, unique backup and restore compare; history quarantines", async () => {
  const f = fixture(false), db = new DatabaseSync(f.db);
  db.exec(V1_SCHEMA);
  db.exec("INSERT INTO decision_authorizations VALUES ('historic','historic-decision','opaque','fixture-approver',1,'consumed',1); INSERT INTO authority_policies VALUES ('MBC','historic-revision'); INSERT INTO authority_policy_history VALUES ('MBC','historic-revision')");
  db.exec("INSERT INTO execution_claims VALUES ('historic','opaque','MBC','google','account','old-campaign','old-run','2000-01-01',1); INSERT INTO execution_budget_reservations VALUES ('historic','USD',99); INSERT INTO execution_outcomes VALUES ('old-event','historic','opaque','unknown',2)");
  db.close(); const before = readFileSync(f.db);
  expect(() => coordinator(f.db)).toThrow("EXECUTION_COORDINATOR_MIGRATION_REQUIRED");
  expect(readFileSync(f.db)).toEqual(before);
  const first = migrateCoordinatorV1Offline(f.db), second = migrateCoordinatorV1Offline(f.db);
  expect(first.backupPath).not.toBe(second.backupPath);
  expect(readFileSync(first.backupPath)).toEqual(before);
  expect(readFileSync(f.db)).toEqual(before);
  const migrated = new DatabaseSync(first.candidatePath);
  expect(migrated.prepare("SELECT status FROM decision_authorizations WHERE approval_id='historic'").get()?.status).toBe("consumed");
  expect(migrated.prepare("SELECT delta_minor FROM execution_budget_reservations").get()?.delta_minor).toBe(99);
  expect(migrated.prepare("SELECT kind FROM execution_outcomes").get()?.kind).toBe("unknown");
  expect(migrated.prepare("SELECT resource FROM resource_fences").get()?.resource).toBe(null);
  expect(migrated.prepare("SELECT count(*) n FROM authorization_bindings").get()?.n).toBe(0); migrated.close();
  expect(await child({ ...f, db: first.candidatePath }, request({ campaignId: "new-campaign" }))).toBe("RESOURCE_EXECUTION_LOCKED");
  expect(() => migrateCoordinatorV1Offline(first.candidatePath)).toThrow("COORDINATOR_SCHEMA_UNVERIFIED");
});

it.each(["missing_trigger", "extra_table"])("%s schema fails closed rather than repairing tables/triggers", kind => {
  const f = fixture(), c = coordinator(f.db); c.close();
  const db = new DatabaseSync(f.db); db.exec(kind === "missing_trigger" ? "DROP TRIGGER retain_fence" : "CREATE TABLE sqliteImpostor (value TEXT)"); db.close();
  expect(() => coordinator(f.db)).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");
  const reopened = new DatabaseSync(f.db);
  if (kind === "missing_trigger") expect(reopened.prepare("SELECT 1 FROM sqlite_master WHERE name='retain_fence'").get()).toBeUndefined();
  else expect(reopened.prepare("SELECT 1 FROM sqlite_master WHERE name='sqliteImpostor'").get()).toBeDefined();
  reopened.close();
});

it("an outcome without submission evidence still denies later submit rather than retrying uncertainty", () => {
  const f = fixture(), c = coordinator(f.db), r = request();
  try {
    registeredFixtureClaim(c, r);
    c.recordOutcome({ eventId: "uncertain", approvalId: r.approvalId, kind: "timeout" });
    expect(() => c.admitSubmission(r)).toThrow("EXECUTION_ALREADY_SUBMITTED");
  } finally { c.close(); }
});

// Reconciliation is opt-in; fixtures never touch a runtime ledger/provider.
async function reconciliationFixture() {
  const { migrateCoordinatorReconciliationOffline } = await import("../lib/automation/execution-coordinator-migration");
  const f = fixture();
  const bytes = readFileSync(f.db);
  const migration = migrateCoordinatorReconciliationOffline(f.db);
  expect(readFileSync(f.db)).toEqual(bytes);
  expect(readFileSync(migration.backupPath)).toEqual(bytes);
  return { ...f, db: migration.candidatePath, source: f.db, migration };
}
function evidence(dbPath: string, approvalId = "a") {
  const db = new DatabaseSync(dbPath);
  try {
    const row = db.prepare(`SELECT c.identity,a.decision_id,a.approver_id,b.epoch,f.* FROM execution_claims c
      JOIN decision_authorizations a USING(approval_id) JOIN authorization_bindings b USING(approval_id)
      JOIN resource_fences f USING(approval_id) WHERE c.approval_id=?`).get(approvalId)!;
    return { evidenceId: "proof-"+approvalId, approvalId, claimIdentity: String(row.identity), decisionId: String(row.decision_id), approverId: String(row.approver_id), company:String(row.company), provider:row.provider as "google", accountId:String(row.account_id), resource:row.resource as string | null, epoch:Number(row.epoch), evidenceType:"executorQuiescence" as const, evidenceReference:"synthetic-test-boundary" };
  } finally { db.close(); }
}
it("never-submitted cancellation retains immutable history/quota and permits only fresh authority after cooldown", async () => {
  const f = await reconciliationFixture(), c = coordinator(f.db), r=request({limits:{...request().limits,cooldownHours:0}});
  registeredFixtureClaim(c,r);
  const e=evidence(f.db);
  // Synthetic test verifier only. No production implementation is supplied.
  expect(c.reconcile(e,true,b => ({...b}))).toBe("recorded");
  expect(c.reconcile(e,true)).toBe("already_recorded");
  expect(()=>c.reconcile({...e,evidenceReference:"changed"},true,b=>({...b}))).toThrow("RECONCILIATION_CONFLICT");
  expect(()=>c.admitSubmission(r)).toThrow("EXECUTION_REVOKED");
  expect(()=>c.reserveAndClaim(r)).toThrow("EXECUTION_REVOKED");
  expect(()=>c.registerAuthorization({...r,approvalId:"new-same-decision"},"trusted-approver")).toThrow("AUTHORITY_IDENTITY_CONFLICT");
  const fresh={...r,approvalId:"b",decisionId:"b-decision",sourceScope:"b-source"};
  expect(registeredFixtureClaim(c,fresh).status).toBe("claimed");
  const db=new DatabaseSync(f.db);
  expect(db.prepare("SELECT count(*) n FROM execution_claims").get()?.n).toBe(2);
  expect(db.prepare("SELECT sum(delta_minor) n FROM execution_budget_reservations").get()?.n).toBe(20);
  expect(db.prepare("SELECT count(*) n FROM resource_fences").get()?.n).toBe(2);
  expect(()=>db.exec("DELETE FROM execution_reconciliations")).toThrow("immutable");
  expect(()=>db.exec("UPDATE execution_reconciliations SET evidence_reference='tampered'")).toThrow("immutable");
  db.close(); c.close();
  const restarted=coordinator(f.db); expect(()=>restarted.admitSubmission(r)).toThrow("EXECUTION_REVOKED"); restarted.close();
});
it.each(["submitted","unknown","timeout","provider_confirmed"] as const)("%s cannot release even with an attestation, equal-value observation or restart",async kind=>{
  const f=await reconciliationFixture(), c=coordinator(f.db),r=request(); registeredFixtureClaim(c,r); c.admitSubmission(r);
  if(kind!=="submitted") c.recordOutcome({eventId:"old",approvalId:r.approvalId,kind, ...(kind==="provider_confirmed"?{providerReceiptId:"unverified-existing-bookkeeping"}:{})});
  const e=evidence(f.db); c.close(); const next=coordinator(f.db);
  expect(()=>next.reconcile(e,true,b=>({...b}))).toThrow("RECONCILIATION_REJECTED");
  expect(next.reconcile({...e,evidenceType:"providerReceiptObservation",evidenceReference:"budget-equals-proposed"})).toBe("recorded");
  expect(()=>next.reconcile({...e,evidenceId:"receipt-release",evidenceType:"providerReceiptObservation"},true,b=>({...b}))).toThrow("RECONCILIATION_REJECTED");
  expect(()=>registeredFixtureClaim(next,{...r,approvalId:"b",decisionId:"b",sourceScope:"b",campaignId:"other"})).toThrow("RESOURCE_EXECUTION_LOCKED");next.close();
});
it("rejects wrong binding, owner/verified flags, stale epoch, and missing verifier",async()=>{
  const f=await reconciliationFixture(),c=coordinator(f.db),r=request();registeredFixtureClaim(c,r);const e=evidence(f.db);
  for(const change of [{resource:"customers/1/campaignBudgets/2"},{approvalId:"other"},{approverId:"other"},{decisionId:"other"},{accountId:"other"},{epoch:1}])
    expect(()=>c.reconcile({...e,...change},true,b=>({...b}))).toThrow("RECONCILIATION_REJECTED");
  expect(()=>c.reconcile(e,true)).toThrow("RECONCILIATION_REJECTED");
  expect(()=>c.reconcile(e,true,()=>({verified:true,owner:"executor"}) as never)).toThrow("RECONCILIATION_REJECTED");
  expect(()=>c.reconcile(e,true,b=>({...b,epoch:b.epoch+1}))).toThrow("RECONCILIATION_REJECTED");
  c.setExecutionControl(r.company,0,false);
  expect(()=>c.reconcile(e,true,b=>({...b}))).toThrow("RECONCILIATION_REJECTED");c.close();
});
it("released cancellation still charges daily attempts, delta and cooldown",async()=>{
  for(const mode of ["attempts","delta","cooldown"]){
    const f=await reconciliationFixture(),c=coordinator(f.db),r=request({limits:{...request().limits,cooldownHours:mode==="cooldown"?24:0,maxMutationsPerDay:mode==="attempts"?1:5,maxMutationsPerRun:1,maxAbsoluteBudgetDeltaPerDayMinor:mode==="delta"?10:100,maxAbsoluteBudgetDeltaPerRunMinor:10}});
    registeredFixtureClaim(c,r);c.reconcile(evidence(f.db),true,b=>({...b}));
    expect(()=>registeredFixtureClaim(c,{...r,approvalId:"fresh",decisionId:"fresh",sourceScope:"fresh",runId:"fresh"})).toThrow(mode==="attempts"?"DAILY_MUTATION_LIMIT":mode==="delta"?"DAILY_BUDGET_DELTA_LIMIT":"CAMPAIGN_EXECUTION_LOCKED");c.close();
  }
});
it("legacy null account quarantine cannot be released or bypassed by a narrow observation",async()=>{
  const f=fixture(false);const old=new DatabaseSync(f.db);old.exec(V1_SCHEMA);old.exec("INSERT INTO execution_claims VALUES ('legacy','opaque','MBC','google','account','other','old','2000-01-01',1)");old.close();
  const migrated=migrateCoordinatorV1Offline(f.db);
  const {migrateCoordinatorReconciliationOffline}=await import("../lib/automation/execution-coordinator-migration");
  const candidate=migrateCoordinatorReconciliationOffline(migrated.candidatePath); const c=coordinator(candidate.candidatePath);
  const fake={evidenceId:"legacy",approvalId:"legacy",claimIdentity:"opaque",decisionId:"x",approverId:"x",company:"MBC",provider:"google" as const,accountId:"account",resource:null,epoch:0,evidenceType:"executorQuiescence" as const,evidenceReference:"x"};
  expect(()=>c.reconcile(fake,true,b=>({...b}))).toThrow("RECONCILIATION_REJECTED");
  expect(()=>registeredFixtureClaim(c,request())).toThrow("RESOURCE_EXECUTION_LOCKED");c.close();
});
it("real OS processes serialize release versus admission: exactly one wins",async()=>{
  for(let i=0;i<4;i++){
    const f=await reconciliationFixture(),c=coordinator(f.db),r=request();registeredFixtureClaim(c,r);const e=evidence(f.db);c.close();
    const launch=(operation:string)=>{
      const p=spawn(process.execPath,["--input-type=module","-e",`import {ExecutionCoordinator} from ${JSON.stringify(f.module)}; const c=new ExecutionCoordinator(${JSON.stringify(f.db)}); console.log('ready');process.stdin.once('data',()=>{try{${operation};console.log('won')}catch(e){console.log(e.message)}finally{c.close();process.stdin.destroy()}});`],{stdio:["pipe","pipe","pipe"]});
      let output="";let ready!:()=>void;const waiting=new Promise<void>(resolve=>ready=resolve);
      p.stdout.on("data",b=>{output+=b;if(output.includes("ready"))ready()});
      const done=new Promise<string>((resolve,reject)=>{p.on("error",reject);p.on("exit",code=>code===0?resolve(output.replace("ready","").trim()):reject(Error("child failed")))});
      return {p,waiting,done};
    };
    const a=launch(`c.admitSubmission(${JSON.stringify(r)})`),b=launch(`c.reconcile(${JSON.stringify(e)},true,b=>({...b}))`);
    await Promise.all([a.waiting,b.waiting]);a.p.stdin.write("go");b.p.stdin.write("go");
    const results=await Promise.all([a.done,b.done]);expect(results.filter(x=>x==="won")).toHaveLength(1);
    expect(results).toContain(results[0]==="won"?"RECONCILIATION_REJECTED":"EXECUTION_REVOKED");
    const db=new DatabaseSync(f.db);const submitted=Number(db.prepare("SELECT count(*) n FROM execution_submissions").get()?.n);const released=Number(db.prepare("SELECT count(*) n FROM execution_reconciliations WHERE disposition='released_never_submitted'").get()?.n);expect(submitted+released).toBe(1);db.close();
  }
});
it("enrolled reconciliation candidate preserves every old row and exact schema guard",async()=>{
  const {prepareBudgetEnrollmentOffline,runtimeBudgetEnrollment}=await import("../lib/automation/budget-enrollment");
  const {migrateCoordinatorReconciliationOffline}=await import("../lib/automation/execution-coordinator-migration");
  const {mkdirSync,renameSync}=await import("node:fs");
  const dir=mkdtempSync(path.join(os.tmpdir(),"enrolled-reconcile-"));dirs.push(dir);mkdirSync(path.join(dir,"data"));mkdirSync(path.join(dir,"operations"));
  const enrolled=prepareBudgetEnrollmentOffline(dir,[{accountId:"123",company:"MBC"}],"test");const dbPath=path.join(dir,"data/automation-execution.sqlite");
  renameSync(enrolled.candidatePath,dbPath);renameSync(enrolled.markerCandidatePath,path.join(dir,"operations/google-budget-domain.marker"));
  const c=coordinator(dbPath),r=request({accountId:"123"});c.setExecutionControl("MBC",0,true);r.authorityEpoch=1;registeredFixtureClaim(c,r);c.close();
  const before=readFileSync(dbPath);const m=migrateCoordinatorReconciliationOffline(dbPath);expect(readFileSync(dbPath)).toEqual(before);expect(readFileSync(m.backupPath)).toEqual(before);
  const original=new DatabaseSync(dbPath),candidate=new DatabaseSync(m.candidatePath);
  for(const {name} of original.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'").all())expect(candidate.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()).toEqual(original.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all());
  candidate.close();original.close();renameSync(m.candidatePath,dbPath);vi.spyOn(process,"cwd").mockReturnValue(dir);expect(runtimeBudgetEnrollment("123")).toBe(true);expect(runtimeBudgetEnrollment("456")).toBe(false);
  const bad=new DatabaseSync(dbPath);bad.exec("CREATE TABLE arbitrary (id TEXT)");bad.close();expect(()=>runtimeBudgetEnrollment("123")).toThrow("GOOGLE_BUDGET_ENROLLMENT_MIGRATION_REQUIRED");expect(()=>coordinator(dbPath)).toThrow("EXECUTION_COORDINATOR_UNAVAILABLE");expect(()=>migrateCoordinatorReconciliationOffline(dbPath)).toThrow("COORDINATOR_SCHEMA_UNVERIFIED");
});
it("releasing one claim leaves other unresolved resource and account quarantine fences effective",async()=>{
  for(const resource of [null,"customers/1/campaignBudgets/1"]){
    const f=await reconciliationFixture(),c=coordinator(f.db),r=request({limits:{...request().limits,cooldownHours:0}});registeredFixtureClaim(c,r);
    const db=new DatabaseSync(f.db);
    db.prepare("INSERT INTO execution_claims VALUES ('competitor','legacy','MBC','google','account','other','old','2000-01-01',1)").run();
    db.prepare("INSERT INTO resource_fences VALUES ('competitor','MBC','google','account',?)").run(resource);db.close();
    c.reconcile(evidence(f.db),true,b=>({...b}));
    expect(()=>registeredFixtureClaim(c,{...r,approvalId:"fresh",decisionId:"fresh",sourceScope:"fresh"})).toThrow("RESOURCE_EXECUTION_LOCKED");
    // The quarantine does not spill into a separate account.
    expect(registeredFixtureClaim(c,{...r,approvalId:"separate",decisionId:"separate",sourceScope:"separate",accountId:"separate",campaignId:"separate",budgetResource:"customers/2/campaignBudgets/1"}).status).toBe("claimed");c.close();
  }
});
it("a nested admission inside verifier cannot produce a released admitted claim",async()=>{
  const f=await reconciliationFixture(),c=coordinator(f.db),r=request();registeredFixtureClaim(c,r);
  expect(()=>c.reconcile(evidence(f.db),true,b=>{c.admitSubmission(r);return {...b}})).toThrow("RECONCILIATION_REJECTED");
  const db=new DatabaseSync(f.db);expect(db.prepare("SELECT count(*) n FROM execution_submissions").get()?.n).toBe(0);expect(db.prepare("SELECT count(*) n FROM execution_reconciliations").get()?.n).toBe(0);db.close();c.close();
});
