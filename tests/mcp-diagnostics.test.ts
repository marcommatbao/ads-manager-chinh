import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { SessionUser } from "@/lib/auth"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }))
// Tripwires: registration/listing must not reach stores or providers.
vi.mock("@/lib/mcp/store", () => ({
  createKey: vi.fn(() => { throw new Error("key creation forbidden") }),
  readSettings: vi.fn(() => { throw new Error("settings read forbidden") }),
  writesToday: vi.fn(), appendAudit: vi.fn(),
}))
vi.mock("@/lib/mcp/proposals", () => ({ saveProposal: vi.fn(), getProposal: vi.fn() }))
vi.mock("@/lib/keyword-discovery/sessions", () => ({ createSession: vi.fn(), verifySession: vi.fn() }))
import { getCurrentUser } from "@/lib/auth"
import { createKey, readSettings, appendAudit } from "@/lib/mcp/store"
import { saveProposal } from "@/lib/mcp/proposals"
import { createSession, verifySession } from "@/lib/keyword-discovery/sessions"
import { GET } from "@/app/api/settings/claude/diagnostics/route"
const user: SessionUser = { id: "private-user", name: "Private Name", email: "private@example.invalid", role: "super_admin", companies: ["ALL"] }
const fetchSpy = vi.fn(() => { throw new Error("provider calls forbidden") })
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getCurrentUser).mockResolvedValue(user)
  vi.stubGlobal("fetch", fetchSpy)
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
describe("admin MCP registration diagnostics", () => {
  it.each(["super_admin"] as const)("lists actual 26-tool SDK manifest for %s without execution", async role => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...user, role })
    const clientClose = vi.spyOn(Client.prototype, "close")
    const serverClose = vi.spyOn(McpServer.prototype, "close")
    const callTool = vi.spyOn(Client.prototype, "callTool")
    const response = await GET()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const out = await response.json()
    expect(Object.keys(out).sort()).toEqual(["manifest", "note", "serverVersion"])
    expect(out.serverVersion).toBe("1.0.0")
    expect(out.manifest.toolCount).toBe(26)
    expect(out.manifest.toolNames).toHaveLength(26)
    expect(new Set(out.manifest.toolNames).size).toBe(26)
    expect(out.manifest.discoveryPresent).toEqual({ discover_search_keywords: true, get_keyword_discovery_session: true })
    expect(out.manifest.schemaDescriptions.targetId).toMatch(/ad group ID/)
    expect(out.manifest.schemaDescriptions.seeds).toMatch(/automatically expand/)
    expect(out.manifest.schemaDescriptions.limit).toMatch(/output only/)
    expect(out.note).toMatch(/does not verify Claude/)
    expect(JSON.stringify(out)).not.toMatch(/private-user|Private Name|private@example|diagnostic-only|hash|process\.env/)
    expect(callTool).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    for (const spy of [createKey, readSettings, appendAudit, saveProposal, createSession, verifySession]) expect(spy).not.toHaveBeenCalled()
    expect(clientClose).toHaveBeenCalled()
    expect(serverClose).toHaveBeenCalled()
  })
  it.each([null, { ...user, role: "viewer" }, { ...user, role: "admin" }, { ...user, role: "admin_mbc" }, { ...user, role: "admin_mbi" }, { ...user, role: "viewer_mbc" }, { ...user, role: "viewer_mbi" }, { ...user, mustChangePassword: true }])("denies before constructing SDK client: %j", async denied => {
    vi.mocked(getCurrentUser).mockResolvedValue(denied as SessionUser | null)
    const connect = vi.spyOn(Client.prototype, "connect")
    const response = await GET()
    expect(response.status).toBe(denied ? 403 : 401)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(connect).not.toHaveBeenCalled()
    expect(createKey).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it("closes both endpoints on failure and returns a sanitized error", async () => {
    vi.spyOn(Client.prototype, "listTools").mockRejectedValue(new Error("private-provider-secret"))
    const clientClose = vi.spyOn(Client.prototype, "close")
    const serverClose = vi.spyOn(McpServer.prototype, "close")
    const response = await GET()
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: "MCP_DIAGNOSTICS_UNAVAILABLE" })
    expect(clientClose).toHaveBeenCalled()
    expect(serverClose).toHaveBeenCalled()
  })
})
