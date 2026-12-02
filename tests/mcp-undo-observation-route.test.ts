import { beforeEach, afterEach, it, expect, vi } from "vitest"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
const mock = vi.hoisted(() => ({ user: null as null | { id: string; role: string; mustChangePassword?: boolean }, allowed: true, mapping: { MBC: "456" }, read: vi.fn() }))
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mock.user }))
vi.mock("@/lib/permissions", () => ({ canAccessCompany: () => mock.allowed }))
vi.mock("@/lib/google-ads-client", () => ({ GOOGLE_CUSTOMER_IDS: mock.mapping }))
vi.mock("@/lib/campaigns/mutations", () => ({ readGoogleCampaignState: mock.read }))
import { GET, POST } from "@/app/api/settings/claude/undo-observation/route"
import { ProposalClaims, proposalPayloadHash } from "@/lib/mcp/proposal-claims"
const state = { campaignId: 123, name: "fixture", status: "ENABLED", resourceName: "customers/456/campaigns/123", budgetResourceName: "customers/456/campaignBudgets/789", accountId: "456", currency: "VND", dailyBudget: 285000, budgetOwnership: { explicitlyShared: false, referenceCount: 1, linkedCampaigns: ["customers/456/campaigns/123"], safe: true } }
const desired = { ...state, dailyBudget: 300000 }
const p = { id: "fixture", keyId: "key", userId: "admin", kind: "undo", company: "MBC", target: "undo:dm:original", payload: { changeId: "dm:original" }, fingerprint: JSON.stringify([state.accountId, state.currency, state.resourceName, state.budgetResourceName, state.dailyBudget, state.budgetOwnership]), summary: { company: "MBC", entityId: "123", field: "daily_budget", current: 285000, restore: 300000, account_id: "456", currency: "VND", ownershipBefore: state, ownershipAfter: desired }, createdAt: "2026-12-01T00:00:00.000Z", expiresAt: "2026-12-01T00:15:00.000Z", usedAt: "2026-12-01T00:01:00.000Z" }
let dir: string, file: string
const get = () => GET(new Request("https://app.invalid/api?proposalId=fixture"))
const post = (body: unknown = { proposalId: "fixture", expectedRevision: 0 }, origin = "https://app.invalid") => POST(new Request("http://localhost:3000/api", { method: "POST", headers: { host: "app.invalid", origin, "content-type": "application/json", "x-forwarded-host": "evil.invalid" }, body: JSON.stringify(body) }))
function keys(revoked = false) { writeFileSync(path.join(dir, "data/mcp-keys.json"), JSON.stringify({ keys: [{ id: "key", userId: "admin", mode: "write", ...(revoked ? { revokedAt: "now" } : {}) }] })) }
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "undo-route-")); mkdirSync(path.join(dir, "data")); vi.spyOn(process, "cwd").mockReturnValue(dir)
  mock.user = { id: "admin", role: "super_admin" }; mock.allowed = true; mock.mapping.MBC = "456"; mock.read.mockReset(); mock.read.mockResolvedValue(desired)
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("network forbidden") }))
  keys(); writeFileSync(path.join(dir, "data/mcp-proposals.json"), JSON.stringify({ proposals: [p] }))
  file = path.join(dir, "data/mcp-proposal-claims.sqlite"); new ProposalClaims(file, { migrateObservations: true }).close()
  const db = new DatabaseSync(file); db.prepare("INSERT INTO proposal_claims VALUES(?,?,?,?,?,?,'unknown',?)").run(p.id, p.keyId, proposalPayloadHash(p), "secret-token", "2026-12-01", 1, 2); db.close()
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }) })
it("denies bearer alone, wrong role, password change, company and revoked keys before reads", async () => {
  for (const user of [null, { id: "admin", role: "admin" }, { id: "admin", role: "super_admin", mustChangePassword: true }, { id: "other", role: "super_admin" }]) { mock.user = user; expect([401,403]).toContain((await get()).status); expect([401,403]).toContain((await post()).status) }
  mock.user = { id: "admin", role: "super_admin" }; mock.allowed = false; expect((await post()).status).toBe(403)
  mock.allowed = true; keys(true); expect((await post()).status).toBe(403); expect(mock.read).not.toHaveBeenCalled()
})
it("inspects used/expired by exact id and observes without secrets or replay", async () => {
  expect((await get()).headers.get("cache-control")).toBe("no-store")
  const r = await post(); expect(r.status).toBe(200); expect(await r.json()).toMatchObject({ outcome: "desired_state_observed", executionProven: false, retryAllowed: false })
  expect((await post()).status).toBe(409); expect(mock.read).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(await (await get()).json())).not.toMatch(/secret|payload|hash|actor|ownership/)
  const db = new DatabaseSync(file); expect(db.prepare("SELECT status FROM proposal_claims").get()?.status).toBe("unknown"); db.close(); expect(fetch).not.toHaveBeenCalled()
})
it("rejects malformed/forged/oversize and foreign origin under standalone normalization", async () => {
  for (const body of [{ proposalId: "fixture", expectedRevision: 0, actorId: "forged" }, { proposalId: "fixture", expectedRevision: -1 }, { x: "x".repeat(2000) }]) expect((await post(body)).status).toBe(400)
  expect((await post(undefined, "https://evil.invalid")).status).toBe(403)
  expect((await GET(new Request("https://app.invalid/api"))).status).toBe(400)
  expect(mock.read).not.toHaveBeenCalled(); expect((await post()).status).toBe(200)
})
it.each(["session", "company", "key", "hash", "mapping", "revision", "schema"])("rechecks %s after read without append", async change => {
  mock.read.mockImplementation(async () => {
    if (change === "session") mock.user = null
    if (change === "company") mock.allowed = false
    if (change === "key") keys(true)
    if (change === "hash") writeFileSync(path.join(dir, "data/mcp-proposals.json"), JSON.stringify({ proposals: [{ ...p, extra: true }] }))
    if (change === "mapping") mock.mapping.MBC = "999"
    if (change === "revision") { const s = new ProposalClaims(file); s.recordUndoObservation({ proposal: p, actorId: "admin", expectedRevision: 0, readStartedAt: Date.now(), observed: desired }); s.close() }
    if (change === "schema") { const db = new DatabaseSync(file); db.exec("PRAGMA user_version=3"); db.close() }
    return desired
  })
  expect([401,403,409,503]).toContain((await post()).status)
  const db = new DatabaseSync(file); expect(db.prepare("SELECT count(*) AS n FROM proposal_claim_observations").get()?.n).toBe(change === "revision" ? 1 : 0); db.close()
})
it("sanitizes failures and times out one read; late completion cannot append", async () => {
  mock.read.mockRejectedValueOnce(Error("secret-provider-error")); expect(await (await post()).json()).toMatchObject({ outcome: "read_failed" })
  vi.useFakeTimers(); let finish!: (v: unknown) => void
  mock.read.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const pending = post({ proposalId: "fixture", expectedRevision: 1 }); await vi.advanceTimersByTimeAsync(3001)
  expect(await (await pending).json()).toMatchObject({ outcome: "read_failed", revision: 2 }); finish(desired); await vi.advanceTimersByTimeAsync(1)
  expect((await (await get()).json()).revision).toBe(2); expect(mock.read).toHaveBeenCalledTimes(2)
})
it("v1 readiness blocks observation without migrating", async () => {
  const db = new DatabaseSync(file); db.exec("DROP TABLE proposal_claim_observations; PRAGMA user_version=1"); db.close()
  expect(await (await get()).json()).toMatchObject({ readiness: "migration_required" }); expect(await (await post()).json()).toMatchObject({ readiness: "migration_required" }); expect(mock.read).not.toHaveBeenCalled()
})
it("rejects permanent claim hash mismatch before provider read", async () => {
  const db = new DatabaseSync(file); db.exec("UPDATE proposal_claims SET payload_hash='changed'"); db.close()
  expect((await post()).status).toBe(503); expect(mock.read).not.toHaveBeenCalled()
})
it("records different current state and unknown provider scope without execution attribution", async () => {
  mock.read.mockResolvedValueOnce(state)
  expect(await (await post()).json()).toMatchObject({ outcome: "different_state_observed", executionProven: false, retryAllowed: false })
  mock.read.mockResolvedValueOnce({ ...desired, accountId: "999" })
  expect(await (await post({ proposalId: "fixture", expectedRevision: 1 })).json()).toMatchObject({ outcome: "scope_unverified", executionProven: false, retryAllowed: false })
})
