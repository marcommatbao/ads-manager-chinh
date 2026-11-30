import { beforeEach, expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ claim: vi.fn(), finish: vi.fn(), append: vi.fn(), update: vi.fn(), header: vi.fn(), fn: vi.fn() }))
vi.mock("../lib/jobs/source-lease", async original => ({ ...await original<typeof import("../lib/jobs/source-lease")>(), claimSourceJob: m.claim, finishSourceJob: m.finish }))
vi.mock("../lib/jobs/store", () => ({ getJobControl: () => ({ enabled: true }), appendJobRun: m.append, updateJobRun: m.update }))
vi.mock("../lib/jobs/registry", () => ({ getJobDescriptor: () => ({ requiredEnv: [], cronExpr: "30 1 * * 1" }) }))
vi.mock("next/headers", () => ({ headers: async () => ({ get: m.header }) }))
vi.mock("../lib/connect/env-satisfied", () => ({ envSatisfied: () => true }))
import { startJobRun } from "../lib/jobs/cron-guard"
import { withJobTracing } from "../lib/jobs/runner"
import { RUNNING_JOBS } from "../lib/jobs/execution-state"
beforeEach(() => { vi.clearAllMocks(); RUNNING_JOBS.clear(); m.header.mockReturnValue(null); m.claim.mockReturnValue("token"); m.append.mockResolvedValue(undefined); m.update.mockResolvedValue(undefined); m.finish.mockReturnValue(undefined) })
it("claims before history IO and fences finish before updating history", async () => {
  const guard = await startJobRun("weekly_report")
  expect(guard.blocked).toBe(false)
  expect(m.claim.mock.invocationCallOrder[0]).toBeLessThan(m.append.mock.invocationCallOrder[0])
  if (guard.blocked) return
  await guard.finish("success", "secret summary")
  expect(m.finish.mock.invocationCallOrder[0]).toBeLessThan(m.update.mock.invocationCallOrder[0])
  expect(m.update.mock.calls[0][2]).toMatchObject({ resultSummary: "Source handler success", errorSummary: null })
})
it("blocks runner before callback or history on held lease or broken store", async () => {
  m.claim.mockReturnValue(null)
  expect((await withJobTracing("measure_monitor", m.fn)) instanceof Response).toBe(true)
  expect(m.fn).not.toHaveBeenCalled(); expect(m.append).not.toHaveBeenCalled()
  m.claim.mockImplementation(() => { throw new Error("secret SQLite path") })
  const result = await withJobTracing("write_outcomes", m.fn) as Response
  expect(result.status).toBe(503)
  expect(await result.text()).not.toContain("secret")
  expect(m.fn).not.toHaveBeenCalled(); expect(m.append).not.toHaveBeenCalled()
})
it("routes both entry points through the same authority and records explicit unsuccessful outcome", async () => {
  await withJobTracing("weekly_report", async () => ({ success: false }))
  expect(m.claim).toHaveBeenCalledWith("weekly_report", expect.any(Number))
  expect(m.finish).toHaveBeenCalledWith("weekly_report", "token", "failure")
})
it("retains claim when history append fails, without executing handler", async () => {
  m.append.mockRejectedValue(new Error("secret path"))
  await expect(withJobTracing("weekly_report", m.fn)).rejects.toThrow("JOB_HISTORY_UNAVAILABLE")
  expect(m.fn).not.toHaveBeenCalled(); expect(m.finish).not.toHaveBeenCalled()
})
it("rejects late fenced finish before a false successful history update", async () => {
  const guard = await startJobRun("weekly_report")
  m.finish.mockImplementation(() => { throw new Error("SOURCE_LEASE_FINISH_REJECTED") })
  if (guard.blocked) throw new Error("expected claim")
  await expect(guard.finish("success")).rejects.toThrow("SOURCE_LEASE_FINISH_REJECTED")
  expect(m.update).not.toHaveBeenCalled()
})
it("rejects protected catch-up even when the caller also supplies a manual source", async () => {
  m.header.mockReturnValue("2026-11-23T01:30:00.000Z")
  const result = await startJobRun("weekly_report", "manual:test")
  expect(result.blocked).toBe(true)
  expect(m.claim).not.toHaveBeenCalled(); expect(m.append).not.toHaveBeenCalled()
})
it("never sends legacy provider-mutation jobs through durable source authority", async () => {
  const guard = await startJobRun("nba_engine")
  if (guard.blocked) throw new Error("expected legacy start")
  await guard.finish("success")
  expect(m.claim).not.toHaveBeenCalled(); expect(m.finish).not.toHaveBeenCalled()
})
it("normal tick, manual and catch-up resolve the same durable scheduled occurrence", async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-23T02:00:00Z"))
  try {
    await startJobRun("weekly_report", "cron")
    await startJobRun("weekly_report", "manual:admin")
    m.header.mockReturnValue("2026-11-23T01:30:00.000Z")
    await startJobRun("weekly_report", "cron")
    expect(m.claim.mock.calls.map(call => call[1])).toEqual(Array(3).fill(Date.parse("2026-11-23T01:30:00Z")))
  } finally { vi.useRealTimers() }
})
