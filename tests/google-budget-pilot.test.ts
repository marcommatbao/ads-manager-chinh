import { beforeEach, afterEach, it, expect, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
const m = vi.hoisted(() => ({ query: vi.fn(), update: vi.fn(), status: vi.fn(), validate: vi.fn(), record: vi.fn(), entry: vi.fn(), markUndone: vi.fn(), settings: { writesEnabled: true, maxWritesPerDay: 20 }, writesToday: vi.fn(() => 0), mapping: { MBC: "2190685994" } }))
vi.mock("@/lib/google-ads-client", () => ({ GOOGLE_CUSTOMER_IDS: m.mapping, getGoogleAdsCustomer: () => ({ query: m.query, campaignBudgets: { update: m.update }, campaigns: { update: m.status }, mutateResources: m.validate }) }))
vi.mock("@/lib/companies", () => ({ isCompany: (c: string) => c === "MBC", companyIds: () => ["MBC"] }))
vi.mock("@/lib/mutation-guard", () => ({ checkRecentCampaignMutation: () => ({ hasConflict: false }), recordCampaignMutation: m.record }))
vi.mock("@/lib/mcp/store", () => ({ readSettings: () => m.settings, writesToday: m.writesToday, appendAudit: vi.fn() }))
vi.mock("@/lib/decision-memory/store", () => ({ getById: m.entry, updateEntry: m.markUndone }))
vi.mock("@/lib/write-guard", () => ({}))
vi.mock("@/lib/case/store", () => ({}))
vi.mock("@/lib/case/service", () => ({}))
vi.mock("@/lib/mcp/tools/launch", () => ({}))
vi.mock("@/lib/meta-campaign-company", () => ({}))
import { registerWriteTools } from "@/lib/mcp/tools/write"
import { readGoogleCampaignState, setGoogleCampaignBudget, setGoogleCampaignStatus } from "@/lib/campaigns/mutations"
import { entityState } from "@/lib/mcp/readiness"
import { ProposalClaims } from "@/lib/mcp/proposal-claims"
import { listProposals } from "@/lib/mcp/proposals"
import type { McpContext } from "@/lib/mcp/auth"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
type Handler = (a: unknown) => Promise<{ isError?: boolean; content: { text: string }[] }>
type MutationRecord = { event: string; change: { field: string; before: number; after: number }; googleBudgetFingerprint?: string }
const ctx = { user: { id: "u", email: "test@example.invalid", role: "admin_mbc", companies: ["MBC"] }, key: { id: "k", userId: "u", mode: "write" } } as McpContext
const id = "24262144266", campaign = `customers/2190685994/campaigns/${id}`
let amount: number, budget: string, shared: boolean | undefined, refs: number | undefined, links: string[], dir: string
const handlers: Record<string, Handler> = {}
async function call(name: string, args: unknown) {
  const out = await handlers[name](args)
  return out.isError ? { error: out.content[0].text } : JSON.parse(out.content[0].text)
}
const propose = () => call("propose_budget_change", { platform: "google", company: "MBC", id, newDailyBudget: 210000 })
const apply = (proposal_id: string) => call("apply_change", { proposal_id, confirm: "XAC NHAN" })
beforeEach(() => {
  vi.clearAllMocks()
  m.settings.writesEnabled = true; m.settings.maxWritesPerDay = 20; m.writesToday.mockReturnValue(0)
  ctx.user.role = "admin_mbc"; ctx.key.mode = "write"
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Outbound forbidden") }))
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "google-budget-test-"))
  vi.spyOn(process, "cwd").mockReturnValue(dir)
  amount = 200000; budget = "customers/2190685994/campaignBudgets/123"; shared = false; refs = 1; links = [campaign]; m.mapping.MBC = "2190685994"
  m.query.mockImplementation(async (q: string) => q.includes("LIMIT 2") ? links.map(resource_name => ({ campaign: { resource_name } })) : [{ customer: { id: "2190685994", currency_code: "VND" }, campaign: { resource_name: campaign, status: "PAUSED", name: "Test" }, campaign_budget: { resource_name: budget, amount_micros: amount * 1000000, explicitly_shared: shared, reference_count: refs } }])
  m.update.mockImplementation(async (ops: { amount_micros: number }[]) => { amount = ops[0].amount_micros / 1000000 })
  m.validate.mockResolvedValue({})
  m.record.mockImplementation((p: MutationRecord) => m.entry.mockReturnValue({ id: "dm-test", event: p.event, target: { company: "MBC", platform: "google_ads", entityId: id, entityType: "campaign" }, action: { field: p.change.field, valueBefore: p.change.before, valueAfter: p.change.after, googleBudgetFingerprint: p.googleBudgetFingerprint }, createdAt: new Date().toISOString() }))
  registerWriteTools({ registerTool: (name: string, _config: unknown, handler: Handler) => { handlers[name] = handler } } as unknown as McpServer, ctx)
})
afterEach(() => { expect(m.status).not.toHaveBeenCalled();
  for (const [ops] of m.validate.mock.calls) expect(JSON.stringify(ops)).not.toMatch(/ENABLED|ACTIVE/)
  vi.unstubAllGlobals(); vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }) })
it("real apply path verifies readback; immediate dm undo bypasses only budget cooldown", async () => {
  const p = await propose()
  expect(p.ownershipBefore).toMatchObject({ accountId: "2190685994", currency: "VND", budgetResourceName: budget, dailyBudget: 200000, budgetOwnership: { safe: true } })
  expect(m.update).not.toHaveBeenCalled(); expect(m.record).not.toHaveBeenCalled()
  expect(fs.readdirSync(path.join(dir, "data"))).toEqual(["mcp-proposals.json"])
  expect(await apply(p.proposal_id)).toMatchObject({ applied: true, verification: "readback_verified" })
  expect(amount).toBe(210000)
  expect((await readGoogleCampaignState("MBC", id)).status).toBe("PAUSED")
  expect((await propose()).error).toContain("24h")
  const undo = await call("propose_undo", { changeId: "dm:dm-test" })
  expect(undo.error).toBeUndefined()
  expect(undo.ownershipBefore).toMatchObject({ accountId: "2190685994", dailyBudget: 210000, budgetResourceName: budget })
  expect(undo.ownershipAfter.dailyBudget).toBe(200000)
  expect(await apply(undo.proposal_id)).toMatchObject({ applied: true, submitted: true, verification: "readback_verified" })
  expect(m.markUndone).toHaveBeenCalledWith("dm-test", expect.objectContaining({ undoneAt: expect.any(String) }))
  expect(amount).toBe(200000); expect(m.update).toHaveBeenCalledTimes(2)
  expect(listProposals().filter(p => p.usedAt)).toHaveLength(2)
})
it("external amount change blocks undo", async () => {
  await apply((await propose()).proposal_id); amount = 205000
  expect((await call("propose_undo", { changeId: "dm:dm-test" })).error).toMatch(/changed/)
  expect(m.update).toHaveBeenCalledTimes(1)
})
it.each(["missing", "shared", "multiple", "references", "unknownReferences"])("denies %s metadata before validate or mutation", async scenario => {
  if (scenario === "missing") shared = undefined
  if (scenario === "shared") shared = true
  if (scenario === "multiple") links.push("customers/2190685994/campaigns/456")
  if (scenario === "references") refs = 2
  if (scenario === "unknownReferences") refs = undefined
  expect((await propose()).error).toMatch(/ownership/)
  await expect(setGoogleCampaignBudget(ctx.user, { company: "MBC", campaignId: id, dailyBudget: 210000 })).rejects.toThrow(/ownership/)
  expect(m.validate).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled()
})
it.each(["resource", "account"])("rejects %s reassignment after proposal", async mode => {
  const p = await propose()
  if (mode === "resource") budget = "customers/2190685994/campaignBudgets/999"
  else m.mapping.MBC = "9999999999"
  expect((await apply(p.proposal_id)).error).toBeTruthy()
  expect(m.update).not.toHaveBeenCalled()
})
it("setter checks binding again after apply fingerprint check", async () => {
  const p = await propose(), original = m.query.getMockImplementation()!
  let reads = 0
  m.query.mockImplementation(async (q: string) => { if (!q.includes("LIMIT 2") && ++reads === 2) budget = "customers/2190685994/campaignBudgets/999"; return original(q) })
  expect((await apply(p.proposal_id)).error).toContain("reconciliation")
  expect(m.update).not.toHaveBeenCalled()
})
it("exact fractional budget and readiness are exposed; unknown ownership does not blanket block status", async () => {
  amount = 200000.125; shared = undefined
  expect(await readGoogleCampaignState("MBC", id)).toMatchObject({ dailyBudget: amount, budgetOwnership: { safe: false } })
  expect(await entityState(ctx, { platform: "google", company: "MBC", entity: "campaign", id })).toMatchObject({ dailyBudget: amount, budgetResourceName: budget, account_id: "2190685994", currency: "VND", budgetReady: false })
  await setGoogleCampaignStatus(ctx.user, { company: "MBC", campaignId: id, action: "PAUSE", validateOnly: true })
  expect(m.validate).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ entity: "campaign", resource: { resource_name: campaign, status: "PAUSED" } })]), { validate_only: true })
})
it("undo refuses reassignment after undo proposal", async () => {
  await apply((await propose()).proposal_id)
  const undo = await call("propose_undo", { changeId: "dm:dm-test" })
  budget = "customers/2190685994/campaignBudgets/999"
  expect((await apply(undo.proposal_id)).error).toMatch(/changed/)
  expect(m.update).toHaveBeenCalledTimes(1)
})
it("failed ownership lookup stays unknown and denies validate-only", async () => {
  const original = m.query.getMockImplementation()!
  m.query.mockImplementation((q: string) => q.includes("LIMIT 2") ? Promise.reject(new Error("unavailable")) : original(q))
  expect((await propose()).error).toMatch(/ownership/)
  expect(m.validate).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled()
})
it("provider acceptance with stale readback stays unknown and cannot be replayed", async () => {
  const p = await propose()
  m.update.mockResolvedValue(undefined)
  expect(await apply(p.proposal_id)).toMatchObject({ applied: null, verification: "needs_reconciliation" })
  expect((await apply(p.proposal_id)).error).toBeTruthy()
  expect(m.update).toHaveBeenCalledTimes(1)
})
it("missing original undo binding denies rather than guessing ownership", async () => {
  await apply((await propose()).proposal_id)
  delete m.entry().action.googleBudgetFingerprint
  expect((await call("propose_undo", { changeId: "dm:dm-test" })).error).toMatch(/binding/)
  expect(m.update).toHaveBeenCalledTimes(1)
})
it.each(["missing", "shared", "multiple"])("undo denies %s ownership before mutation", async mode => {
  await apply((await propose()).proposal_id)
  if (mode === "missing") shared = undefined
  if (mode === "shared") shared = true
  if (mode === "multiple") links.push("customers/2190685994/campaigns/456")
  expect((await call("propose_undo", { changeId: "dm:dm-test" })).error).toMatch(/ownership/)
  expect(m.update).toHaveBeenCalledTimes(1)
})

function claimStatus(proposalId: string) {
  const store = new ProposalClaims()
  try { return store.observe(proposalId, ctx.key.id)?.status } finally { store.close() }
}
it.each(["delayed", "amount", "resource", "campaign", "account", "currency", "ownership", "references", "linkedCampaign", "status", "network", "timeout", "history"])("undo %s readback stays uncertain, retains linkage and never replays", async mode => {
  await apply((await propose()).proposal_id)
  const undo = await call("propose_undo", { changeId: "dm:dm-test" })
  const originalQuery = m.query.getMockImplementation()!
  let afterUndo = false, readbacks = 0
  m.update.mockImplementation(async (ops: { amount_micros: number }[]) => {
    afterUndo = true
    if (mode !== "delayed") amount = ops[0].amount_micros / 1000000
    if (mode === "amount") amount = 199999
    if (mode === "resource") budget = "customers/2190685994/campaignBudgets/999"
    if (mode === "ownership") shared = true
    if (mode === "references") refs = 2
    if (mode === "linkedCampaign") links = ["customers/2190685994/campaigns/456"]
  })
  m.query.mockImplementation(async (q: string) => {
    if (afterUndo && !q.includes("LIMIT 2")) {
      readbacks++
      if (mode === "network" || mode === "timeout") throw new Error(mode)
    }
    const rows = await originalQuery(q)
    if (afterUndo && !q.includes("LIMIT 2")) {
      if (mode === "account") rows[0].customer.id = "9999999999"
      if (mode === "currency") rows[0].customer.currency_code = "USD"
      if (mode === "campaign") rows[0].campaign.resource_name = "customers/2190685994/campaigns/456"
      if (mode === "status") rows[0].campaign.status = "ENABLED"
    }
    return rows
  })
  if (mode === "history") m.markUndone.mockRejectedValueOnce(new Error("history unavailable"))
  expect(await apply(undo.proposal_id)).toMatchObject({ applied: null, verification: "needs_reconciliation" })
  expect(readbacks).toBe(1)
  if (mode !== "history") expect(m.markUndone).not.toHaveBeenCalled()
  expect(claimStatus(undo.proposal_id)).toBe("unknown")
  const saved = listProposals().find(p => p.id === undo.proposal_id)!
  expect(saved.payload.changeId).toBe("dm:dm-test")
  expect(saved.result).toMatchObject({ originalChangeId: "dm:dm-test", expected: { dailyBudget: 200000, accountId: "2190685994", currency: "VND" }, verification: "needs_reconciliation" })
  expect((await apply(undo.proposal_id)).error).toBeTruthy()
  expect(m.update).toHaveBeenCalledTimes(2) // forward once, inverse once; no undo-of-undo
})
it("verified undo settles its claim only after one independent readback", async () => {
  await apply((await propose()).proposal_id)
  const undo = await call("propose_undo", { changeId: "dm:dm-test" })
  const query = m.query.getMockImplementation()!
  let sent = false, readbacks = 0
  m.update.mockImplementation(async (ops: { amount_micros: number }[]) => { sent = true; amount = ops[0].amount_micros / 1000000 })
  m.query.mockImplementation(async (q: string) => { if (sent && !q.includes("LIMIT 2")) readbacks++; return query(q) })
  expect(await apply(undo.proposal_id)).toMatchObject({ applied: true, verification: "readback_verified" })
  expect(readbacks).toBe(1)
  expect(claimStatus(undo.proposal_id)).toBe("verified")
  expect(m.markUndone).toHaveBeenCalledTimes(1)
  expect(m.update).toHaveBeenCalledTimes(2)
  expect((await apply(undo.proposal_id)).error).toBeTruthy()
  expect(m.update).toHaveBeenCalledTimes(2)
})

it("stalled undo readback times out; a late response cannot mark undone", async () => {
  await apply((await propose()).proposal_id)
  const undo = await call("propose_undo", { changeId: "dm:dm-test" })
  const query = m.query.getMockImplementation()!
  let sent = false
  let release!: (rows: Awaited<ReturnType<typeof query>>) => void
  let entered!: () => void
  const started = new Promise<void>(resolve => { entered = resolve })
  m.update.mockImplementation(async (ops: { amount_micros: number }[]) => { sent = true; amount = ops[0].amount_micros / 1000000 })
  m.query.mockImplementation(async (q: string) => {
    if (sent && !q.includes("LIMIT 2")) {
      entered()
      return new Promise(resolve => { release = resolve })
    }
    return query(q)
  })
  // Fake only the deadline, leaving filesystem lock scheduling on real timers.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  try {
    const pending = apply(undo.proposal_id)
    await started
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await pending).toMatchObject({ applied: null, verification: "needs_reconciliation" })
    release(await query("read campaign"))
    await Promise.resolve()
    expect(m.markUndone).not.toHaveBeenCalled()
    expect(claimStatus(undo.proposal_id)).toBe("unknown")
    expect(m.update).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})
it("history failure after provider submission retains original/restore proposal and non-replayable claim", async () => {
  await apply((await propose()).proposal_id)
  const undo = await call("propose_undo", { changeId: "dm:dm-test" })
  m.record.mockImplementationOnce(() => { throw new Error("history unavailable after write") })
  expect((await apply(undo.proposal_id)).error).toContain("reconciliation")
  expect(amount).toBe(200000)
  expect(m.markUndone).not.toHaveBeenCalled()
  expect(claimStatus(undo.proposal_id)).toBe("unknown")
  expect(listProposals().find(p => p.id === undo.proposal_id)).toMatchObject({
    payload: { changeId: "dm:dm-test" }, summary: { restore: 200000, ownershipAfter: { dailyBudget: 200000, budgetResourceName: budget } },
  })
  expect((await apply(undo.proposal_id)).error).toBeTruthy()
  expect(m.update).toHaveBeenCalledTimes(2)
})

it.each(["role", "company", "readKey", "switch", "cap", "expired", "used", "amount", "confirm"])("budget callback denies %s before provider write", async mode => {
  const p = await propose()
  if (mode === "role") ctx.user.role = "viewer_mbc"
  if (mode === "company") ctx.user.role = "admin_mbi"
  if (mode === "readKey") ctx.key.mode = "read"
  if (mode === "switch") m.settings.writesEnabled = false
  if (mode === "cap") m.writesToday.mockReturnValue(20)
  if (mode === "amount") amount = 205000
  if (mode === "expired" || mode === "used") {
    const file = path.join(dir, "data", "mcp-proposals.json")
    const data = JSON.parse(fs.readFileSync(file, "utf8"))
    if (mode === "expired") {
      data.proposals[0].createdAt = new Date(Date.now() - 120000).toISOString()
      data.proposals[0].expiresAt = new Date(Date.now() - 60000).toISOString()
    } else data.proposals[0].usedAt = new Date().toISOString()
    fs.writeFileSync(file, JSON.stringify(data))
  }
  expect((await call("apply_change", { proposal_id: p.proposal_id, confirm: mode === "confirm" ? "approved" : "XAC NHAN" })).error).toBeTruthy()
  expect(m.update).not.toHaveBeenCalled()
  expect(claimStatus(p.proposal_id)).toBeUndefined()
})
it.each(["role", "company", "readKey", "cap"])("undo callback denies %s after proposal", async mode => {
  await apply((await propose()).proposal_id)
  const undo = await call("propose_undo", { changeId: "dm:dm-test" })
  if (mode === "role") ctx.user.role = "viewer_mbc"
  if (mode === "company") ctx.user.role = "admin_mbi"
  if (mode === "readKey") ctx.key.mode = "read"
  if (mode === "cap") m.settings.maxWritesPerDay = 1 // existing forward reservation, audit mock remains zero
  expect((await apply(undo.proposal_id)).error).toBeTruthy()
  expect(m.update).toHaveBeenCalledTimes(1)
  expect(m.markUndone).not.toHaveBeenCalled()
  expect(claimStatus(undo.proposal_id)).toBeUndefined()
})
it("rechecks daily cap inside admission after provider fingerprint read", async () => {
  const p = await propose(), query = m.query.getMockImplementation()!
  m.query.mockImplementation(async (q: string) => { m.settings.maxWritesPerDay = 0; return query(q) })
  expect((await apply(p.proposal_id)).error).toMatch(/Daily/)
  expect(m.update).not.toHaveBeenCalled()
  expect(claimStatus(p.proposal_id)).toBeUndefined()
})
it("restored fingerprint after undo cannot bypass forward budget cooldown", async () => {
  const first = await propose(), stale = await propose()
  await apply(first.proposal_id)
  await apply((await call("propose_undo", { changeId: "dm:dm-test" })).proposal_id)
  expect(amount).toBe(200000)
  expect((await apply(stale.proposal_id)).error).toMatch(/reconciliation/)
  expect(claimStatus(stale.proposal_id)).toBe("unknown") // post-claim rejection stays conservative
  expect(m.update).toHaveBeenCalledTimes(2)
})
