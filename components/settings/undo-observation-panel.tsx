"use client"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useT } from "@/lib/i18n/client"
const states = ["empty", "forbidden", "error", "migration_required", "uncertain", "desired_state_observed", "different_state_observed", "scope_unverified", "read_failed"] as const
type PanelState = typeof states[number]
export function UndoObservationPanel() {
  const t = useT()
  const [id, setId] = useState("")
  const [revision, setRevision] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<PanelState>("empty")
  async function run(observe: boolean) {
    setBusy(true)
    try {
      const response = await fetch(`/api/settings/claude/undo-observation${observe ? "" : `?proposalId=${encodeURIComponent(id)}`}`, {
        cache: "no-store", ...(observe ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ proposalId: id, expectedRevision: revision }) } : {}),
      })
      const data = await response.json()
      if (!response.ok) { setRevision(null); setState([401, 403].includes(response.status) ? "forbidden" : "error"); return }
      setRevision(data.readiness === "ready" ? data.revision : null)
      const next = data.readiness === "migration_required" ? "migration_required" : data.outcome ?? data.observations?.at(-1)?.outcome ?? "uncertain"
      setState(states.includes(next) ? next as PanelState : "error")
    } catch { setRevision(null); setState("error") } finally { setBusy(false) }
  }
  return <section className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground">
    <h3 className="font-semibold">{t("settings.undo.title")}</h3>
    <p className="text-sm text-muted-foreground">{t("settings.undo.description")}</p>
    <label className="block text-sm" htmlFor="undo-proposal">{t("settings.undo.proposal")}</label>
    <Input id="undo-proposal" value={id} maxLength={100} disabled={busy} onChange={e => { setId(e.target.value); setRevision(null); setState("empty") }} />
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={busy || !id} onClick={() => void run(false)}>{t("settings.undo.inspect")}</Button>
      <Button disabled={busy || revision === null} onClick={() => void run(true)}>{t("settings.undo.observe")}</Button>
    </div>
    <p role="status" aria-live="polite" className="text-sm">{t(`settings.undo.${busy ? "loading" : state}`)}</p>
  </section>
}
