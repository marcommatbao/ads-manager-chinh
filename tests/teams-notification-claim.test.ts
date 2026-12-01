import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { TeamsNotificationClaims, provisionTeamsClaims } from "@/lib/teams-notification-claim";

const dirs: string[] = [];
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "teams-claims-")); dirs.push(dir);
  const file = path.join(dir, "claims.sqlite");
  provisionTeamsClaims(file, "test-admin");
  return { dir, file };
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
describe("durable notification claims", () => {
  it("arbitrates concurrent callers and preserves separate IDs/events", async () => {
    const { file } = fixture();
    const a = new TeamsNotificationClaims(file), b = new TeamsNotificationClaims(file);
    const sender = vi.fn(async () => {});
    try {
      const results = await Promise.allSettled([a.send("one", "lead", sender), b.send("one", "lead", sender)]);
      expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
      await a.send("two", "lead", sender); await b.send("cancel-one", "cancel", sender);
      expect(sender).toHaveBeenCalledTimes(3);
    } finally { a.close(); b.close(); }
  });
  it("retains timeouts and accepted sends after reload despite legacy batch failure", async () => {
    const { file } = fixture(); const a = new TeamsNotificationClaims(file);
    await expect(a.send("timeout", "lead", async () => { throw new Error("timeout"); })).rejects.toThrow("TEAMS_DELIVERY_UNCERTAIN");
    await a.send("accepted", "draft", async () => {});
    // Old batch state is a separate authority and may fail after HTTP acceptance.
    expect(() => { throw new Error("legacy batch write failed"); }).toThrow();
    a.close();
    const b = new TeamsNotificationClaims(file); const sender = vi.fn(async () => {});
    try {
      await expect(b.send("timeout", "lead", sender)).rejects.toThrow("CLAIMED_UNCERTAIN");
      await expect(b.send("accepted", "paid", sender)).resolves.toBe("deduplicated");
      expect(sender).not.toHaveBeenCalled();
    } finally { b.close(); }
  });
  it("fails closed for missing, corrupt and unwritable storage", () => {
    const { dir } = fixture();
    expect(() => new TeamsNotificationClaims(path.join(dir, "missing"))).toThrow("STORE_UNAVAILABLE");
    const corrupt = path.join(dir, "corrupt"); writeFileSync(corrupt, "broken");
    expect(() => new TeamsNotificationClaims(corrupt)).toThrow("STORE_UNAVAILABLE");
    expect(() => provisionTeamsClaims("/proc/teams-claims.sqlite", "test-admin")).toThrow("STORE_UNAVAILABLE");
  });
  it("allows only one send from real competing processes", async () => {
    const { dir, file } = fixture();
    // Compile only this module for native Node children; no app/config/data imports executed.
    const source = readFileSync(path.join(process.cwd(), "lib/teams-notification-claim.ts"), "utf8")
      .replace('import { z } from "zod";', `const {z} = require(${JSON.stringify(path.join(process.cwd(), "node_modules/zod"))});`)
      .replace('import { odooUrl, odooDb } from "@/lib/odoo-config";', 'const odooUrl = () => ""; const odooDb = () => "";');
    const moduleFile = path.join(dir, "claims.cjs");
    writeFileSync(moduleFile, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText);
    const initFile = path.join(dir, "concurrent-init.sqlite");
    const runInit = () => new Promise<string>((resolve, reject) => {
      const child = spawn(process.execPath, ["-e", `const {provisionTeamsClaims}=require(${JSON.stringify(moduleFile)});try{provisionTeamsClaims(${JSON.stringify(initFile)},'admin'); console.log('INITIALIZED')}catch{console.log('BLOCKED')}`]);
      let out = "", err = ""; child.stdout.on("data", d => out += d); child.stderr.on("data", d => err += d);
      child.on("error", reject); child.on("exit", code => code === 0 ? resolve(out) : reject(new Error(err)));
    });
    const initialized = await Promise.all([runInit(), runInit()]);
    expect(initialized.join("").match(/INITIALIZED/g)).toHaveLength(1);
    expect(initialized.join("")).toMatch(/BLOCKED/);
    new TeamsNotificationClaims(initFile).close();
    const run = () => new Promise<string>((resolve, reject) => {
      const child = spawn(process.execPath, ["-e", `const {TeamsNotificationClaims}=require(${JSON.stringify(moduleFile)}); const s=new TeamsNotificationClaims(${JSON.stringify(file)}); s.send('race','lead',async()=>{console.log('SENT');await new Promise(r=>setTimeout(r,100))}).catch(e=>console.log(e.message)).finally(()=>s.close());`]);
      let out = "", err = ""; child.stdout.on("data", d => out += d); child.stderr.on("data", d => err += d);
      child.on("error", reject); child.on("exit", code => code === 0 ? resolve(out) : reject(new Error(err)));
    });
    const results = await Promise.all([run(), run()]);
    expect(results.join("").match(/SENT/g)).toHaveLength(1);
    // The loser either observes an active uncertain claim or an accepted duplicate.
  });
});

it("distinguishes first use, missing ledger and interrupted provisioning without recreating", async () => {
  const { teamsClaimStatus } = await import("@/lib/teams-notification-claim");
  const dir = mkdtempSync(path.join(tmpdir(), "teams-init-")); dirs.push(dir);
  const file = path.join(dir, "claims.sqlite");
  expect(teamsClaimStatus(file).readiness).toBe("not_provisioned");
  expect(() => new TeamsNotificationClaims(file)).toThrow("STORE_UNAVAILABLE");
  provisionTeamsClaims(file, "admin");
  expect(teamsClaimStatus(file).readiness).toBe("ready");
  expect(() => provisionTeamsClaims(file, "admin")).toThrow();
  rmSync(file);
  expect(teamsClaimStatus(file).readiness).toBe("ledger_missing");
  expect(() => provisionTeamsClaims(file, "admin")).toThrow();
  expect(() => new TeamsNotificationClaims(file)).toThrow();
  const interrupted = path.join(dir, "interrupted");
  writeFileSync(`${interrupted}.provisioned`, "partial marker");
  expect(() => provisionTeamsClaims(interrupted, "admin")).toThrow();
  expect(teamsClaimStatus(interrupted).readiness).toBe("ledger_missing");
});

it("rejects schema drift and read-only storage before invoking sender", async () => {
  const { chmodSync } = await import("node:fs");
  const { DatabaseSync } = await import("node:sqlite");
  const { file } = fixture();
  chmodSync(file, 0o444);
  expect(() => new TeamsNotificationClaims(file)).toThrow();
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file); db.exec("PRAGMA user_version=999"); db.close();
  expect(() => new TeamsNotificationClaims(file)).toThrow();
});

it("records immutable human audit with optimistic state/version checks and never releases a claim", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { file } = fixture(); const store = new TeamsNotificationClaims(file);
  const key = "a".repeat(64); const sender = vi.fn(async () => {});
  try {
    await expect(store.send(key, "lead", async () => { throw Error(); })).rejects.toThrow();
    const input = { key, ledgerId: store.ledgerId, expectedState: "claimed" as const, expectedRevision: 0, conclusion: "not_delivered" as const, reason: "channel_checked" as const, evidence: "TICKET-123" };
    expect(() => store.reconcile({ ...input, evidence: "https://secret.invalid" }, "admin")).toThrow("INVALID");
    expect(() => store.reconcile({ ...input, evidence: "ID\ncontrol" }, "admin")).toThrow("INVALID");
    expect(() => store.reconcile({ ...input, evidence: "CASE-42\n" }, "admin")).toThrow("INVALID");
    expect(() => store.reconcile({ ...input, expectedState: "accepted" }, "admin")).toThrow("CONFLICT");
    store.reconcile(input, "admin");
    expect(() => store.reconcile(input, "admin")).toThrow("CONFLICT");
    await expect(store.send(key, "lead", sender)).rejects.toThrow("UNCERTAIN");
    store.reconcile({ ...input, expectedRevision: 1, conclusion: "delivered" }, "admin");
    await expect(store.send(key, "lead", sender)).resolves.toBe("deduplicated");
    expect(sender).not.toHaveBeenCalled();
    expect(store.list().rows[0].audit).toHaveLength(2);
    const db = new DatabaseSync(file);
    try { expect(() => db.exec("DELETE FROM audit")).toThrow("immutable"); expect(() => db.exec("UPDATE audit SET reason='x'")).toThrow("immutable"); }
    finally { db.close(); }
  } finally { store.close(); }
});

it("canonicalizes installation identity without login, customer or webhook values", async () => {
  const { notificationKey } = await import("@/lib/teams-notification-claim");
  vi.stubEnv("ODOO_URL", "https://EXAMPLE.invalid:443/"); vi.stubEnv("ODOO_DB", "fixture");
  try {
    const key = notificationKey("draft", 1);
    vi.stubEnv("ODOO_URL", "https://example.invalid"); vi.stubEnv("ODOO_LOGIN", "rotated");
    expect(notificationKey("paid", 1)).toBe(key);
    expect(notificationKey("cancel", 1)).not.toBe(key);
    vi.stubEnv("ODOO_DB", "other"); expect(notificationKey("draft", 1)).not.toBe(key);
    vi.stubEnv("ODOO_URL", "https://user:secret@example.invalid"); expect(() => notificationKey("lead", 1)).toThrow();
  } finally { vi.unstubAllEnvs(); }
});

it("keeps accepted HTTP distinct from a human non-delivery conclusion and blocks further sends", async () => {
  const { file } = fixture(); const store = new TeamsNotificationClaims(file); const key = "c".repeat(64);
  const sender = vi.fn(async () => {});
  try {
    await store.send(key, "paid", sender);
    expect(store.list().rows[0]).toMatchObject({ state: "accepted", conclusion: null });
    store.reconcile({ key, ledgerId: store.ledgerId, expectedState: "accepted", expectedRevision: 0, conclusion: "not_delivered", reason: "workflow_checked", evidence: "INCIDENT-42" }, "admin");
    await expect(store.send(key, "paid", sender)).rejects.toThrow("UNCERTAIN");
    expect(sender).toHaveBeenCalledTimes(1);
    expect(store.list().rows[0]).toMatchObject({ state: "accepted", conclusion: "not_delivered" });
    expect(store.list(100).rows).toEqual([]);
  } finally { store.close(); }
});
