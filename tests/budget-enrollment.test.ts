import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { ExecutionCoordinator, initializeCoordinatorOffline, V1_SCHEMA } from "../lib/automation/execution-coordinator";
import { enrollmentPaths, prepareBudgetEnrollmentOffline, runtimeBudgetEnrollment } from "../lib/automation/budget-enrollment";
const state = vi.hoisted(() => ({ gateway: false, update: vi.fn(), mutate: vi.fn(), create: vi.fn(), query: vi.fn() }));
vi.mock("google-ads-api", () => ({ GoogleAdsApi: class {
  Customer() { return { campaignBudgets: { update: state.update, create: state.create }, mutateResources: state.mutate, query: state.query }; }
} }));
vi.mock("@/lib/google/gateway-customer", () => ({ GatewayCustomer: class {
  campaignBudgets = { update: state.update, create: state.create }; mutateResources = state.mutate; query = state.query;
} }));
vi.mock("@/lib/settings/google-credentials", () => ({ effectiveGoogleEnv: () => ({ GOOGLE_ADS_CUSTOMER_ID_TEST: "123-456", GOOGLE_ADS_CLIENT_ID: "synthetic", GOOGLE_ADS_CLIENT_SECRET: "synthetic" }) }));
vi.mock("@/lib/companies/registry", () => ({ companyIds: () => ["TEST"], companyDef: () => ({ envSuffix: "TEST" }) }));
vi.mock("@/lib/companies", () => ({ envFor: () => "123-456" }));
vi.mock("@/lib/connect/gateway", () => ({ gatewayEnabled: () => state.gateway, getGatewayToken: vi.fn(() => { throw Error("NO_NETWORK"); }) }));
vi.mock("@/lib/connect/store", () => ({ gatewayCustomerIdFor: () => "123-456", loginCustomerIdFor: () => "999", readConnect: () => ({ google: { connectionId: "synthetic" } }) }));
import { getGoogleAdsCustomer } from "../lib/google-ads-client";
import { googleAdsClient } from "../lib/google-client";
import type { Customer } from "google-ads-api";
const repo = process.cwd();
let root: string;
const rows = [{ resource_name: "customers/123456/campaignBudgets/7", amount_micros: 100 }];
function provision() {
  const result = prepareBudgetEnrollmentOffline(root, [{ company: "TEST", accountId: "123456" }], "offline-operator");
  const p = enrollmentPaths(root);
  renameSync(result.candidatePath, p.database); renameSync(result.markerCandidatePath, p.marker);
  return result;
}
function edit(sql: string) { const db = new DatabaseSync(enrollmentPaths(root).database); try { db.exec(sql); } finally { db.close(); } }
function child(code: string, args: string[] = []) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const c = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `import {registerHooks} from 'node:module'; registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND' && s.startsWith('.') && !/\\.[a-z]+$/i.test(s))return n(s+'.ts',c);throw e;}}});\n` + code, ...args], { cwd: root, env: { PATH: process.env.PATH, NODE_ENV: "test" }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    c.stdout.on("data", b => stdout += b); c.stderr.on("data", b => stderr += b);
    c.on("error", reject);
    c.on("close", status => resolve({ status, stdout, stderr }));
  });
}
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "budget-enrollment-"));
  mkdirSync(path.join(root, "data")); mkdirSync(path.join(root, "operations"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.clearAllMocks(); state.gateway = false;
  vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "synthetic"); vi.stubEnv("GOOGLE_ADS_CLIENT_SECRET", "synthetic"); vi.stubEnv("GOOGLE_ADS_REFRESH_TOKEN", "synthetic");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });
describe.each(["direct", "gateway", "alternative", "alternative gateway"])("real default factory: %s", mode => {
  it("rechecks cached clients; guards durable enrollment and preserves other operations without touching files", async () => {
    state.gateway = mode.includes("gateway");
    const c = mode.startsWith("alternative") ? (googleAdsClient as unknown as { getCustomer(id: string): Customer }).getCustomer("123-456") : getGoogleAdsCustomer("TEST", "123456");
    // Default compatibility policy, NOT evidence that this is never-provisioned.
    await c.campaignBudgets.update(rows);
    expect(readdirSync(path.join(root, "data"))).toEqual([]);
    provision();
    const p = enrollmentPaths(root), before = readFileSync(p.database);
    await expect(c.campaignBudgets.update(rows)).rejects.toThrow("COMMON_WRITER_DENIED");
    await expect(c.mutateResources([{ campaignBudgetOperation: { update: rows[0] } }] as never)).rejects.toThrow("COMMON_WRITER_DENIED");
    expect(runtimeBudgetEnrollment("654321")).toBe(false);
    await c.query("synthetic"); await c.campaignBudgets.create(rows);
    await c.campaignBudgets.update([{ resource_name: rows[0].resource_name, status: 2 }] as never);
    expect(readFileSync(p.database)).toEqual(before);
    expect(readdirSync(path.dirname(p.database))).toEqual(["automation-execution.sqlite"]);
    renameSync(p.database, p.database + ".lost");
    await expect(c.campaignBudgets.update(rows)).rejects.toThrow("ENROLLMENT_UNAVAILABLE");
    expect(state.update).toHaveBeenCalledTimes(2);
  });
});
it("marker-only, ledger-only, corrupt marker, replacement, symlinks, and both-loss latch fail closed", () => {
  provision(); const p = enrollmentPaths(root), marker = readFileSync(p.marker);
  renameSync(p.marker, p.marker + ".lost"); expect(() => runtimeBudgetEnrollment("654321")).toThrow("UNAVAILABLE");
  renameSync(p.marker + ".lost", p.marker); writeFileSync(p.marker, "corrupt"); expect(() => runtimeBudgetEnrollment("654321")).toThrow("UNAVAILABLE");
  writeFileSync(p.marker, marker); renameSync(p.database, p.database + ".lost"); expect(() => runtimeBudgetEnrollment("654321")).toThrow("UNAVAILABLE");
  symlinkSync(p.database + ".lost", p.database); expect(() => runtimeBudgetEnrollment("654321")).toThrow("UNAVAILABLE");
  rmSync(p.database); rmSync(p.marker); expect(() => runtimeBudgetEnrollment("654321")).toThrow("UNAVAILABLE");
  renameSync(p.database + ".lost", p.database); writeFileSync(p.marker, "00000000-0000-4000-8000-000000000000\n"); expect(() => runtimeBudgetEnrollment("654321")).toThrow("UNAVAILABLE");
});
it("missing/corrupt SQLite and old schemas never migrate or initialize on reads", () => {
  const p = enrollmentPaths(root);
  writeFileSync(p.database, "not sqlite"); const before = readFileSync(p.database);
  expect(() => runtimeBudgetEnrollment("123456")).toThrow("UNAVAILABLE"); expect(readFileSync(p.database)).toEqual(before);
  rmSync(p.database); const old = new DatabaseSync(p.database); old.exec(V1_SCHEMA); old.close();
  writeFileSync(p.marker, "00000000-0000-4000-8000-000000000000\n");
  const oldBytes = readFileSync(p.database);
  expect(() => runtimeBudgetEnrollment("123456")).toThrow("MIGRATION_REQUIRED"); expect(readFileSync(p.database)).toEqual(oldBytes);
});
it("detects schema tampering, enforces normalized account/company and append-only enrollment", () => {
  provision(); const p = enrollmentPaths(root);
  expect(() => prepareBudgetEnrollmentOffline(root, [{ company: "OTHER", accountId: "123456" }], "operator")).toThrow();
  expect(() => prepareBudgetEnrollmentOffline(root, [{ company: "TEST", accountId: "123-456" }], "operator")).toThrow();
  expect(() => edit("UPDATE google_budget_enrollments SET company='OTHER'")).toThrow("immutable");
  expect(() => edit("DELETE FROM google_budget_enrollments")).toThrow("immutable");
  edit("DROP TRIGGER retain_enrollment"); const bytes = readFileSync(p.database);
  expect(() => runtimeBudgetEnrollment("654321")).toThrow("MIGRATION_REQUIRED"); expect(readFileSync(p.database)).toEqual(bytes);
});
it("migrates candidate only, restores exact backup, preserves controls/history/fences and opens coordinator", () => {
  const p = enrollmentPaths(root); initializeCoordinatorOffline(p.database);
  edit("INSERT INTO execution_controls VALUES ('TEST',7,0); INSERT INTO execution_claims VALUES ('a','identity','TEST','google','123456','c','r','2026-12-04',1); INSERT INTO resource_fences VALUES ('a','TEST','google','123456',NULL)");
  const original = readFileSync(p.database);
  const result = prepareBudgetEnrollmentOffline(root, [{ company: "TEST", accountId: "123456" }], "operator");
  expect(readFileSync(p.database)).toEqual(original); expect(readFileSync(result.backupPath!)).toEqual(original);
  const backup = new DatabaseSync(result.backupPath!, { readOnly: true });
  const candidate = new DatabaseSync(result.candidatePath, { readOnly: true });
  for (const table of ["execution_controls", "execution_claims", "resource_fences", "execution_submissions", "execution_budget_reservations", "human_events"]) expect(candidate.prepare(`SELECT * FROM ${table}`).all()).toEqual(backup.prepare(`SELECT * FROM ${table}`).all());
  candidate.close(); backup.close();
  const c = new ExecutionCoordinator(result.candidatePath); expect(c.control("TEST")).toEqual({ epoch: 7, enabled: 0 }); c.close();
  renameSync(result.candidatePath, p.database); renameSync(result.markerCandidatePath, p.marker);
  expect(runtimeBudgetEnrollment("123456")).toBe(true);
  const repeat = prepareBudgetEnrollmentOffline(root, [{ company: "TEST", accountId: "654321" }], "operator");
  expect(readFileSync(repeat.markerCandidatePath)).toEqual(readFileSync(p.marker));
  const restore = path.join(root, "restored.sqlite"); writeFileSync(restore, readFileSync(result.backupPath!));
  expect(readFileSync(restore)).toEqual(original);
});
it("two OS processes independently deny enrolled SDK updates; restart detects marker loss", async () => {
  provision();
  const code = `const { guardGoogleBudgetCustomer } = await import(${JSON.stringify(path.join(repo, "lib/google/budget-writer-boundary.ts"))}); const c=guardGoogleBudgetCustomer({campaignBudgets:{update(){throw Error('SDK_SEND')}}},'123-456'); try {await c.campaignBudgets.update([{amount_micros:1}]); process.exitCode=2;} catch(e){console.log(e.message);}`;
  const results = await Promise.all([child(code), child(code)]);
  for (const r of results) { expect(r.status, r.stderr).toBe(0); expect(r.stdout).toContain("COMMON_WRITER_DENIED"); }
  rmSync(enrollmentPaths(root).marker);
  const restarted = await child(code); expect(restarted.status, restarted.stderr).toBe(0); expect(restarted.stdout).toContain("ENROLLMENT_UNAVAILABLE");
});
it("operator CLI creates candidates only with exact pairs", async () => {
  const r = await child(`process.argv=['node','script',${JSON.stringify(root)},'operator','TEST:123456']; await import(${JSON.stringify(path.join(repo, 'scripts/prepare-budget-enrollment.mjs'))});`);
  expect(r.status, r.stderr).toBe(0); expect(r.stdout).toContain("needs_main_action");
  expect(readdirSync(path.join(root, "data"))).toHaveLength(1);
  expect(() => readFileSync(enrollmentPaths(root).database)).toThrow();
});

it("rejects WAL before SQLite opens so read-only checks create no SHM/WAL files", () => {
  provision(); const p = enrollmentPaths(root);
  edit("PRAGMA journal_mode=WAL");
  const before = readdirSync(path.dirname(p.database));
  expect(() => runtimeBudgetEnrollment("123456")).toThrow("UNAVAILABLE");
  expect(readdirSync(path.dirname(p.database))).toEqual(before);
});
it("orphan company control fails closed and control epoch alone never enrolls another account", () => {
  provision();
  edit("INSERT INTO execution_controls VALUES ('OTHER',42,1)");
  expect(runtimeBudgetEnrollment("654321")).toBe(false);
  edit("PRAGMA foreign_keys=OFF; DELETE FROM execution_controls WHERE company='TEST'");
  expect(() => runtimeBudgetEnrollment("123456")).toThrow("UNAVAILABLE");
});
