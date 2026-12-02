import { afterEach, beforeEach, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { ProposalClaims, proposalPayloadHash } from "../lib/mcp/proposal-claims"
import { getProposalForApply, markUsed, saveProposal, type Proposal } from "../lib/mcp/proposals"

const authMember = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/lib/team", () => ({ getMember: authMember.get }))
vi.mock("@/lib/login-domain", () => ({ isAllowedLoginEmail: () => true }))
import { authenticateMcp } from "../lib/mcp/auth"
import { createKey, revokeKey } from "../lib/mcp/store"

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

function undoProposal(): Proposal {
  const before = { campaignId: 123, name: "fixture", status: "ENABLED", resourceName: "customers/456/campaigns/123",
    budgetResourceName: "customers/456/campaignBudgets/789", accountId: "456", currency: "VND", dailyBudget: 285000,
    budgetOwnership: { explicitlyShared: false, referenceCount: 1, linkedCampaigns: ["customers/456/campaigns/123"], safe: true } }
  return { ...p, kind: "undo", company: "MBC", target: "undo:dm:original", payload: { changeId: "dm:original" },
    fingerprint: JSON.stringify([before.accountId, before.currency, before.resourceName, before.budgetResourceName, before.dailyBudget, before.budgetOwnership]),
    summary: { company: "MBC", entityId: "123", field: "daily_budget", current: 285000, restore: 300000,
      account_id: "456", currency: "VND", ownershipBefore: before, ownershipAfter: { ...before, dailyBudget: 300000 } } }
}
it("explicit additive migration preserves unknown through restart; observations never permit reapply", () => {
  p = undoProposal(); write(p)
  const s = open(), receipt = s.claim(input(), now)
  s.settle(receipt, "unknown", now + 1); s.close()
  const legacy = open()
  const observation = { proposal: p, actorId: "human", expectedRevision: 0, readStartedAt: now + 2, observed: p.summary.ownershipAfter }
  expect(() => legacy.recordUndoObservation(observation, now + 3)).toThrow()
  legacy.close()
  const migrated = new ProposalClaims(file, { migrateObservations: true }); opened.push(migrated)
  expect(migrated.observe(p.id, "key")?.status).toBe("unknown")
  expect(migrated.recordUndoObservation(observation, now + 3)).toMatchObject({ revision: 1, outcome: "desired_state_observed", executionProven: false, retryAllowed: false })
  migrated.close()
  const restarted = open()
  expect(() => restarted.recordUndoObservation(observation, now + 4)).toThrow(/revision conflict/)
  expect(restarted.recordUndoObservation({ ...observation, expectedRevision: 1, readFailed: true }, now + 5)).toMatchObject({ revision: 2, outcome: "read_failed" })
  expect(restarted.undoObservations(p).map(o => [o.revision, o.outcome])).toEqual([[1, "desired_state_observed"], [2, "read_failed"]])
  expect(restarted.undoObservations(p, 1)).toHaveLength(1)
  expect(() => restarted.undoObservations({ ...p, userId: "foreign" })).toThrow()
  expect(restarted.observe(p.id, "key")?.status).toBe("unknown")
  expect(() => restarted.claim(input(), now + 6)).toThrow(/already claimed/)
  expect(JSON.parse(fs.readFileSync(json, "utf8")).proposals[0]).toEqual(p)
})
it("fences competing connections and rejects modified scope/hash, verified claims and pre-claim reads", () => {
  p = undoProposal(); write(p)
  const s = new ProposalClaims(file, { migrateObservations: true }); opened.push(s)
  const receipt = s.claim(input(), now), other = open()
  const observation = { proposal: p, actorId: "human", expectedRevision: 0, readStartedAt: now, observed: p.summary.ownershipAfter }
  expect(() => s.recordUndoObservation({ ...observation, readStartedAt: now - 1 }, now)).toThrow()
  expect(() => s.recordUndoObservation({ ...observation, proposal: { ...p, userId: "foreign" } }, now)).toThrow(/mismatch/)
  s.recordUndoObservation(observation, now)
  expect(() => other.recordUndoObservation(observation, now)).toThrow(/revision conflict/)
  s.settle(receipt, "verified", now)
  expect(() => other.recordUndoObservation({ ...observation, expectedRevision: 1 }, now)).toThrow(/mismatch/)
})

it("migration retains unknown quota without resetting the daily count", () => {
  const s = open(), receipt = s.claim(input(), now)
  s.settle(receipt, "unknown", now); s.close()
  const migrated = new ProposalClaims(file, { migrateObservations: true }); opened.push(migrated)
  p = { ...p, id: "prop_second_quota" }; write(p)
  expect(() => migrated.claim({ ...input(), readGates: () => ({ ...gates(), maxWritesPerDay: 1 }) }, now)).toThrow(/Daily/)
})

it("real key revocation blocks fresh MCP authentication before member lookup or admission", async () => {
  // Synthetic key exists only in temp storage; never consume a workspace/runtime key.
  authMember.get.mockResolvedValue({ id: "user", name: "Fixture", email: "fixture@example.invalid",
    role: "admin_mbc", company_access: ["MBC"], is_active: true, status: "active", must_change_password: false })
  const { key, secret } = await createKey({ userId: "user", name: "offline fixture", mode: "write" })
  expect(await authenticateMcp(`Bearer ${secret}`)).toMatchObject({ ok: true, ctx: { key: { id: key.id } } })
  expect(await revokeKey(key.id, "user", false)).toBe(true)
  authMember.get.mockClear()
  expect(await authenticateMcp(`Bearer ${secret}`)).toMatchObject({ ok: false, status: 401 })
  expect(authMember.get).not.toHaveBeenCalled()
  expect(open().observe(p.id, "key")).toBeNull()
})
