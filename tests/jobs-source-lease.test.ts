import { afterEach, beforeEach, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { DatabaseSync } from "node:sqlite"
import { SourceLease, SOURCE_LEASE_MS } from "../lib/jobs/source-lease"

let dir: string, file: string
const opened: SourceLease[] = []
const open = () => { const db = new SourceLease(file); opened.push(db); return db }
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "source-lease-")); file = path.join(dir, "source.sqlite") })
afterEach(() => { for (const db of opened.splice(0)) { try { db.close() } catch {} } fs.rmSync(dir, { recursive: true, force: true }) })
it("persists a claim across connection restart and never reclaims an expired writer", () => {
  const a = open(), token = a.claim("measure_monitor", 1000)!
  a.close(); opened.splice(opened.indexOf(a), 1)
  const b = open()
  expect(b.claim("measure_monitor", 1001)).toBeNull()
  expect(b.claim("measure_monitor", 1000 + SOURCE_LEASE_MS)).toBeNull()
  expect(b.status("measure_monitor", 1000 + SOURCE_LEASE_MS)).toMatchObject({ status: "uncertain", evidence: "lease_expired", finished: null })
  expect(b.finish("measure_monitor", token, "success", 1001 + SOURCE_LEASE_MS)).toBe(false)
  expect(b.status("measure_monitor", 1001 + SOURCE_LEASE_MS)).toMatchObject({ status: "uncertain", evidence: "late_success" })
  expect(b.claim("measure_monitor", 999999999)).toBeNull()
})
it("fences old tokens, permits a new ordinary invocation only after a timely finish", () => {
  const a = open(), token = a.claim("weekly_report", 1000)!
  expect(a.finish("weekly_report", token, "failure", 1001)).toBe(true)
  const next = a.claim("weekly_report", 1002)!
  expect(next).not.toBe(token)
  expect(a.finish("weekly_report", token, "success", 1003)).toBe(false)
  expect(a.status("weekly_report", 1003)?.status).toBe("running")
  expect(a.finish("weekly_report", next, "success", 1004)).toBe(true)
  expect(a.finish("weekly_report", next, "failure", 1005)).toBe(false)
  expect(a.status("weekly_report", 1005)?.status).toBe("success")
})
it("derives read-only uncertain status and exposes no process or fencing identifiers", () => {
  const db = open(); db.claim("write_outcomes", 1000)
  expect(db.status("write_outcomes", 301000)).toMatchObject({ status: "uncertain", evidence: "lease_expired" })
  expect(db.status("write_outcomes", 1001)?.status).toBe("running") // status did not mutate storage
  expect(Object.keys(db.status("write_outcomes", 1001)!)).not.toEqual(expect.arrayContaining(["token", "owner", "pid"]))
})
it("fails closed on corrupt, foreign, or changed schema without leaking raw errors", () => {
  fs.writeFileSync(file, "secret-provider-URL")
  expect(() => open()).toThrow("SOURCE_LEASE_STORE_UNAVAILABLE")
  expect(fs.readFileSync(file, "utf8")).toBe("secret-provider-URL")
  fs.unlinkSync(file)
  const raw = new DatabaseSync(file); raw.exec("CREATE TABLE source_lease(job TEXT); PRAGMA user_version=1"); raw.close()
  expect(() => open()).toThrow("SOURCE_LEASE_STORE_UNAVAILABLE")
})
it("validates allowlist and rejects arbitrary persisted text and clocks", () => {
  const db = open()
  expect(() => db.claim("provider_mutation" as never)).toThrow("SOURCE_LEASE_INPUT_INVALID")
  expect(() => db.claim("weekly_report", NaN)).toThrow("SOURCE_LEASE_INPUT_INVALID")
  expect(() => db.finish("weekly_report", "secret", "success", 1)).toThrow("SOURCE_LEASE_INPUT_INVALID")
})
it("atomically claims across native processes and keeps crash evidence after claimant exits", async () => {
  const db = open()
  const source = path.resolve("lib/jobs/source-lease.ts")
  const script = `const fs=require('node:fs'),ts=require('typescript'),Module=require('node:module');
    const p=process.argv[1],m=new Module(p);m.filename=p;m.paths=module.paths;
    m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,p);
    const db=new m.exports.SourceLease(process.argv[2]);
    const token=db.claim('measure_monitor',1000);db.close();process.stdout.write(token?'claimed':'blocked');`
  const child = () => new Promise<string>((resolve, reject) => {
    const proc = spawn(process.execPath, ["-e", script, source, file], { stdio: ["ignore", "pipe", "pipe"] })
    let out = "", err = ""
    proc.stdout.on("data", c => { out += c }); proc.stderr.on("data", c => { err += c })
    proc.on("error", reject); proc.on("exit", code => code === 0 ? resolve(out) : reject(new Error(err)))
  })
  expect((await Promise.all([child(), child(), child()])).sort()).toEqual(["blocked", "blocked", "claimed"])
  expect(db.claim("measure_monitor", 301000)).toBeNull()
  expect(db.status("measure_monitor", 301000)?.evidence).toBe("lease_expired")
  const raw = new DatabaseSync(file)
  const row = raw.prepare("SELECT pid,owner FROM source_lease WHERE job='measure_monitor'").get() as { pid: number; owner: string }
  expect(row.pid).toBeGreaterThan(0); expect(row.owner).toMatch(/^[a-f0-9-]{36}$/)
  raw.close()
}, 15000)
it("deduplicates one logical schedule across independent process claims and only records actual completion", async () => {
  const db = open(), due = 60000
  const source = path.resolve("lib/jobs/source-lease.ts")
  const script = `const fs=require('node:fs'),ts=require('typescript'),Module=require('node:module');
    const p=process.argv[1],m=new Module(p);m.filename=p;m.paths=module.paths;
    m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,p);
    const db=new m.exports.SourceLease(process.argv[2]);const token=db.claim('weekly_report',61000,60000);
    if(token) db.finish('weekly_report',token,'success',62000);db.close();process.stdout.write(token?'completed':'blocked');`
  const child = () => new Promise<string>((resolve, reject) => {
    const proc = spawn(process.execPath, ["-e", script, source, file], { stdio: ["ignore", "pipe", "pipe"] })
    let output = "", error = ""; proc.stdout.on("data", chunk => { output += chunk }); proc.stderr.on("data", chunk => { error += chunk })
    proc.on("error", reject); proc.on("exit", code => code === 0 ? resolve(output) : reject(new Error(error)))
  })
  expect((await Promise.all([child(), child()])).sort()).toEqual(["blocked", "completed"])
  expect(db.occurrence("weekly_report", due)).toEqual({ outcome: "success", finished: 62000 })
  expect(db.claim("weekly_report", 63000, due)).toBeNull()
})
it("fails closed on pre-occurrence execution identity rather than inventing a safe replay", () => {
  const db = open(), token = db.claim("weekly_report", 61000)!
  expect(db.finish("weekly_report", token, "success", 62000)).toBe(true)
  expect(db.claim("weekly_report", 63000, 60000)).toBeNull()
  expect(db.status("weekly_report", 63000)?.status).toBe("success")
})
it("migrates exact v1 storage without backfilling unprovable occurrence or releasing its run", () => {
  const first = open(), token = first.claim("weekly_report", 61000)!
  expect(first.finish("weekly_report", token, "success", 62000)).toBe(true)
  first.close(); opened.splice(opened.indexOf(first), 1)
  const raw = new DatabaseSync(file)
  raw.exec("DROP TABLE source_occurrence; PRAGMA user_version=1"); raw.close()
  const migrated = open()
  expect(migrated.status("weekly_report", 63000)).toMatchObject({ status: "success", scheduledAt: null })
  expect(migrated.occurrence("weekly_report", 60000)).toBeNull()
  expect(migrated.claim("weekly_report", 63000, 60000)).toBeNull()
})
