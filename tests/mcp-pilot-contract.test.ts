import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { McpContext } from "@/lib/mcp/auth"
const m = vi.hoisted(() => ({ settings: vi.fn(), count: vi.fn(), audit: vi.fn(), state: vi.fn(), query: vi.fn(), mutate: vi.fn(), save: vi.fn(), fetch: vi.fn() }))
vi.mock("@/lib/mcp/store", () => ({ readSettings: m.settings, writesToday: m.count, appendAudit: m.audit }))
vi.mock("@/lib/campaigns/mutations", () => ({ readMetaNodeState: m.state, readGoogleCampaignState: vi.fn(), setMetaStatus: m.mutate, setMetaBudget: m.mutate, setGoogleCampaignStatus: m.mutate, setGoogleCampaignBudget: m.mutate }))
vi.mock("@/lib/mcp/proposals", () => ({ saveProposal: m.save }))
vi.mock("@/lib/google-ads-client", () => ({ getGoogleAdsCustomer: () => ({ query: m.query, mutateResources: m.mutate }), GOOGLE_CUSTOMER_IDS: { MBC: "2190685994" } }))
import { registerReadTools } from "@/lib/mcp/tools/read"
import { entityState, providerReadError } from "@/lib/mcp/readiness"
const ctx = (): McpContext => ({ user: { id: "user", name: "Private Name", email: "private@example.invalid", role: "admin_mbc", companies: ["ALL"] }, key: { id: "key-id", userId: "user", name: "Private Key", mode: "write", hash: "private-hash", createdAt: "2026-01-01" } })
const args = { platform: "meta", company: "MBC", entity: "adset", id: "120252872171060736", parent_id: "120252872171050736" } as const
let client: Client, server: McpServer
async function connect(context = ctx()) {
  server = new McpServer({ name: "pilot-contract", version: "1" })
  registerReadTools(server, context)
  client = new Client({ name: "pilot-test", version: "1" })
  const [c, s] = InMemoryTransport.createLinkedPair()
  await server.connect(s)
  await client.connect(c)
  return client
}
function decoded(result: Awaited<ReturnType<Client["callTool"]>>) {
  return JSON.parse((result.content as { text: string }[])[0].text)
}
beforeEach(() => {
  vi.clearAllMocks()
  m.settings.mockReturnValue({ writesEnabled: true, maxWritesPerDay: 20, newCampaignMaxDailyBudget: 500000 })
  m.count.mockReturnValue(2)
  m.audit.mockResolvedValue(undefined)
  m.state.mockResolvedValue({ id: args.id, company: "MBC", campaignId: args.parent_id, kind: "child" })
  m.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: args.id, account_id: "4109242709312785", campaign_id: args.parent_id, optimization_goal: "LEAD_GENERATION", status: "ACTIVE", effective_status: "ACTIVE", access_token: "must-not-escape" }) })
  vi.stubGlobal("fetch", m.fetch)
  vi.stubEnv("META_ACCESS_TOKEN", "private-provider-token")
})
afterEach(async () => { await client?.close(); await server?.close(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })
describe("pilot read contracts through actual MCP SDK server", () => {
  it("advertises bounded schema and read-only annotations", async () => {
    const c = await connect(), listed = await c.listTools()
    const tool = listed.tools.find(t => t.name === "get_entity_state")!
    expect(tool.annotations?.readOnlyHint).toBe(true)
    expect(tool.inputSchema.properties).toHaveProperty("parent_id")
    expect(JSON.stringify(tool.inputSchema)).not.toContain("url")
    expect(listed.tools.find(t => t.name === "get_write_readiness")?.annotations?.readOnlyHint).toBe(true)
    const bad = await c.callTool({ name: "get_entity_state", arguments: { ...args, id: "https://evil.invalid" } })
    expect(bad.isError).toBe(true)
    expect(m.state).not.toHaveBeenCalled()
    expect(m.fetch).not.toHaveBeenCalled()
  })
  it("reads switches on every call and returns only safe readiness metadata", async () => {
    const context = ctx(), c = await connect(context)
    const first = decoded(await c.callTool({ name: "get_write_readiness", arguments: {} }))
    expect(first).toMatchObject({ eligibleNow: true, remaining: 18, role: "admin_mbc", allowedCompanies: ["MBC"] })
    m.settings.mockReturnValue({ writesEnabled: false, maxWritesPerDay: 1 })
    const next = decoded(await c.callTool({ name: "get_write_readiness", arguments: {} }))
    expect(next).toMatchObject({ writesEnabled: false, eligibleNow: false, remaining: 0 })
    for (const secret of [context.user.email, context.user.name, context.key.hash, context.key.id, "private-provider-token", "newCampaignMaxDailyBudget"]) expect(JSON.stringify(first)).not.toContain(secret)
    expect(m.state).not.toHaveBeenCalled(); expect(m.fetch).not.toHaveBeenCalled()
    expect(m.mutate).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled()
  })
  it.each(["read", "viewer"])("reports denied write eligibility for %s", async mode => {
    const context = ctx()
    if (mode === "read") context.key.mode = "read"
    else context.user.role = "viewer_mbc"
    const c = await connect(context)
    expect(decoded(await c.callTool({ name: "get_write_readiness", arguments: {} })).eligibleNow).toBe(false)
  })
  it("reads explicit account and parent after authorization, excludes payload secrets and never mutates", async () => {
    const c = await connect(), result = decoded(await c.callTool({ name: "get_entity_state", arguments: args }))
    expect(result).toMatchObject({ account_id: "4109242709312785", parent_id: args.parent_id, status: "ACTIVE", currency: null })
    expect(result.bindingLimitation).toContain("not proof")
    expect(JSON.stringify(result)).not.toContain("must-not-escape")
    expect(m.fetch).toHaveBeenCalledTimes(1)
    expect(m.fetch.mock.calls[0][1].method).toBe("GET")
    expect(m.mutate).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled()
  })
  it("denies inaccessible company before provider and foreign resolver parent before detail read", async () => {
    await expect(entityState(ctx(), { ...args, company: "MBI" })).rejects.toThrow()
    expect(m.state).not.toHaveBeenCalled(); expect(m.fetch).not.toHaveBeenCalled()
    m.state.mockResolvedValueOnce({ company: "MBI", kind: "child", campaignId: args.parent_id })
    await expect(entityState(ctx(), args)).rejects.toThrow("not accessible")
    expect(m.fetch).not.toHaveBeenCalled()
  })
  it("refuses a foreign parent or mismatch between resolver and explicit state", async () => {
    await expect(entityState(ctx(), { ...args, parent_id: "9999999999" })).rejects.toThrow("binding")
    m.state.mockResolvedValueOnce({ company: "MBC", kind: "child", campaignId: "9999999999" })
    await expect(entityState(ctx(), args)).rejects.toThrow("binding")
    expect(m.mutate).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled()
  })
  it("checks actual Google customer and direct parent from a fixed bounded query", async () => {
    m.query.mockResolvedValue([{ customer: { id: "2190685994", currency_code: "VND" }, campaign: { id: args.parent_id }, ad_group: { id: "199403500023", status: "ENABLED" } }])
    const google = { platform: "google", company: "MBC", entity: "adgroup", id: "199403500023", parent_id: args.parent_id } as const
    expect(await entityState(ctx(), google)).toMatchObject({ account_id: "2190685994", parent_id: args.parent_id, currency: "VND" })
    expect(m.query.mock.calls[0][0]).toContain("LIMIT 1")
    m.query.mockResolvedValueOnce([{ customer: { id: "9999999999" }, campaign: { id: args.parent_id }, ad_group: { id: google.id } }])
    await expect(entityState(ctx(), google)).rejects.toThrow("binding")
    expect(m.mutate).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled()
  })
  it("sanitizes #613 with unknown timing and respects only provider timing without retry", async () => {
    expect(JSON.parse(providerReadError(new Error("(#613) secret-token")).message)).toMatchObject({ code: "rate_limit", providerCode: 613, retryAfterSeconds: null })
    expect(JSON.parse(providerReadError({ code: 613, retryAfterSeconds: 12 }).message).retryAfterSeconds).toBe(12)
    const c = await connect()
    m.fetch.mockResolvedValueOnce({ ok: false, status: 429, headers: new Headers({ "retry-after": "7" }), json: async () => ({ error: { code: 613, message: "private-provider-token" } }) })
    const result = await c.callTool({ name: "get_entity_state", arguments: args })
    expect(result.isError).toBe(true)
    expect(decoded(result)).toMatchObject({ code: "rate_limit", providerCode: 613, retryAfterSeconds: 7 })
    expect(JSON.stringify(result)).not.toContain("private-provider-token")
    expect(m.fetch).toHaveBeenCalledTimes(1)
    expect(m.mutate).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled()
  })
})
