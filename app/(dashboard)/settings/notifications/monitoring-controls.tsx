"use client"
import { useT } from "@/lib/i18n/client"
import { useEffect, useState, type FormEvent } from "react"
import type { MessageKey } from "@/lib/i18n/messages"
import type { MonitoringConfig } from "@/lib/settings/report-monitoring"
import { Button } from "@/components/ui/button"

export function MonitoringControls() {
  const t = useT()
  const [config, setConfig] = useState<MonitoringConfig | null>(null)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  async function load() { setMessage(""); setBusy(true); setConfig(null); await fetch("/api/settings/notifications", { cache: "no-store" }).then(async r => {
    if (!r.ok) throw new Error((r.status === 401 || r.status === 403) ? t("settings.monitoring.v1") : t("settings.monitoring.v2"))
    setConfig(await r.json())
  }).catch(e => setMessage(e.message)).finally(() => setBusy(false)) }
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch("/api/settings/notifications", { cache: "no-store", signal: controller.signal }).then(async r => {
      if (!r.ok) throw new Error((r.status === 401 || r.status === 403) ? t("settings.monitoring.v1") : t("settings.monitoring.v2"));
      const value = await r.json(); if (active) setConfig(value);
    }).catch(e => { if (active) setMessage(e.message); });
    return () => { active = false; controller.abort(); };
  }, [t]);
  async function save() {
    setBusy(true); setMessage("")
    try {
      const response = await fetch("/api/settings/notifications", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config) })
      if (response.status === 401 || response.status === 403) { setConfig(null); throw new Error(t("settings.monitoring.v1")) }
      if (response.status === 409) { setConfig(null); throw new Error(t("settings.monitoring.v3")) }
      if (!response.ok) throw new Error(t("settings.monitoring.v4"))
      setConfig(await response.json()); setMessage(t("settings.monitoring.v5"))
    } catch (e) { setMessage(e instanceof Error ? e.message : t("settings.monitoring.v6")) }
    finally { setBusy(false) }
  }
  return <section className="space-y-4 rounded-xl border bg-card p-5" aria-label={t("settings.monitoring.v0")}>
    <h2 className="text-lg font-semibold">{t("settings.monitoring.v0")}</h2>
    <p className="text-sm text-muted-foreground">{t("settings.monitoring.v7")}</p>
    {!config && !message && <p role="status">{t("settings.monitoring.v8")}</p>}
    {config && <div className="space-y-3">
      <label className="flex gap-2"><input type="checkbox" checked={config.monitoringEnabled} onChange={e => setConfig({ ...config, monitoringEnabled: e.target.checked, outboundEnabled: e.target.checked && config.outboundEnabled })} />{t("settings.monitoring.v9")}</label>
      <label className="flex gap-2"><input type="checkbox" checked={config.deliveryMode === "durable"} onChange={e => setConfig({ ...config, deliveryMode: e.target.checked ? "durable" : "legacy", outboundEnabled: false })} />{t("settings.monitoring.mode")}</label>
      <p className="text-sm">{t("settings.monitoring.destination", { state: config.destinationConnected ? t("settings.monitoring.v10") : t("settings.monitoring.v11") })}</p>
      <label className="flex gap-2"><input type="checkbox" checked={config.approvedCompanies.length === 2} onChange={e => setConfig({ ...config, approvedCompanies: e.target.checked ? ["MBC", "MBI"] : [], outboundEnabled: false })} />{t("settings.monitoring.v12")}</label>
      <label className="block">{t("settings.monitoring.v13")}<input className="mt-1 block w-full rounded border p-2" type="url" placeholder="https://ads.example.com" value={config.appOrigin} onChange={e => setConfig({ ...config, appOrigin: e.target.value })} /></label>
      <label className="flex gap-2"><input type="checkbox" checked={config.outboundEnabled} onChange={e => setConfig({ ...config, outboundEnabled: e.target.checked })} />{t("settings.monitoring.v14")}</label>
      <div className="flex flex-wrap gap-4">{(["quietStart", "quietEnd", "cooldownMinutes"] as const).map(key => <label key={key}>{({ quietStart: t("settings.monitoring.v15"), quietEnd: t("settings.monitoring.v16"), cooldownMinutes: t("settings.monitoring.v17") })[key]}<input className="mt-1 block w-28 rounded border p-2" type="number" min={key === "cooldownMinutes" ? 1 : 0} max={key === "cooldownMinutes" ? 10080 : 23} value={config[key]} onChange={e => setConfig({ ...config, [key]: Number(e.target.value) })} /></label>)}</div>
      <p className="text-xs text-muted-foreground">{t("settings.monitoring.hint", { version: config.version })}</p>
      <Button disabled={busy} onClick={save}>{busy ? t("settings.monitoring.v18") : t("settings.monitoring.v19")}</Button>
    </div>}
    {!config && message && <Button disabled={busy} onClick={load}>{t("settings.monitoring.reload")}</Button>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>
}

interface ReconciliationView {
  destinationRevision: string
  deliveries: { id: string; status: string; scheduledAt: number; snapshot: string; attempts: number;
    audit: { revision: number; actor: string; recordedAt: number; conclusion: string; evidenceReference: string }[] }[]
  sources: { job: string; lease: { status: string; evidence: string; started: number; scheduledAt: number | null } | null }[]
}
export function ReconciliationControls() {
  const t = useT()
  const [data, setData] = useState<ReconciliationView | null>(null)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  async function load() {
    setBusy(true); setData(null); setMessage("")
    try {
      const response = await fetch("/api/settings/notifications/reconciliation", { cache: "no-store" })
      if (!response.ok) throw new Error()
      setData(await response.json())
    } catch { setMessage(t("settings.reconciliation.unavailable")) }
    finally { setBusy(false) }
  }
  async function record(event: FormEvent<HTMLFormElement>, row: ReconciliationView["deliveries"][number]) {
    event.preventDefault(); if (!data) return
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true); setMessage("")
    try {
      const response = await fetch("/api/settings/notifications/reconciliation", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, expectedRevision: row.audit.length, snapshot: row.snapshot,
          destinationRevision: data.destinationRevision, conclusion: fields.get("conclusion"), evidenceReference: fields.get("evidenceReference") }) })
      if (!response.ok) { setData(null); throw new Error() }
      await load(); setMessage(t("settings.reconciliation.saved"))
    } catch { setMessage(t("settings.reconciliation.saveFailed")) }
    finally { setBusy(false) }
  }
  const statusLabels: Record<string, MessageKey> = {
    running: "settings.reconciliation.running", uncertain: "settings.reconciliation.uncertain",
    success: "settings.reconciliation.success", failure: "settings.reconciliation.failure",
    pending: "settings.reconciliation.pending", sending: "settings.reconciliation.sending",
    retry: "settings.reconciliation.retry", delivered: "settings.reconciliation.delivered", failed: "settings.reconciliation.failed",
    human_confirmed_delivered: "settings.reconciliation.human_confirmed_delivered",
    human_confirmed_not_delivered: "settings.reconciliation.human_confirmed_not_delivered",
  }
  const status = (value: string) => t(statusLabels[value] ?? "settings.reconciliation.empty")
  return <section id="reconciliation" className="space-y-4 rounded-xl border bg-card p-5" aria-label={t("settings.reconciliation.title")}>
    <h2 className="text-lg font-semibold">{t("settings.reconciliation.title")}</h2>
    <p className="text-sm text-muted-foreground">{t("settings.reconciliation.boundary")}</p>
    <Button disabled={busy} onClick={load}>{t("settings.reconciliation.load")}</Button>
    <p className="text-sm">{t("settings.reconciliation.blocker")}</p>
    {data && <>
      <h3 className="font-medium">{t("settings.reconciliation.sources")}</h3>
      <ul className="space-y-2">{data.sources.map(source => <li key={source.job}>{source.job}: {source.lease ? status(source.lease.status) : t("settings.reconciliation.empty")}
        {source.lease?.scheduledAt === null && <p className="text-sm text-amber-700">{t("settings.reconciliation.migrationBlocked")}</p>}
        {source.lease && <time className="ml-2" dateTime={new Date(source.lease.started).toISOString()}>{new Date(source.lease.started).toLocaleString()}</time>}</li>)}</ul>
      <h3 className="font-medium">{t("settings.reconciliation.deliveries")}</h3>
      {!data.deliveries.length && <p>{t("settings.reconciliation.empty")}</p>}
      {data.deliveries.map(row => <article key={row.id} className="space-y-3 rounded border p-3">
        <p>{new Date(row.scheduledAt).toLocaleString()} · {status(row.status)} · {t("settings.reconciliation.attempts", { count: row.attempts })}</p>
        <ul className="break-words text-sm">{row.audit.map(audit => <li key={audit.revision}>#{audit.revision} · {status(audit.conclusion)} · {audit.actor} · {new Date(audit.recordedAt).toLocaleString()} · {audit.evidenceReference}</li>)}</ul>
        {row.status === "uncertain" && <form className="space-y-3" onSubmit={event => record(event, row)}>
          <label className="block">{t("settings.reconciliation.conclusion")}<select name="conclusion" className="mt-1 block w-full rounded border bg-background p-2" defaultValue="" required>
            <option value="" disabled>{t("settings.reconciliation.select")}</option>
            <option value="human_confirmed_delivered">{t("settings.reconciliation.human_confirmed_delivered")}</option>
            <option value="human_confirmed_not_delivered">{t("settings.reconciliation.human_confirmed_not_delivered")}</option>
          </select></label>
          <label className="block">{t("settings.reconciliation.evidence")}<input name="evidenceReference" required minLength={3} maxLength={120} pattern={String.raw`[A-Za-z0-9][A-Za-z0-9_.:\-]{2,119}`} className="mt-1 block w-full rounded border bg-background p-2" /></label>
          <Button type="submit" disabled={busy}>{t("settings.reconciliation.record")}</Button>
        </form>}
      </article>)}
    </>}
    {message && <p role="status">{message}</p>}
  </section>
}
