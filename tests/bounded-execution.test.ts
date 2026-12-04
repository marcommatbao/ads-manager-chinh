import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Socket } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initializeCoordinatorOffline, ExecutionCoordinator, type CoordinationRequest } from "../lib/automation/execution-coordinator";
import { convertBudgetUnits, executeBoundedBudget, type CollectedBudget, type SingleAttemptBudgetAdapter } from "../lib/automation/bounded-execution";
const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.spyOn(Socket.prototype, "connect").mockImplementation(() => { throw new Error("NETWORK_FORBIDDEN"); });
  vi.stubGlobal("fetch", () => { throw new Error("NETWORK_FORBIDDEN"); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); for (const fn of cleanup.splice(0).reverse()) fn(); });
function fixture(register = true) {
  const dir = mkdtempSync(path.join(tmpdir(), "bounded-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "fixture.sqlite");
  initializeCoordinatorOffline(file);
  const c = new ExecutionCoordinator(file); const db = new DatabaseSync(file);
  cleanup.push(() => { db.close(); c.close(); });
  const r: CoordinationRequest = { approvalId: "fixture", decisionId: "d", approvalSnapshotHash: "hash", company: "MBC", provider: "google", accountId: "1", campaignId: "2", budgetResource: "customers/1/campaignBudgets/3", budgetKind: "campaign_daily_budget", currency: "USD", moneyScale: 100, authorityEpoch: 0, beforeBudgetMinor: 100, proposedBudgetMinor: 110, runId: "run", sourceScope: "scope", sourceHash: "source", sourceReadAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 60000).toISOString(), policyIdentity: "policy", limits: { maxMutationsPerDay: 2, maxMutationsPerRun: 2, cooldownHours: 0, maxAbsoluteBudgetDeltaPerDayMinor: 100, maxAbsoluteBudgetDeltaPerRunMinor: 100 } };
  if (register) { c.setExecutionControl(r.company, null, true); c.registerCurrentPolicy(r.company, r.policyIdentity); c.registerSource(r, r.expiresAt); c.registerAuthorization(r, "fixture-human"); }
  const state: CollectedBudget = { company: r.company, provider: r.provider, accountId: r.accountId, campaignId: r.campaignId, budgetResource: r.budgetResource, currency: r.currency, moneyScale: r.moneyScale, budgetMinor: 100, explicitlyShared: false, linkedCampaignIds: [r.campaignId] };
  const read = vi.fn(async () => ({ ...state }));
  const submit = vi.fn(async () => { state.budgetMinor = 110; });
  const adapter: SingleAttemptBudgetAdapter = { transportContract: "single-attempt-no-retry-v1", read, submit };
  const count = (table: string) => db.prepare(`SELECT count(*) n FROM ${table}`).get()!.n;
  return { c, db, r, state, read, submit, adapter, count };
}
it("uses native SQLite ledgers and never attributes desired equality as confirmation", async () => {
  const f = fixture();
  expect(await executeBoundedBudget(f.c, f.r, f.adapter, 100)).toEqual({ status: "needs_reconciliation", submission: "returned", readback: "desired", audit: "recorded" });
  expect(f.submit).toHaveBeenCalledTimes(1); expect(f.read).toHaveBeenCalledTimes(2);
  for (const table of ["execution_claims", "resource_fences", "execution_budget_reservations", "execution_submissions", "execution_outcomes"]) expect(f.count(table)).toBe(1);
  expect(f.db.prepare("SELECT delta_minor FROM execution_budget_reservations").get()!.delta_minor).toBe(10);
  expect(f.c.reconciliationStatus(f.r.approvalId)).toBe("needs_reconciliation");
});
it("fake approval fields cannot grant authority", async () => {
  const f = fixture(false);
  await expect(executeBoundedBudget(f.c, { ...f.r, ...{ approved: true } }, f.adapter, 100)).rejects.toThrow("AUTHORIZATION_REQUIRED");
  expect(f.submit).not.toHaveBeenCalled(); expect(f.count("execution_claims")).toBe(0);
});
it.each(["resource", "money", "scale", "owner", "shared"])("rejects %s mismatch before reservation", async kind => {
  const f = fixture();
  if (kind === "resource") f.state.budgetResource = "customers/1/campaignBudgets/99";
  if (kind === "money") f.state.budgetMinor++;
  if (kind === "scale") f.state.moneyScale = 1000;
  if (kind === "owner") f.state.accountId = "9";
  if (kind === "shared") f.state.explicitlyShared = true;
  await expect(executeBoundedBudget(f.c, f.r, f.adapter, 100)).rejects.toThrow();
  expect(f.submit).not.toHaveBeenCalled(); expect(f.count("resource_fences")).toBe(0);
});
it.each(["revoked", "epoch", "policy"])("rechecks actual %s authority after read", async kind => {
  const f = fixture(); f.read.mockImplementationOnce(async () => {
    if (kind === "revoked") f.c.revokeExecution(f.r.approvalId);
    if (kind === "epoch") f.c.setExecutionControl(f.r.company, 0, false);
    if (kind === "policy") f.c.registerCurrentPolicy(f.r.company, "new");
    return { ...f.state };
  });
  await expect(executeBoundedBudget(f.c, f.r, f.adapter, 100)).rejects.toThrow(); expect(f.submit).not.toHaveBeenCalled();
});
it("revocation after claim blocks admission and retains quota/fence", async () => {
  const f = fixture(); const reserve = f.c.reserveAndClaim.bind(f.c);
  vi.spyOn(f.c, "reserveAndClaim").mockImplementation(r => { const result = reserve(r); f.c.revokeExecution(r.approvalId); return result; });
  await expect(executeBoundedBudget(f.c, f.r, f.adapter, 100)).rejects.toThrow("EXECUTION_REVOKED");
  expect(f.submit).not.toHaveBeenCalled(); expect(f.count("resource_fences")).toBe(1); expect(f.count("execution_budget_reservations")).toBe(1);
});
it("competing connections and duplicate already_claimed never dispatch twice", async () => {
  const f = fixture(); const second = new ExecutionCoordinator((f.db.prepare("PRAGMA database_list").get()!.file as string)); cleanup.push(() => second.close());
  // Keep the pre-read stable until both executors have read.
  f.submit.mockImplementation(async () => {});
  const results = await Promise.all([executeBoundedBudget(f.c, f.r, f.adapter, 100), executeBoundedBudget(second, f.r, f.adapter, 100)]);
  expect(results.map(r => r.status).sort()).toEqual(["already_claimed", "needs_reconciliation"]);
  expect((await executeBoundedBudget(second, f.r, f.adapter, 100)).status).toBe("already_claimed");
  expect(f.submit).toHaveBeenCalledTimes(1); expect(f.count("execution_submissions")).toBe(1);
});
it("timeout and late completion never append again, release or replay", async () => {
  const f = fixture(); let finish!: () => void;
  f.submit.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  const result = await executeBoundedBudget(f.c, f.r, f.adapter, 10);
  expect(result.submission).toBe("timeout"); finish(); await Promise.resolve();
  expect(f.count("execution_outcomes")).toBe(1); expect(f.count("resource_fences")).toBe(1);
  expect((await executeBoundedBudget(f.c, f.r, f.adapter, 100)).status).toBe("already_claimed"); expect(f.submit).toHaveBeenCalledTimes(1);
});
it("unknown response with desired readback stays unknown", async () => {
  const f = fixture(); f.submit.mockImplementation(async () => { f.state.budgetMinor = 110; throw new Error("response lost"); });
  expect(await executeBoundedBudget(f.c, f.r, f.adapter, 100)).toMatchObject({ submission: "unknown", readback: "desired", audit: "recorded" });
  expect(f.c.reconciliationStatus(f.r.approvalId)).toBe("needs_reconciliation");
});
it("read timeout never reserves; readback timeout cannot retry submit", async () => {
  const f = fixture(); f.read.mockImplementationOnce(() => new Promise(() => {}));
  await expect(executeBoundedBudget(f.c, f.r, f.adapter, 5)).rejects.toThrow(); expect(f.count("execution_claims")).toBe(0);
  f.read.mockImplementationOnce(async () => ({ ...f.state })).mockImplementationOnce(() => new Promise(() => {}));
  expect(await executeBoundedBudget(f.c, f.r, f.adapter, 5)).toMatchObject({ readback: "unavailable" }); expect(f.submit).toHaveBeenCalledTimes(1);
});
it("durable audit failure is uncertain and admission remains nonreplayable", async () => {
  const f = fixture(); f.submit.mockImplementation(async () => {});
  f.db.exec("CREATE TRIGGER fixture_audit_failure BEFORE INSERT ON execution_outcomes BEGIN SELECT RAISE(ABORT,'fixture'); END");
  expect(await executeBoundedBudget(f.c, f.r, f.adapter, 100)).toMatchObject({ audit: "uncertain" });
  expect(f.count("execution_outcomes")).toBe(0); expect(f.count("execution_submissions")).toBe(1);
  expect((await executeBoundedBudget(f.c, f.r, f.adapter, 100)).status).toBe("already_claimed"); expect(f.submit).toHaveBeenCalledTimes(1);
});
it("converts units exactly without rounding or overflow", () => {
  expect(convertBudgetUnits(123, 100, 1000000)).toBe(1230000);
  expect(() => convertBudgetUnits(1, 100, 1)).toThrow("INEXACT");
  expect(() => convertBudgetUnits(Number.MAX_SAFE_INTEGER, 1, 100)).toThrow("INVALID");
});
it("admitted revoke cannot cancel in-flight submit; unknown fence blocks another campaign", async () => {
  const f = fixture();
  f.submit.mockImplementation(async () => { f.c.revokeExecution(f.r.approvalId); });
  expect(await executeBoundedBudget(f.c, f.r, f.adapter, 100)).toMatchObject({ submission: "returned", audit: "recorded" });
  const next = { ...f.r, approvalId: "next", decisionId: "next-d", campaignId: "other", sourceScope: "next-s" };
  f.c.registerSource(next, next.expiresAt); f.c.registerAuthorization(next, "fixture-human");
  expect(() => f.c.reserveAndClaim(next)).toThrow("RESOURCE_EXECUTION_LOCKED");
  expect(f.count("resource_fences")).toBe(1); expect(f.submit).toHaveBeenCalledTimes(1);
});
