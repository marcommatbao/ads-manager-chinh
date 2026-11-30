import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/auth"
import { guardSuperAdmin } from "@/lib/settings/guards"
import { MonitoringSettings } from "@/lib/settings/report-monitoring"
export const runtime = "nodejs"
export async function GET() {
  const user = await getCurrentUser()
  if (user?.mustChangePassword) return NextResponse.json({ error: "PASSWORD_CHANGE_REQUIRED" }, { status: 403 })
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const denied = guardSuperAdmin(user); if (denied) return denied
  let store: MonitoringSettings | undefined
  try { store = new MonitoringSettings(); return NextResponse.json(store.read(), { headers: { "Cache-Control": "no-store" } }) }
  catch { return NextResponse.json({ error: "CONFIG_UNAVAILABLE" }, { status: 503 }) }
  finally { store?.close() }
}
export async function PUT(request: Request) {
  const user = await getCurrentUser()
  if (user?.mustChangePassword) return NextResponse.json({ error: "PASSWORD_CHANGE_REQUIRED" }, { status: 403 })
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const denied = guardSuperAdmin(user); if (denied) return denied
  let body: Record<string, unknown>
  try { body = await request.json(); if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error() }
  catch { return NextResponse.json({ error: "CONFIG_INVALID" }, { status: 400 }) }
  let store: MonitoringSettings | undefined
  try { store = new MonitoringSettings(); return NextResponse.json(store.update(body, user.id)) }
  catch (e) {
    const code = e instanceof Error ? e.message : ""
    return NextResponse.json({ error: ["CONFIG_CONFLICT", "CONFIG_INVALID", "DESTINATION_APPROVAL_REQUIRED"].includes(code) ? code : "CONFIG_UNAVAILABLE" }, { status: code === "CONFIG_CONFLICT" ? 409 : ["CONFIG_INVALID", "DESTINATION_APPROVAL_REQUIRED"].includes(code) ? 400 : 503 })
  } finally { store?.close() }
}
