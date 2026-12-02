"use client"
// Cài đặt → Kết nối Claude (MCP) — task #7142. Tạo / thu hồi khoá MCP, hướng dẫn nối Claude Code / Desktop,
// Super Admin chỉnh công tắc ghi + hạn mức. Khoá thô chỉ hiện một lần sau khi tạo.
import { UndoObservationPanel } from "@/components/settings/undo-observation-panel"
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { useIntlLocale, useT } from "@/lib/i18n/client"

interface KeyRow { id: string; name: string; mode: "read" | "write"; createdAt: string; lastUsedAt?: string; revokedAt?: string; userEmail: string; mine: boolean; writesToday: number }
interface Settings { writesEnabled: boolean; maxWritesPerDay: number; newCampaignMaxDailyBudget: number }
interface Data { keys: KeyRow[]; settings: Settings; isSuperAdmin: boolean; canWrite: boolean; endpoint: string }

export default function ClaudeSettingsPage() {
  const t = useT()
  const loc = useIntlLocale()
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [mode, setMode] = useState<"read" | "write">("read")
  const [busy, setBusy] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [diagnostic, setDiagnostic] = useState<{ serverVersion: string; manifest: { toolCount: number; discoveryPresent: Record<string, boolean>; schemaDescriptions?: Record<string, string | null> } } | null>(null)
  const [diagnosticBusy, setDiagnosticBusy] = useState(false)
  const [diagnosticError, setDiagnosticError] = useState(false)
  async function diagnose() {
    setDiagnosticBusy(true); setDiagnosticError(false); setDiagnostic(null)
    try {
      const response = await fetch("/api/settings/claude/diagnostics", { cache: "no-store" })
      if (!response.ok) throw new Error()
      setDiagnostic(await response.json())
    } catch { setDiagnosticError(true) } finally { setDiagnosticBusy(false) }
  }
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback((signal?: AbortSignal) => {
    return fetch("/api/mcp-keys", { cache: "no-store", signal })
      .then(async r => {
        const d = await r.json().catch(() => null)
        if (signal?.aborted) return
        if (!r.ok || !d?.success) { setErr(d?.error ?? t("settings.claude.loadFail")); return }
        setErr(null); setData(d); setSettings(d.settings)
      })
      .catch(() => { if (!signal?.aborted) setErr(t("settings.claude.loadFail")) })
  }, [t])
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort() }, [load])

  const endpoint = data?.endpoint || "/api/mcp";
  const codeCmd = secret ? `claude mcp add --transport http adscommand ${endpoint} --header "Authorization: Bearer ${secret}"` : ""
  const desktopCfg = secret ? JSON.stringify({ mcpServers: { adscommand: { command: "npx", args: ["-y", "mcp-remote", endpoint, "--header", `Authorization: Bearer ${secret}`] } } }, null, 2) : ""
  const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString(loc) : t("settings.claude.never"))

  async function create() {
    setBusy(true); setErr(null); setSecret(null)
    try {
      const r = await fetch("/api/mcp-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mode }) })
      const d = await r.json()
      if (!r.ok || !d.success) throw new Error(d.error ?? `HTTP ${r.status}`)
      setSecret(d.secret); setName(""); await load()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  async function revoke(k: KeyRow) {
    if (!confirm(t("settings.claude.revokeConfirm", { name: k.name }))) return
    const r = await fetch(`/api/mcp-keys?id=${encodeURIComponent(k.id)}`, { method: "DELETE" })
    if (!r.ok) setErr((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`)
    await load()
  }

  async function saveSettings() {
    if (!settings) return
    setMsg(null)
    const r = await fetch("/api/mcp-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || !d.success) { setErr(d.error ?? `HTTP ${r.status}`); return }
    setSettings(d.settings); setMsg(t("settings.claude.saved"))
  }

  const copy = async (text: string, id: string) => { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(null), 1500) }

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-800">{t("settings.claude.title")}</h2>
        <p className="mt-1 text-sm text-slate-600">{t("settings.claude.intro")}</p>
      </div>

      {err && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <span>{err}</span>
          {!data && <Button variant="outline" size="sm" onClick={() => { setErr(null); void load() }}>{t("settings.claude.retry")}</Button>}
        </div>
      )}
      {!data && !err && <p className="text-sm text-slate-500" aria-live="polite">{t("settings.claude.loading")}</p>}

      {data && (
        <div className={`rounded-xl border p-3 text-sm ${data.settings.writesEnabled ? "border-amber-200 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
          {data.settings.writesEnabled ? t("settings.claude.writesOnBanner") : t("settings.claude.writesOffBanner")}
        </div>
      )}

      {data?.isSuperAdmin && <UndoObservationPanel />}

      {data?.isSuperAdmin && <section className="space-y-2 rounded-xl border border-slate-200 p-4 text-sm">
        <Button variant="outline" disabled={!data || diagnosticBusy} onClick={diagnose}>{t(diagnosticBusy ? "settings.claude.diagnostics.busy" : "settings.claude.diagnostics.button")}</Button>
        <p className="text-slate-600">{t("settings.claude.diagnostics.note")}</p>
        <div aria-live="polite">
          {diagnosticError && <p role="alert">{t("settings.claude.diagnostics.error")}</p>}
          {diagnostic && <>
            <p>{t("settings.claude.diagnostics.result", { count: diagnostic.manifest.toolCount, version: diagnostic.serverVersion })}</p>
            <p>{t("settings.claude.diagnostics.missing")}: {Object.entries(diagnostic.manifest.discoveryPresent).filter(([, present]) => !present).map(([name]) => name).join(", ") || t("settings.claude.diagnostics.none")}</p>
            {diagnostic.manifest.schemaDescriptions && <dl className="space-y-1 break-words">{Object.entries(diagnostic.manifest.schemaDescriptions).map(([name, description]) => <div key={name}><dt className="font-medium">{name}</dt><dd>{description ?? "—"}</dd></div>)}</dl>}
          </>}
        </div>
      </section>}

      <section className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
        <h3 className="font-medium text-slate-800">{t("settings.claude.web.title")}</h3>
        <p className="text-sm text-slate-600">{t("settings.claude.web.body")}</p>
        <div className="flex items-center gap-2">
          <code className="flex-1 overflow-x-auto whitespace-nowrap rounded border border-slate-200 bg-white px-2 py-1 text-xs">{endpoint}</code>
          <Button variant="outline" onClick={() => copy(endpoint, "url")}>{copied === "url" ? t("settings.claude.copied") : t("settings.claude.web.copyUrl")}</Button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 p-4">
        <h3 className="font-medium text-slate-800">{t("settings.claude.create")}</h3>
        <div className="flex flex-wrap items-end gap-3">
          <Input className="max-w-xs" aria-label={t("settings.claude.name")} placeholder={t("settings.claude.name")} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <label className="text-sm text-slate-600">
            <span className="mr-2">{t("settings.claude.mode")}</span>
            <select className="rounded-md border border-slate-200 px-2 py-1.5" value={mode} onChange={(e) => setMode(e.target.value as "read" | "write")}>
              <option value="read">{t("settings.claude.modeRead")}</option>
              <option value="write" disabled={!data?.canWrite}>{t("settings.claude.modeWrite")}</option>
            </select>
          </label>
          <Button disabled={busy || !data} onClick={create}>{busy ? t("settings.claude.creating") : t("settings.claude.create")}</Button>
        </div>
        <p className="text-xs text-slate-600">{mode === "write" ? t("settings.claude.modeHelp.write") : t("settings.claude.modeHelp.read")}</p>
        {data && !data.canWrite && <p className="text-xs text-slate-500">{t("settings.claude.writeNotAllowed")}</p>}

        {secret && (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
            <p className="font-semibold text-amber-800">{t("settings.claude.secretTitle")}</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 overflow-x-auto whitespace-nowrap rounded bg-white px-2 py-1 text-xs">{secret}</code>
              <Button variant="outline" onClick={() => copy(secret, "secret")}>{copied === "secret" ? t("settings.claude.copied") : t("settings.claude.copy")}</Button>
            </div>
            <p className="text-slate-700">{t("settings.claude.howCode")}</p>
            <div className="flex items-start gap-2">
              <pre className="flex-1 overflow-x-auto rounded bg-slate-900 p-2 text-xs text-slate-100">{codeCmd}</pre>
              <Button variant="outline" onClick={() => copy(codeCmd, "code")}>{copied === "code" ? t("settings.claude.copied") : t("settings.claude.copy")}</Button>
            </div>
            <p className="text-slate-700">{t("settings.claude.howDesktop")}</p>
            <div className="flex items-start gap-2">
              <pre className="flex-1 overflow-x-auto rounded bg-slate-900 p-2 text-xs text-slate-100">{desktopCfg}</pre>
              <Button variant="outline" onClick={() => copy(desktopCfg, "desktop")}>{copied === "desktop" ? t("settings.claude.copied") : t("settings.claude.copy")}</Button>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 p-4">
        <h3 className="font-medium text-slate-800">{t("settings.claude.keys")}</h3>
        {!data ? null : data.keys.length === 0 ? (
          <p className="text-sm text-slate-500">{t("settings.claude.none")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-1 pr-3">{t("settings.claude.colName")}</th>
                  <th className="py-1 pr-3">{t("settings.claude.colMode")}</th>
                  {data.isSuperAdmin && <th className="py-1 pr-3">{t("settings.claude.colUser")}</th>}
                  <th className="py-1 pr-3">{t("settings.claude.colCreated")}</th>
                  <th className="py-1 pr-3">{t("settings.claude.colLastUsed")}</th>
                  <th className="py-1 pr-3">{t("settings.claude.colWrites")}</th>
                  <th><span className="sr-only">{t("settings.claude.revoke")}</span></th>
                </tr>
              </thead>
              <tbody>
                {data.keys.map((k) => (
                  <tr key={k.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-3 font-medium text-slate-800">{k.name}</td>
                    <td className="py-1.5 pr-3"><Badge variant="outline">{k.mode === "write" ? t("settings.claude.modeWrite") : t("settings.claude.modeRead")}</Badge></td>
                    {data.isSuperAdmin && <td className="py-1.5 pr-3 text-slate-600">{k.userEmail}</td>}
                    <td className="py-1.5 pr-3 text-slate-600">{fmt(k.createdAt)}</td>
                    <td className="py-1.5 pr-3 text-slate-600">{fmt(k.lastUsedAt)}</td>
                    <td className="py-1.5 pr-3 text-slate-600">{k.writesToday}</td>
                    <td className="py-1.5 text-right">
                      {k.revokedAt ? <span className="text-xs text-slate-400">{t("settings.claude.revoked")}</span>
                        : <Button variant="outline" className="text-red-600" aria-label={`${t("settings.claude.revoke")}: ${k.name}`} onClick={() => revoke(k)}>{t("settings.claude.revoke")}</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {data?.isSuperAdmin && settings && (
        <section className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm">
          <h3 className="font-medium text-slate-800">{t("settings.claude.adminTitle")}</h3>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.writesEnabled} onChange={(e) => setSettings({ ...settings, writesEnabled: e.target.checked })} />
            {t("settings.claude.writesEnabled")}
          </label>
          <label className="flex flex-wrap items-center gap-2">
            <span className="w-80">{t("settings.claude.maxWrites")}</span>
            <Input type="number" className="w-28" min={0} max={200} value={settings.maxWritesPerDay} onChange={(e) => setSettings({ ...settings, maxWritesPerDay: Number(e.target.value) })} />
          </label>
          <label className="flex flex-wrap items-center gap-2">
            <span className="w-80">{t("settings.claude.maxNewBudget")}</span>
            <Input type="number" className="w-40" min={1} value={settings.newCampaignMaxDailyBudget} onChange={(e) => setSettings({ ...settings, newCampaignMaxDailyBudget: Number(e.target.value) })} />
          </label>
          <p className="text-xs text-slate-500">{t("settings.claude.limitsNote")}</p>
          <div className="flex items-center gap-3">
            <Button onClick={saveSettings}>{t("common.save")}</Button>
            {msg && <span className="text-xs text-green-700">{msg}</span>}
          </div>
        </section>
      )}
    </div>
  )
}
