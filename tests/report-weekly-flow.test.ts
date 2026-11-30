import { afterEach, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
const sends = vi.hoisted(() => ({ legacy: vi.fn(), durable: vi.fn() }))
vi.mock("@/lib/teams-alert", () => ({ sendTeamsAlert: sends.legacy }))
vi.mock("@/lib/reports/weekly-delivery", () => ({ deliverWeeklyNotice: sends.durable }))
const roots: string[] = []
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); roots.splice(0).forEach(r => rmSync(r, { recursive: true, force: true })) })
it("runWeeklyReport saves before legacy send, dedupes attempts and never falls back from durable", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "weekly-flow-")); roots.push(root)
  vi.spyOn(process, "cwd").mockReturnValue(root)
  vi.resetModules()
  const { runWeeklyReport, readWeeklyHistory } = await import("../lib/reports/weekly")
  const { MonitoringSettings } = await import("../lib/settings/report-monitoring")
  const input = { weekKey: "2026-11-16", from: "2026-11-16", to: "2026-11-22", label: "week", weeks: [], numbersCheck: null, leadFlows: [], writes: [], outcomes: { tot: 0, xau: 0, khong_doi: 0, chua_ro: 0, bad: [] }, inbox: null, experiments: [], realOrders: [], errors: [] }
  sends.legacy.mockImplementation(async () => {
    expect(readWeeklyHistory()[input.weekKey].sent?.error).toBe("legacy_attempt_uncertain")
    return { sent: true }
  })
  const gather = async () => input
  await runWeeklyReport(new Date("2026-11-23T01:30:00Z"), {}, gather)
  await runWeeklyReport(new Date("2026-11-23T01:30:00Z"), {}, gather)
  expect(sends.legacy).toHaveBeenCalledTimes(1)
  expect(sends.durable).not.toHaveBeenCalled()
  const store = new MonitoringSettings(root, () => "")
  store.update({ ...store.read(), deliveryMode: "durable" }, "admin"); store.close()
  input.weekKey = "2026-11-23"
  sends.durable.mockImplementation(async () => {
    expect(readWeeklyHistory()[input.weekKey]).toBeDefined()
    return { mode: "log_only", status: "not_configured", scheduledAt: 1, startedAt: null, deliveredAt: null, attempts: 0, nextAttemptAt: null }
  })
  await runWeeklyReport(new Date("2026-11-30T01:30:00Z"), {}, gather)
  expect(sends.durable).toHaveBeenCalledTimes(1)
  expect(sends.legacy).toHaveBeenCalledTimes(1)
  input.weekKey = "2026-11-30"
  await runWeeklyReport(new Date(), { send: false }, gather)
  expect(sends.durable).toHaveBeenCalledTimes(1)
})
