import { afterEach, beforeEach, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { ProposalClaims, proposalPayloadHash } from "../lib/mcp/proposal-claims"
import { getProposalForApply, markUsed, saveProposal, type Proposal } from "../lib/mcp/proposals"

const root = process.cwd()
let dir: string, file: string, json: string, p: Proposal
const opened: ProposalClaims[] = []
const now = Date.parse("2026-11-28T03:00:00.000Z")
const gates = () => ({ allowed: true, maxWritesPerDay: 20, legacyWritesToday: 0 })
const open = () => { const s = new ProposalClaims(file); opened.push(s); return s }
const input = () => ({ proposal: p, keyId: "key", userId: "user", readGates: gates })
const write = (value: unknown) => fs.writeFileSync(json, JSON.stringify({ proposals: [value] }))
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-claims-"))
  file = path.join(dir, "claims.sqlite"); json = path.join(dir, "data", "mcp-proposals.json")
  fs.mkdirSync(path.dirname(json))
  vi.spyOn(process, "cwd").mockReturnValue(dir)
  p = { id: "prop_abcdefghijkl", keyId: "key", userId: "user", kind: "status", company: "company", target: "meta:campaign:1",
    summary: { before: "PAUSED", after: "ACTIVE" }, payload: { id: "1", action: "enable" }, fingerprint: "PAUSED",
    createdAt: new Date(now - 1000).toISOString(), expiresAt: new Date(now + 60_000).toISOString() }
  write(p)
})
afterEach(() => {
  for (const s of opened.splice(0)) { try { s.close() } catch {} }
  vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true })
})
it("persists crash reservations; observed submitted is not replay permission", () => {
  const a = open(); a.claim(input(), now); a.close()
  const b = open()
  expect(b.observe(p.id, "key")?.status).toBe("submitted")
  expect(() => b.claim(input(), now + 1)).toThrow(/already claimed/)
})
it("unknown and verified are permanent, fenced outcomes; projection is not authority", async () => {
  const s = open(), receipt = s.claim(input(), now)
  expect(() => s.settle({ ...receipt, token: "wrong" }, "verified", now)).toThrow()
  s.settle(receipt, "unknown", now + 1)
  expect(() => s.settle(receipt, "verified", now + 2)).toThrow()
  expect(() => s.claim(input(), now + 2)).toThrow()
  write(p) // restoring JSON never releases a claim
  expect(() => s.claim(input(), now + 2)).toThrow()
  expect(s.observe(p.id, "key")?.status).toBe("unknown")
  const second = { ...p, id: "prop_secondabcdef" }; write(second); p = second
  const r = s.claim(input(), now); s.settle(r, "verified", now)
  await markUsed(p.id, { ok: true })
  expect(s.observe(p.id, "key")?.status).toBe("verified")
})
it("rejects changed payload, revision, owner, expiry and used legacy entries without adoption", () => {
  const s = open()
  for (const changed of [ { ...p, payload: { id: "2" } }, { ...p, revision: 2 }, { ...p, userId: "other" },
    { ...p, expiresAt: new Date(now).toISOString() }, { ...p, usedAt: new Date(now).toISOString() } ]) {
    write(changed)
    expect(() => s.claim(input(), now)).toThrow()
    expect(s.observe(p.id, "key")).toBeNull()
  }
  write(p)
  expect(() => s.claim({ ...input(), keyId: "other" }, now)).toThrow()
  expect(() => s.claim({ ...input(), userId: "other" }, now)).toThrow()
})
it("rejects malformed lifecycle and corrupt JSON without overwriting evidence", async () => {
  const s = open()
  for (const changed of [{ ...p, expiresAt: "invalid" }, { ...p, expiresAt: null }, { ...p, status: "verified" },
    { ...p, status: null }, { ...p, usedAt: "" }, { ...p, createdAt: "invalid" }]) {
    write(changed); const before = fs.readFileSync(json, "utf8")
    expect(() => getProposalForApply(p.id, "key", now)).toThrow()
    expect(() => s.claim(input(), now)).toThrow()
    await expect(markUsed(p.id, {})).rejects.toThrow()
    expect(fs.readFileSync(json, "utf8")).toBe(before)
  }
  for (const raw of ["{broken", "{}", '{"proposals":null}', '{"proposals":[null]}']) {
    fs.writeFileSync(json, raw)
    await expect(saveProposal(p, now)).rejects.toThrow()
    expect(fs.readFileSync(json, "utf8")).toBe(raw)
  }
})
it("bounds reservations transactionally with current limits and legacy count", () => {
  const s = open()
  expect(() => s.claim({ ...input(), readGates: () => ({ ...gates(), maxWritesPerDay: 0 }) }, now)).toThrow()
  expect(() => s.claim({ ...input(), readGates: () => ({ ...gates(), allowed: false }) }, now)).toThrow()
  expect(() => s.claim({ ...input(), readGates: () => ({ ...gates(), maxWritesPerDay: 1, legacyWritesToday: 1 }) }, now)).toThrow()
  s.claim({ ...input(), readGates: () => ({ ...gates(), maxWritesPerDay: 1 }) }, now)
  p = { ...p, id: "prop_anotherabcde" }; write(p)
  expect(() => open().claim({ ...input(), readGates: () => ({ ...gates(), maxWritesPerDay: 1 }) }, now)).toThrow(/Daily/)
})
it("post-claim JSON uncertainty consumes reservation", () => {
  const s = open()
  expect(() => s.claim({ ...input(), readGates: () => { write({ ...p, payload: { id: "changed" } }); return gates() } }, now)).toThrow()
  expect(s.observe(p.id, "key")?.status).toBe("unknown")
  write(p); expect(() => s.claim(input(), now)).toThrow()
})
it("hash is order independent but binds summary, payload, revision and provider state", () => {
  expect(proposalPayloadHash(p)).toBe(proposalPayloadHash({ ...p, payload: { action: "enable", id: "1" } }))
  expect(proposalPayloadHash(p)).not.toBe(proposalPayloadHash({ ...p, fingerprint: "ACTIVE" }))
  expect(proposalPayloadHash(p)).not.toBe(proposalPayloadHash({ ...p, summary: {} }))
})
it("two native processes reserve only once and an exited claimant remains blocked", async () => {
  open().close()
  const script = `const fs=require('node:fs'),ts=require('typescript'),Module=require('node:module'),path=require('node:path');
    const root=process.argv[1],dir=process.argv[2];
    const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(root,id.slice(2)):id,...args)};
    require.extensions['.ts']=function(m,f){m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f)};
    process.chdir(dir);const {ProposalClaims}=require(path.join(root,'lib/mcp/proposal-claims.ts'));
    const p=JSON.parse(fs.readFileSync(path.join(dir,'data/mcp-proposals.json'))).proposals[0];
    const s=new ProposalClaims(path.join(dir,'claims.sqlite'));
    try{s.claim({proposal:p,keyId:'key',userId:'user',readGates:()=>({allowed:true,maxWritesPerDay:20,legacyWritesToday:0})},${now});process.stdout.write('claimed')}catch(e){if(!e.message.includes('already claimed'))throw e;process.stdout.write('blocked')}s.close();`
  const child = () => new Promise<string>((resolve, reject) => {
    const proc = spawn(process.execPath, ["-e", script, root, dir], { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    let out = "", err = ""
    proc.stdout.on("data", b => { out += b }); proc.stderr.on("data", b => { err += b })
    proc.on("error", reject); proc.on("exit", code => code === 0 ? resolve(out) : reject(new Error(err)))
  })
  expect((await Promise.all([child(), child()])).sort()).toEqual(["blocked", "claimed"])
  expect(await child()).toBe("blocked")
  expect(open().observe(p.id, "key")?.status).toBe("submitted")
})
it("does not recreate or overwrite a corrupt claim database", () => {
  fs.writeFileSync(file, "corrupt-claim-evidence")
  expect(() => open()).toThrow(/store unavailable/)
  expect(fs.readFileSync(file, "utf8")).toBe("corrupt-claim-evidence")
})
it("same ID cannot be admitted again even with an updated matching payload snapshot", () => {
  const s = open(); s.claim(input(), now)
  p = { ...p, payload: { id: "different", action: "enable" } }; write(p)
  expect(() => s.claim(input(), now)).toThrow(/already claimed/)
})
