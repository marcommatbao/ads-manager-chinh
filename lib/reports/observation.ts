import type { JobRunRecord, JobId } from "@/lib/jobs/types"
import { nextScheduledAt } from "@/lib/jobs/tick"

export interface SourceHeartbeat {
  jobId: JobId; schedule: string; scheduling: "auto" | "manual_only"; enabled: boolean
  lastStartedAt: string | null; lastFinishedAt: string | null; lastSuccessAt: string | null
  nextScheduledAt: string | null; state: "disabled" | "never_ran" | "stale" | "recorded_running" | "recorded"
  /** Job history is execution evidence, never a delivery receipt or source freshness proof. */
  sourceFreshness: "not_established"
}

/** No actor, resultSummary or errorSummary escapes this management read model. */
export function sourceHeartbeat(input: { jobId: JobId; schedule: string; scheduling: SourceHeartbeat["scheduling"]; enabled: boolean; runs: JobRunRecord[]; maxDurationMs: number }, now: Date): SourceHeartbeat {
  const instant = (s: string | null | undefined) => s && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : null
  const runs = input.runs.filter(r => !["skipped", "preflight_failed"].includes(r.status) && Number.isFinite(Date.parse(r.startedAt)) && Date.parse(r.startedAt) <= now.getTime())
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const last = runs[0]
  const next = last && input.scheduling === "auto" ? nextScheduledAt(input.schedule, new Date(last.startedAt)) : null
  const overdue = last && (last.status === "running"
    ? now.getTime() > Date.parse(last.startedAt) + input.maxDurationMs
    : next !== null && now.getTime() > next.getTime() + input.maxDurationMs)
  return {
    jobId: input.jobId, schedule: input.schedule, scheduling: input.scheduling, enabled: input.enabled,
    lastStartedAt: instant(last?.startedAt), lastFinishedAt: instant(last?.finishedAt),
    lastSuccessAt: instant(runs.find(r => r.status === "success")?.finishedAt),
    nextScheduledAt: input.scheduling === "auto" ? nextScheduledAt(input.schedule, now)?.toISOString() ?? null : null,
    state: !input.enabled ? "disabled" : !last ? "never_ran" : overdue ? "stale" : last.status === "running" ? "recorded_running" : "recorded",
    sourceFreshness: "not_established",
  }
}

export async function readReportMonitoring(now = new Date()): Promise<SourceHeartbeat[]> {
  const { getJobHistory, getJobControl } = await import("@/lib/jobs/store")
  const { getJobDescriptor } = await import("@/lib/jobs/registry")
  return (["measure_monitor", "write_outcomes", "weekly_report"] as const).map(jobId => {
    const d = getJobDescriptor(jobId)
    return sourceHeartbeat({ jobId, schedule: d.cronExpr, scheduling: d.schedulingStatus, enabled: getJobControl(jobId).enabled,
      runs: getJobHistory(jobId, 50), maxDurationMs: d.maxDurationSec * 1000 }, now)
  })
}

export interface ReportObservation {
  company: string; checkpointDays: 7 | 14; measuredAt: string
  baselineRange: { from: string; to: string }; observationRange: { from: string; to: string }
  beforeOrders: number; afterOrders: number
  assessment: "tot" | "xau" | "khong_doi" | "chua_ro"
  interpretation: "observational_not_causal"
  confounders: "not_structured_in_legacy_record"
}

/** Reuse recorded legacy 7/14-day outcomes, never remeasure or invent P4 3/7 evidence.
 * Require a company-owned feed event, finite counts and valid historical ranges.
 * Raw note/label/campaign identifiers are deliberately excluded from management data.
 */
export function reportObservations(
  outcomes: Record<string, import("@/lib/writes/job").OutcomeRecord>,
  events: readonly { id: string; company: string }[], companies: readonly string[], from: string, to: string,
): ReportObservation[] {
  const owned = new Map(events.filter(e => companies.includes(e.company)).map(e => [e.id, e.company]))
  const date = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
  return Object.values(outcomes).flatMap(r => {
    const company = owned.get(r.eventId)
    if (!company || "skipped" in r || !Number.isFinite(Date.parse(r.measuredAt)) || ![7, 14].includes(r.days)) return []
    const measuredDay = new Date(Date.parse(r.measuredAt) + 7 * 3600000).toISOString().slice(0, 10)
    if (measuredDay < from || measuredDay > to || !["tot", "xau", "khong_doi", "chua_ro"].includes(r.verdict)) return []
    const b = r.range?.before, a = r.range?.after
    if (!b || !a || ![b.from, b.to, a.from, a.to].every(date) || b.from > b.to || b.to >= a.from || a.from > a.to || a.to > measuredDay) return []
    if (![r.before.orders, r.after.orders].every(n => Number.isFinite(n) && n >= 0)) return []
    return [{ company, checkpointDays: r.days, measuredAt: new Date(r.measuredAt).toISOString(),
      baselineRange: { from: b.from, to: b.to }, observationRange: { from: a.from, to: a.to }, beforeOrders: r.before.orders, afterOrders: r.after.orders,
      assessment: r.verdict, interpretation: "observational_not_causal" as const, confounders: "not_structured_in_legacy_record" as const }]
  }).sort((a, b) => b.measuredAt.localeCompare(a.measuredAt)).slice(0, 50)
}
