import { describe, expect, it, vi, afterEach } from "vitest"
import { sourceHeartbeat, reportObservations } from "../lib/reports/observation"
import { weeklyDestination, sendWeeklyNotice } from "../lib/reports/weekly-delivery"
import { deliveryHash } from "../lib/jobs/delivery-ledger"
import type { JobRunRecord } from "../lib/jobs/types"
import type { OutcomeRecord } from "../lib/writes/job"

afterEach(() => vi.unstubAllGlobals())
const now = new Date("2026-11-28T10:00:00Z")
const base = { jobId: "measure_monitor" as const, schedule: "0 * * * *", scheduling: "auto" as const, enabled: true, maxDurationMs: 60000 }
const run = (patch: Partial<JobRunRecord> = {}): JobRunRecord => ({ jobId: "measure_monitor", runId: "one", status: "success", startedAt: "2026-11-28T09:00:00Z", finishedAt: "2026-11-28T09:00:10Z", durationMs: 10000, resultSummary: "private", errorSummary: null, triggeredBy: "manual:private@example.invalid", ...patch })

describe("report monitoring evidence", () => {
  it("does not turn a schedule descriptor or a skipped/preflight run into execution evidence", () => {
    expect(sourceHeartbeat({ ...base, runs: [] }, now)).toMatchObject({ state: "never_ran", lastStartedAt: null, sourceFreshness: "not_established" })
    expect(sourceHeartbeat({ ...base, runs: [run({ status: "skipped" }), run({ status: "preflight_failed" })] }, now).state).toBe("never_ran")
  })
  it("marks overdue running and completed jobs stale without claiming scheduler/source health", () => {
    expect(sourceHeartbeat({ ...base, runs: [run({ status: "running", finishedAt: null })] }, now).state).toBe("stale")
    const view = sourceHeartbeat({ ...base, runs: [run()] }, new Date("2026-11-28T10:02:00Z"))
    expect(view.state).toBe("stale")
    expect(JSON.stringify(view)).not.toMatch(/private|example/)
    expect(sourceHeartbeat({ ...base, enabled: false, runs: [] }, now).state).toBe("disabled")
  })
  it("exports only owned, bounded legacy baseline/outcome evidence without causal claims or raw notes", () => {
    const record = { eventId: "event", days: 7, measuredAt: "2026-11-27T10:00:00Z", range: { before: { from: "2026-11-01", to: "2026-11-07" }, after: { from: "2026-11-09", to: "2026-11-15" } }, before: { cost: 100, orders: 12 }, after: { cost: 100, orders: 14 }, verdict: "chua_ro", note: "secret customer message", campaignIds: ["private-account"] } as OutcomeRecord
    const rows = reportObservations({ one: record }, [{ id: "event", company: "MBC" }], ["MBC"], "2026-11-23", "2026-11-29")
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ beforeOrders: 12, afterOrders: 14, interpretation: "observational_not_causal", confounders: "not_structured_in_legacy_record" })
    expect(JSON.stringify(rows)).not.toMatch(/secret|customer|private-account/)
    expect(reportObservations({ one: record }, [{ id: "event", company: "MBI" }], ["MBC"], "2026-11-23", "2026-11-29")).toEqual([])
    expect(reportObservations({ one: { ...record, measuredAt: "2027-01-01T00:00:00Z" } }, [{ id: "event", company: "MBC" }], ["MBC"], "2026-11-23", "2026-11-29")).toEqual([])
  })
})

describe("explicit weekly destination and sanitized notification", () => {
  const url = "https://verified.invalid/secret-webhook"
  const config = { deliveryMode: "durable" as const, version: 1, monitoringEnabled: true, outboundEnabled: true, appOrigin: "https://app.invalid", destinationRevision: "revision", destinationConnected: true, approvedCompanies: ["MBC", "MBI"], quietStart: 0, quietEnd: 0, cooldownMinutes: 60 }
  it("defaults disabled and cannot use a single-company destination or ops fallback", () => {
    expect(weeklyDestination({ ...config, outboundEnabled: false }, ["MBC", "MBI"], url)).toBeNull()
    expect(weeklyDestination({ ...config, monitoringEnabled: false }, ["MBC", "MBI"], url)).toBeNull()
    expect(weeklyDestination(config, ["MBC"], url)).toBeNull()
    expect(weeklyDestination({ ...config, approvedCompanies: ["MBC"] }, ["MBC", "MBI"], url)).toBeNull()
    expect(weeklyDestination(config, ["MBC", "MBI"], "")).toBeNull()
    expect(weeklyDestination(config, ["MBI", "MBC"], url)?.fingerprint).toBe(deliveryHash(url))
  })
  it("sends only the authenticated report link and handles 429/5xx/timeout distinctly", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal("fetch", fetcher)
    expect(await sendWeeklyNotice(url, "2026-11-16", "https://app.invalid")).toBe("delivered")
    const options = fetcher.mock.calls[0][1]
    expect(options.redirect).toBe("error")
    expect(options.signal).toBeInstanceOf(AbortSignal)
    expect(options.body).toContain("https://app.invalid/bao-cao-tuan?week=2026-11-16")
    expect(options.body).not.toMatch(/hidden|private|secret|MBC|MBI/)
    fetcher.mockResolvedValueOnce({ ok: false, status: 429 })
    expect(await sendWeeklyNotice(url, "2026-11-16", "https://app.invalid")).toBe("rejected_retryable")
    fetcher.mockResolvedValueOnce({ ok: false, status: 500 })
    expect(await sendWeeklyNotice(url, "2026-11-16", "https://app.invalid")).toBe("uncertain")
    fetcher.mockRejectedValueOnce(new Error("timeout with secret response"))
    expect(await sendWeeklyNotice(url, "2026-11-16", "https://app.invalid")).toBe("uncertain")
  })
})

it("does not copy arbitrary extra fields nested in legacy ranges", () => {
  const result = { eventId: "e", days: 7, measuredAt: "2026-11-27T00:00:00Z", verdict: "chua_ro", before: { orders: 1 }, after: { orders: 2 }, range: {
    before: { from: "2026-11-01", to: "2026-11-07", secret: "private-customer" }, after: { from: "2026-11-09", to: "2026-11-15" },
  } } as unknown as OutcomeRecord
  expect(JSON.stringify(reportObservations({ e: result }, [{ id: "e", company: "MBC" }], ["MBC"], "2026-11-23", "2026-11-29"))).not.toMatch(/secret|private-customer/)
})
