import { isSafeWebhookUrl } from "@/lib/settings/webhook-url"
import { readMonitoringConfig, adsDestination, monitoringQuiet, safeAppOrigin, type MonitoringConfig } from "@/lib/settings/report-monitoring"
import { DeliveryLedger, deliveryHash, deliverClaimed, type DeliveryRecord, type SendOutcome } from "@/lib/jobs/delivery-ledger"

export interface WeeklyDeliveryView {
  mode: "log_only" | "verified_channel"
  status: DeliveryRecord["status"] | "not_configured" | "quiet_hours"
  scheduledAt: number; startedAt: number | null; deliveredAt: number | null
  attempts: number; nextAttemptAt: number | null
}

/** Weekly report contains both legacy companies, so it can only bind to a channel
 * explicitly approved for BOTH. No fallback to ops, first channel, or one company.
 * URL and its verified fingerprint never enter a persisted report or response.
 */
export function weeklyDestination(config: MonitoringConfig, companies: readonly string[], url: string): { url: string; fingerprint: string } | null {
  if (config.deliveryMode !== "durable" || !safeAppOrigin(config.appOrigin) || !config.monitoringEnabled || !config.outboundEnabled || !config.destinationConnected) return null
  if ([...companies].sort().join(",") !== "MBC,MBI" || [...config.approvedCompanies].sort().join(",") !== "MBC,MBI") return null
  if (!isSafeWebhookUrl(url)) return null
  try { const parsed = new URL(url); if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) return null } catch { return null }
  return { url, fingerprint: deliveryHash(url) }
}

/** Only a generic authenticated page link goes outbound: no report metrics, PII,
 * errors, provider data or cross-company facts. All existing page/API auth applies.
 */
export async function sendWeeklyNotice(url: string, week: string, base: string): Promise<SendOutcome> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return "rejected_permanent"
  let origin: string
  try {
    const parsed = new URL(base)
    if (!safeAppOrigin(base)) return "rejected_permanent"
    origin = parsed.origin
  } catch { return "rejected_permanent" }
  try {
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `Báo cáo tuần Ads đã sẵn sàng. Đăng nhập để xem: ${origin}/bao-cao-tuan?week=${week}` }),
    })
    // Only explicit throttling rejection is retryable. A server error may occur
    // after accepting the message; do not blindly duplicate on 5xx/network timeout.
    if (response.ok) return "delivered"
    if (response.status === 429) return "rejected_retryable"
    return response.status >= 500 || response.status === 408 ? "uncertain" : "rejected_permanent"
  } catch { return "uncertain" }
}

export async function deliverWeeklyNotice(week: string, companies: readonly string[], scheduledAt: number): Promise<WeeklyDeliveryView> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) throw new Error("WEEKLY_DELIVERY_WEEK_INVALID")
  const config = readMonitoringConfig()
  const binding = weeklyDestination(config, companies, adsDestination())
  if (!binding) return { mode: "log_only", status: "not_configured", scheduledAt, startedAt: null, deliveredAt: null, attempts: 0, nextAttemptAt: null }
  if (monitoringQuiet(config, Date.now())) return { mode: "log_only", status: "quiet_hours", scheduledAt, startedAt: null, deliveredAt: null, attempts: 0, nextAttemptAt: null }
  const ledger = new DeliveryLedger()
  try {
    const scope = deliveryHash("weekly_report:MBC,MBI")
    const id = ledger.enqueue({ key: deliveryHash(`weekly_report:${week}`), scope, destination: binding.fingerprint, scheduledAt })
    const row = await deliverClaimed(ledger, id, scope, async () => {
      const latest = readMonitoringConfig()
      if (monitoringQuiet(latest, Date.now()) || latest.version !== config.version || latest.destinationRevision !== config.destinationRevision || weeklyDestination(latest, companies, adsDestination())?.fingerprint !== binding.fingerprint) return "rejected_permanent"
      return sendWeeklyNotice(binding.url, week, latest.appOrigin)
    }, Date.now, config.cooldownMinutes * 60000)
    if (!row) throw new Error("WEEKLY_DELIVERY_MISSING")
    return { mode: "verified_channel", status: row.status, scheduledAt: row.scheduledAt, startedAt: row.startedAt,
      deliveredAt: row.deliveredAt, attempts: row.attempts, nextAttemptAt: row.nextAttemptAt }
  } finally { ledger.close() }
}
