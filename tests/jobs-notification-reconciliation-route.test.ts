import { afterEach, beforeEach, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
const state = vi.hoisted(() => ({ user: null as null | { id: string; role: string; mustChangePassword?: boolean }, approved: true }))
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => state.user }))
vi.mock("@/lib/settings/guards", () => ({ guardSuperAdmin: (u: { role: string }) => u.role === "super_admin" ? null : Response.json({}, { status: 403 }) }))
vi.mock("@/lib/permissions", () => ({ canAccessCompany: () => true }))
vi.mock("@/lib/settings/report-monitoring", () => ({
  adsDestination: () => "https://destination.invalid/private-secret",
  MonitoringSettings: class { close() {} read() { return { approvedCompanies: state.approved ? ["MBC", "MBI"] : ["MBC"], destinationConnected: true, destinationRevision: "11111111-1111-4111-8111-111111111111" } } },
}))
import { GET, POST } from "../app/api/settings/notifications/reconciliation/route"
import { DeliveryLedger, deliveryHash } from "../lib/jobs/delivery-ledger"
let dir: string
const url = "https://ads.invalid/api/settings/notifications/reconciliation"
const request = (body: unknown, headers: Record<string, string> = {}) => new Request(url, { method: "POST", headers: { origin: "https://ads.invalid", "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) })
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "reconcile-http-")); vi.spyOn(process, "cwd").mockReturnValue(dir); state.user = null; state.approved = true })
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }) })
it("denies unauthenticated, non-admin and password-change users before ledger access", async () => {
  expect((await GET()).status).toBe(401); expect((await POST(request({}))).status).toBe(401)
  state.user = { id: "viewer", role: "viewer" }; expect((await GET()).status).toBe(403)
  state.user = { id: "admin", role: "super_admin", mustChangePassword: true }; expect((await GET()).status).toBe(403)
  expect(fs.existsSync(path.join(dir, "data/job-delivery.sqlite"))).toBe(false)
})
it("enforces both-company destination approval before reading ledger", async () => {
  state.user = { id: "admin", role: "super_admin" }; state.approved = false
  expect((await GET()).status).toBe(403)
  expect(fs.existsSync(path.join(dir, "data/job-delivery.sqlite"))).toBe(false)
})
it("rejects CSRF, unknown client proofs, actor injection, missing evidence and oversized bodies", async () => {
  state.user = { id: "admin", role: "super_admin" }
  expect((await POST(request({}, { origin: "https://evil.invalid" }))).status).toBe(403)
  expect((await POST(request({}, { "sec-fetch-site": "cross-site" }))).status).toBe(403)
  expect((await POST(request({ evidenceReference: "x".repeat(5000) }))).status).toBe(400)
  expect((await POST(request({ quiesced: true, unlock: true }))).status).toBe(400)
  expect((await POST(request({ actor: "forged" }))).status).toBe(400)
  expect((await POST(request({}))).status).toBe(400)
  expect(fs.existsSync(path.join(dir, "data/job-source-lease.sqlite"))).toBe(false)
})
it("real route records only the server actor, binds destination revision, and never unlocks/resends", async () => {
  state.user = { id: "real-operator", role: "super_admin" }
  const ledger = new DeliveryLedger(), scope = deliveryHash("weekly_report:MBC,MBI")
  const id = ledger.enqueue({ scope, destination: deliveryHash("https://destination.invalid/private-secret"), key: deliveryHash("week"), scheduledAt: 0 })
  const token = ledger.claim(id, scope, 1000)!; ledger.finish(id, token, "uncertain", 1001)
  try {
    const read = await GET(), view = await read.json()
    expect(read.status).toBe(200); expect(view.unlockAllowed).toBe(false)
    expect(JSON.stringify(view)).not.toMatch(/private-secret|fingerprint|"token"/)
    const body = { id, expectedRevision: 0, snapshot: view.deliveries[0].snapshot, destinationRevision: view.destinationRevision,
      conclusion: "human_confirmed_not_delivered", evidenceReference: "INC-123" }
    expect((await POST(request({ ...body, actor: "forged" }))).status).toBe(400)
    expect((await POST(request({ ...body, destinationRevision: "22222222-2222-4222-8222-222222222222" }))).status).toBe(409)
    expect((await POST(request(body))).status).toBe(200)
    expect((await POST(request(body))).status).toBe(409)
    expect((await (await GET()).json()).deliveries[0].audit[0].actor).toBe("real-operator")
    expect(ledger.get(id, scope)?.status).toBe("uncertain"); expect(ledger.claim(id, scope, Date.now())).toBeNull()
  } finally { ledger.close() }
})
