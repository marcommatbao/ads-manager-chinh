import { afterEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
const identity = vi.hoisted(() => ({ user: null as null | { role: string; id: string; email: string; mustChangePassword?: boolean } }))
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => identity.user }))
import { GET, PUT } from "../app/api/settings/notifications/route"
import { MonitoringSettings } from "../lib/settings/report-monitoring"
import { deliverWeeklyNotice } from "../lib/reports/weekly-delivery"

const roots: string[] = []
function root() { const r = mkdtempSync(path.join(tmpdir(), "r3-settings-")); roots.push(r); return r }
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); roots.splice(0).forEach(r => rmSync(r, { recursive: true, force: true })); identity.user = null })
const put = (body: unknown) => PUT(new Request("https://app.invalid/api/settings/notifications", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }))

describe("real route → temporary durable settings", () => {
  it("enforces authentication and super-admin server-side before store access", async () => {
    expect((await GET()).status).toBe(401)
    expect((await put({})).status).toBe(401)
    identity.user = { id: "viewer", role: "viewer", email: "viewer@example.invalid" }
    expect((await GET()).status).toBe(403)
    expect((await put({})).status).toBe(403)
  })
  it("persists flags, rejects stale versions, invalidates approval on destination drift without leaking secrets", async () => {
    vi.spyOn(process, "cwd").mockReturnValue(root())
    vi.stubEnv("TEAMS_WEBHOOK_ADS", "https://teams.example.com/secret-one")
    identity.user = { id: "admin", role: "super_admin", email: "admin@example.invalid" }
    const initial = await (await GET()).json()
    expect(initial).toMatchObject({ monitoringEnabled: false, outboundEnabled: false, approvedCompanies: [] })
    expect(JSON.stringify(initial)).not.toMatch(/secret-one|destinationHash|fingerprint/)
    expect((await put({ ...initial, outboundEnabled: true })).status).toBe(400)
    expect((await put({ ...initial, appOrigin: "http://localhost", monitoringEnabled: true })).status).toBe(400)
    const updated = await put({ ...initial, monitoringEnabled: true, deliveryMode: "durable", outboundEnabled: true, approvedCompanies: ["MBI", "MBC"], appOrigin: "https://ads.example.com" })
    expect(updated.status).toBe(200)
    expect((await (await GET()).json()).outboundEnabled).toBe(true)
    expect((await put(initial)).status).toBe(409)
    const beforeDrift = await updated.json()
    vi.stubEnv("TEAMS_WEBHOOK_ADS", "https://teams.example.com/secret-two")
    expect((await put(beforeDrift)).status).toBe(409)
    const drifted = await (await GET()).json()
    expect(drifted).toMatchObject({ outboundEnabled: false, approvedCompanies: [] })
    expect(drifted.destinationRevision).not.toBe(beforeDrift.destinationRevision)
    expect(JSON.stringify(drifted)).not.toMatch(/secret-two|destinationHash|fingerprint/)
  })
})

it("weekly delivery defaults log-only, monitoring alone cannot send, quiet hours suppress approved outbound", async () => {
  vi.spyOn(process, "cwd").mockReturnValue(root())
  vi.stubEnv("TEAMS_WEBHOOK_ADS", "https://teams.example.com/secret")
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher)
  expect(await deliverWeeklyNotice("2026-11-16", ["MBC", "MBI"], Date.now())).toMatchObject({ mode: "log_only", status: "not_configured" })
  let store = new MonitoringSettings()
  const first = store.read()
  store.update({ ...first, monitoringEnabled: true }); store.close()
  expect(await deliverWeeklyNotice("2026-11-16", ["MBC", "MBI"], Date.now())).toMatchObject({ status: "not_configured" })
  store = new MonitoringSettings()
  const vnHour = new Date(Date.now() + 7 * 3600000).getUTCHours()
  store.update({ ...store.read(), deliveryMode: "durable", outboundEnabled: true, approvedCompanies: ["MBC", "MBI"], appOrigin: "https://ads.example.com", quietStart: vnHour, quietEnd: (vnHour + 1) % 24 }); store.close()
  expect(await deliverWeeklyNotice("2026-11-16", ["MBC", "MBI"], Date.now())).toMatchObject({ status: "quiet_hours" })
  expect(fetcher).not.toHaveBeenCalled()
})

it("atomically applies cooldown across distinct weekly messages while retaining delivered evidence", async () => {
  const { DeliveryLedger, deliveryHash } = await import("../lib/jobs/delivery-ledger")
  const ledger = new DeliveryLedger(path.join(root(), "cooldown.sqlite"))
  try {
    const scope = deliveryHash("weekly:MBC,MBI"), destination = deliveryHash("private destination")
    const first = ledger.enqueue({ key: deliveryHash("week-one"), scope, destination, scheduledAt: 1000 })
    const second = ledger.enqueue({ key: deliveryHash("week-two"), scope, destination, scheduledAt: 1000 })
    const token = ledger.claim(first, scope, 2000, 60000)
    expect(token).toBeTruthy()
    expect(ledger.claim(second, scope, 2001, 60000)).toBeNull()
    ledger.finish(first, token!, "delivered", 2002)
    expect(ledger.get(first, scope)?.status).toBe("delivered")
    expect(ledger.claim(second, scope, 62001, 60000)).toBeTruthy()
    expect(ledger.get(first, scope)?.status).toBe("delivered")
  } finally { ledger.close() }
})

 it("denies password-change sessions and rejects extra client fields", async () => {
  vi.spyOn(process, "cwd").mockReturnValue(root())
  identity.user = { id: "admin", role: "super_admin", email: "admin@example.invalid", mustChangePassword: true }
  expect((await GET()).status).toBe(403)
  expect((await put({})).status).toBe(403)
  identity.user.mustChangePassword = false
  const config = await (await GET()).json()
  expect((await put({ ...config, surprise: true })).status).toBe(400)
  expect((await put({ ...config, updatedBy: "spoof" })).status).toBe(200)
  expect(await (await GET()).json()).toMatchObject({ updatedBy: "admin" })
 })

 it.each(["{", "null", "[]", '{"version":-1}', '{"version":1,"secret":"private"}'])("corrupt persisted JSON fails closed without overwriting: %s", async value => {
  const { DatabaseSync } = await import("node:sqlite")
  const r = root(); vi.spyOn(process, "cwd").mockReturnValue(r)
  const store = new MonitoringSettings(); store.read(); store.close()
  const db = new DatabaseSync(path.join(r, "data/report-monitoring.sqlite"))
  try {
    db.prepare("UPDATE config SET value=?").run(value)
    identity.user = { id: "admin", role: "super_admin", email: "admin@example.invalid" }
    const response = await GET()
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: "CONFIG_UNAVAILABLE" })
    expect((await put({})).status).toBe(400)
    expect(db.prepare("SELECT value FROM config").get()).toEqual({ value })
  } finally { db.close() }
 })
