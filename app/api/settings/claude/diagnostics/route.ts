import { NextResponse } from "next/server"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { getCurrentUser } from "@/lib/auth"
import { guardViewCredentials } from "@/lib/settings/guards"
import { buildMcpServer } from "@/lib/mcp/server"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET() {
  const headers = { "Cache-Control": "no-store" }
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers })
  if (user.mustChangePassword) return NextResponse.json({ error: "PASSWORD_CHANGE_REQUIRED" }, { status: 403, headers })
  const denied = guardViewCredentials(user)
  if (denied) { denied.headers.set("Cache-Control", "no-store"); return denied }

  // Not a credential: never persisted, authenticated via /api/mcp, or returned.
  // Only registration/listing is exercised; no tool callback is invoked.
  const server = buildMcpServer({ user, key: {
    id: "diagnostic-only", userId: user.id, name: "diagnostic-only",
    mode: "read", hash: "", createdAt: new Date().toISOString(),
  } })
  const client = new Client({ name: "settings-diagnostics", version: "1.0.0" })
  try {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    await client.connect(clientTransport)
    const { tools } = await client.listTools()
    const present = (name: string) => tools.some(tool => tool.name === name && tool.inputSchema.type === "object" && !!tool.inputSchema.properties)
    const discoveryTool = tools.find(tool => tool.name === "discover_search_keywords")
    const properties = discoveryTool?.inputSchema.properties ?? {}
    const schemaDescriptions = Object.fromEntries(["targetId", "seeds", "limit"].map(name => {
      const field = properties[name]
      const description = field && typeof field === "object" && "description" in field && typeof field.description === "string" ? field.description : null
      return [name, description]
    }))
    return NextResponse.json({
      serverVersion: client.getServerVersion()?.version,
      manifest: {
        toolCount: tools.length,
        schemaDescriptions,
        toolNames: tools.map(tool => tool.name).sort(),
        discoveryPresent: {
          discover_search_keywords: present("discover_search_keywords"),
          get_keyword_discovery_session: present("get_keyword_discovery_session"),
        },
      },
      note: "Local server registration only. This does not verify Claude's cached tools or provider connectivity. No tools were executed.",
    }, { headers })
  } catch {
    return NextResponse.json({ error: "MCP_DIAGNOSTICS_UNAVAILABLE" }, { status: 503, headers })
  } finally {
    await Promise.allSettled([client.close(), server.close()])
  }
}
