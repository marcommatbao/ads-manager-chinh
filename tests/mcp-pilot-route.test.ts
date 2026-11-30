// Actual HTTP route + actual MCP server/read registration/schema; authentication and provider I/O are mocked.
import { beforeEach, expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ auth: vi.fn(), settings: vi.fn(), audit: vi.fn(), mutate: vi.fn(), save: vi.fn() }))
vi.mock("@/lib/mcp/auth", () => ({ authenticateMcp: m.auth }))
vi.mock("@/lib/mcp/store", () => ({ readSettings: m.settings, writesToday: () => 0, appendAudit: m.audit, rateLimited: () => false, touchKey: async () => {} }))
// Write tools are outside this HTTP read-contract fixture. Spies ensure they are never invoked.
vi.mock("@/lib/mcp/tools/write", () => ({ registerWriteTools: () => {}, requireWriteFor: m.mutate }))
vi.mock("@/lib/mcp/tools/launch", () => ({ registerLaunchTools: () => {} }))
vi.mock("@/lib/mcp/proposals", () => ({ saveProposal: m.save }))
vi.mock("@/lib/campaigns/mutations", () => ({ readMetaNodeState: vi.fn(), readGoogleCampaignState: vi.fn(), setMetaStatus: m.mutate, setGoogleCampaignStatus: m.mutate }))
vi.mock("@/lib/google-ads-client", () => ({ getGoogleAdsCustomer: vi.fn(), GOOGLE_CUSTOMER_IDS: {} }))
import { POST } from "@/app/api/mcp/route"
const request = (method: string, params: object = {}) => new Request("http://localhost/api/mcp", {
  method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: "Bearer fixture-only" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
})
beforeEach(() => {
  vi.clearAllMocks()
  m.auth.mockResolvedValue({ ok: true, ctx: { user: { id: "u", email: "private@example.invalid", name: "Private", role: "viewer_mbc", companies: ["ALL"] }, key: { id: "k", mode: "read", hash: "private-hash" } } })
  m.settings.mockReturnValue({ writesEnabled: true, maxWritesPerDay: 20 })
  m.audit.mockResolvedValue(undefined)
})
it("denies unauthenticated requests before tool execution", async () => {
  m.auth.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" })
  expect((await POST(request("tools/call", { name: "get_write_readiness", arguments: {} }))).status).toBe(401)
  expect(m.settings).not.toHaveBeenCalled()
})
it("serves real read tool schema and safe readiness through HTTP transport", async () => {
  const listed = await POST(request("tools/list"))
  expect(listed.status).toBe(200)
  const list = await listed.json()
  expect(list.result.tools.find((t: { name: string }) => t.name === "get_entity_state").inputSchema.properties.id.pattern).toBe("^\\d{5,25}$")
  const response = await POST(request("tools/call", { name: "get_write_readiness", arguments: {} }))
  expect(response.status).toBe(200)
  const rpc = await response.json(), value = JSON.parse(rpc.result.content[0].text)
  expect(value).toMatchObject({ keyMode: "read", role: "viewer_mbc", eligibleNow: false })
  expect(JSON.stringify(rpc)).not.toMatch(/private@example|private-hash/)
  expect(m.mutate).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled()
})
it("returns schema failure over actual route without invoking providers or proposals", async () => {
  const response = await POST(request("tools/call", { name: "get_entity_state", arguments: { platform: "meta", company: "MBC", entity: "adset", id: "../me?fields=secrets" } }))
  const rpc = await response.json()
  expect(rpc.result?.isError || rpc.error).toBeTruthy()
  expect(m.mutate).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled()
})
