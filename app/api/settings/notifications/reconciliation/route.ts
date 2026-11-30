import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/auth"
import { guardSuperAdmin } from "@/lib/settings/guards"
import { canAccessCompany } from "@/lib/permissions"
import { MonitoringSettings, adsDestination } from "@/lib/settings/report-monitoring"
import { DeliveryLedger, deliveryHash } from "@/lib/jobs/delivery-ledger"
import { NotificationReconciliation, reconciliationSchema } from "@/lib/jobs/notification-reconciliation"
import { SOURCE_JOBS, SourceLease } from "@/lib/jobs/source-lease"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } })
async function authorize() {
  const user = await getCurrentUser()
  if (!user) return { denied: json({ error: "UNAUTHORIZED" }, 401) }
  if (user.mustChangePassword) return { denied: json({ error: "PASSWORD_CHANGE_REQUIRED" }, 403) }
  const denied = guardSuperAdmin(user)
  if (denied) return { denied }
  if (!["MBC", "MBI"].every(company => canAccessCompany(user, company))) return { denied: json({ error: "SCOPE_DENIED" }, 403) }
  return { user }
}
function binding() {
  const store = new MonitoringSettings()
  try {
    const config = store.read()
    // Destination/company approval remains mandatory even with outbound disabled during an incident.
    if (!config.destinationConnected || [...config.approvedCompanies].sort().join(",") !== "MBC,MBI") throw new Error("RECONCILIATION_SCOPE_UNAPPROVED")
    return { destination: deliveryHash(adsDestination()), revision: config.destinationRevision }
  } finally { store.close() }
}
function errorResponse(error: unknown) {
  const code = error instanceof Error ? error.message : ""
  const status = code === "RECONCILIATION_NOT_FOUND" ? 404 : code === "RECONCILIATION_SCOPE_UNAPPROVED" ? 403 :
    ["RECONCILIATION_CONFLICT", "RECONCILIATION_NOT_UNCERTAIN"].includes(code) ? 409 : code === "RECONCILIATION_INVALID" ? 400 : 503
  return json({ error: status === 503 ? "RECONCILIATION_UNAVAILABLE" : code }, status)
}
export async function GET() {
  const auth = await authorize(); if (auth.denied) return auth.denied
  let store: NotificationReconciliation | undefined
  let lease: SourceLease | undefined
  try {
    const bound = binding() // Before delivery ledger access; client never supplies scope/destination.
    const ledger = new DeliveryLedger(); ledger.close()
    store = new NotificationReconciliation(bound.destination)
    lease = new SourceLease()
    return json({ destinationRevision: bound.revision, deliveries: store.list(), sources: SOURCE_JOBS.map(job => ({ job, lease: lease!.status(job) })),
      recovery: "OFFLINE_QUIESCENCE_PROOF_UNAVAILABLE", unlockAllowed: false, resendAllowed: false })
  } catch (error) { return errorResponse(error) }
  finally { store?.close(); lease?.close() }
}
export async function POST(request: Request) {
  const auth = await authorize(); if (auth.denied) return auth.denied
  // Strict same-origin mutation; absent Origin and cross-site requests fail closed.
  if (request.headers.get("origin") !== new URL(request.url).origin ||
    ![null, "same-origin"].includes(request.headers.get("sec-fetch-site")) ||
    request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return json({ error: "CSRF_DENIED" }, 403)
  let store: NotificationReconciliation | undefined
  try {
    if (Number(request.headers.get("content-length") ?? 0) > 4096) throw new Error("RECONCILIATION_INVALID")
    const reader = request.body?.getReader(); if (!reader) throw new Error("RECONCILIATION_INVALID")
    const chunks: Uint8Array[] = []; let size = 0
    try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 4096) { await reader.cancel(); throw new Error("RECONCILIATION_INVALID") } chunks.push(value) } }
    finally { reader.releaseLock() }
    const body = reconciliationSchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")))
    const bound = binding()
    if (body.destinationRevision !== bound.revision) throw new Error("RECONCILIATION_CONFLICT")
    store = new NotificationReconciliation(bound.destination)
    return json(store.record(body, auth.user!.id))
  } catch (error) {
    if (error instanceof SyntaxError || (error && typeof error === "object" && "issues" in error)) return json({ error: "RECONCILIATION_INVALID" }, 400)
    return errorResponse(error)
  } finally { store?.close() }
}
