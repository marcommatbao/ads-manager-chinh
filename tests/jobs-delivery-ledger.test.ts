import { afterEach, beforeEach, describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { DeliveryLedger, deliveryHash, deliverClaimed } from "../lib/jobs/delivery-ledger"

let dir: string, file: string
const opened: DeliveryLedger[] = []
const open = () => { const db = new DeliveryLedger(file); opened.push(db); return db }
const scope = deliveryHash("MBC"), destination = deliveryHash("verified-destination")
const input = { key: deliveryHash("weekly:2026-11-16"), scope, destination, scheduledAt: 1000 }
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "delivery-")); file = path.join(dir, "ledger.sqlite") })
afterEach(() => { for (const db of opened.splice(0)) { try { db.close() } catch {} } fs.rmSync(dir, { recursive: true, force: true }) })

describe("durable notification delivery", () => {
  it("dedupes through independent connections, retains a receipt after restart", async () => {
    const a = open(), b = open(), id = a.enqueue(input)
    expect(b.enqueue(input)).toBe(id)
    let sends = 0
    await Promise.all([a, b].map(db => deliverClaimed(db, id, scope, async () => { sends++; return "delivered" }, () => 1001)))
    expect(sends).toBe(1)
    a.close(); opened.splice(opened.indexOf(a), 1)
    expect(open().get(id, scope)).toMatchObject({ status: "delivered", attempts: 1, deliveredAt: 1001 })
    expect(b.claim(id, scope, 900000)).toBeNull()
  })
  it("preserves uncertain crash/timeout evidence and never reclaims for sending", async () => {
    const a = open(), id = a.enqueue(input)
    const token = a.claim(id, scope, 1000)!
    a.close(); opened.splice(opened.indexOf(a), 1)
    const restarted = open()
    expect(restarted.claim(id, scope, 61000)).toBeNull()
    expect(restarted.get(id, scope)).toMatchObject({ status: "uncertain", evidence: "lease_expired", attempts: 1 })
    restarted.finish(id, token, "delivered", 62000)
    expect(restarted.get(id, scope)?.status).toBe("uncertain")
    const other = restarted.enqueue({ ...input, key: deliveryHash("another-week") })
    await deliverClaimed(restarted, other, scope, async () => { throw new Error("secret https://private.invalid/token") }, () => 1000)
    expect(restarted.get(other, scope)).toMatchObject({ status: "uncertain", evidence: "uncertain" })
    expect(fs.readFileSync(file).includes(Buffer.from("private.invalid"))).toBe(false)
  })
  it("retries only explicit rejection, with backoff and a three-attempt cap", async () => {
    const db = open(), id = db.enqueue(input)
    let time = 1000
    for (let attempt = 1; attempt <= 3; attempt++) {
      const row = await deliverClaimed(db, id, scope, async () => "rejected_retryable", () => time)
      expect(row?.attempts).toBe(attempt)
      expect(db.claim(id, scope, time + 1)).toBeNull()
      time = row?.nextAttemptAt ?? time
    }
    expect(db.get(id, scope)).toMatchObject({ status: "failed", attempts: 3, nextAttemptAt: null })
    expect(db.claim(id, scope, time + 999999)).toBeNull()
  })
  it("separates company/destination scopes and rejects arbitrary persisted text", () => {
    const db = open(), id = db.enqueue(input)
    const other = db.enqueue({ ...input, scope: deliveryHash("MBI") })
    expect(other).not.toBe(id)
    expect(db.get(id, deliveryHash("MBI"))).toBeNull()
    expect(db.claim(id, deliveryHash("MBI"), 1000)).toBeNull()
    expect(() => db.enqueue({ ...input, destination: "https://secret" })).toThrow("DELIVERY_INPUT_INVALID")
    expect(db.enqueue({ ...input, destination: deliveryHash("second-destination") })).not.toBe(id)
  })
  it("fails closed on a corrupt durable store", () => {
    fs.writeFileSync(file, "not sqlite, never treat this as empty")
    expect(() => new DeliveryLedger(file)).toThrow()
    expect(fs.readFileSync(file, "utf8")).toBe("not sqlite, never treat this as empty")
  })
  it("claims atomically across real concurrent processes", async () => {
    const db = open(), id = db.enqueue(input)
    // Transpile the actual module in child processes; no alternate ledger implementation.
    const source = path.resolve("lib/jobs/delivery-ledger.ts")
    const script = `const fs=require('node:fs'),ts=require('typescript'),Module=require('node:module');
      const p=process.argv[1],m=new Module(p);m.filename=p;m.paths=module.paths;
      m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,p);
      const db=new m.exports.DeliveryLedger(process.argv[2]);
      const token=db.claim(process.argv[3],process.argv[4],1000);db.close();process.stdout.write(token?'claimed':'blocked');`
    const child = () => new Promise<string>((resolve, reject) => {
      const proc = spawn(process.execPath, ["-e", script, source, file, id, scope], { stdio: ["ignore", "pipe", "pipe"] })
      let out = "", err = ""
      proc.stdout.on("data", c => { out += c }); proc.stderr.on("data", c => { err += c })
      proc.on("error", reject); proc.on("exit", code => code === 0 ? resolve(out) : reject(new Error(err)))
    })
    expect((await Promise.all([child(), child(), child()])).sort()).toEqual(["blocked", "blocked", "claimed"])
    expect(db.get(id, scope)?.attempts).toBe(1)
  }, 15000)
})

it("retains late receipt evidence without reopening an expired attempt", () => {
  const db = open(), id = db.enqueue(input), token = db.claim(id, scope, 1000)!
  db.finish(id, token, "delivered", 61001)
  expect(db.get(id, scope)).toMatchObject({ status: "uncertain", evidence: "lease_expired_late_delivered" })
  expect(db.claim(id, scope, 999999)).toBeNull()
})
