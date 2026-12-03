"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

type ConfigRecord = { revision: number; atMs: number; actorRef: string; config: { enabled: boolean; killed: boolean; [key: string]: unknown } };
type Inspection = {
  config: ConfigRecord | null;
  history: { key: string; configRevision: number; dueAtMs: number; observation: { status: string; reasons: string[] } | null }[];
  totalClaims: number; historyLimit: number; historyTruncated: boolean;
  missedScope: string; heartbeatAtMs: number | null; missedOccurrences: number;
  uncertainOrInFlight: number; executionAllowed: false; coverageAccepted: false;
};
const emptyConfig = JSON.stringify({ enabled: false, killed: true, intervalMinutes: null, startsAtMs: null, endsAtMs: null, maxReadsPerRun: null, targets: [] }, null, 2);

export default function ScheduledShadowPanel() {
  const t = useT();
  const [confirmed, setConfirmed] = useState(false);
  const [ready, setReady] = useState(false);
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const [record, setRecord] = useState<ConfigRecord | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [editor, setEditor] = useState(emptyConfig);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [technical, setTechnical] = useState("");

  async function request(operation: "initialize" | "inspect" | "configure") {
    setBusy(true); setError(""); setNotice(""); setTechnical("");
    try {
      let config: unknown;
      if (operation === "configure") {
        try { config = JSON.parse(editor); }
        catch { setError(t("settings.shadow.invalidJson")); return; }
      }
      const command = operation === "initialize" ? { operation, confirmation: "FIRST_USE_PERSISTENT_VOLUME" }
        : operation === "configure" ? { operation, expectedRevision: record?.revision ?? 0, config }
        : { operation };
      const response = await fetch("/api/settings/scheduled-shadow", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store", body: JSON.stringify(command),
      });
      const body = await response.json();
      setTechnical(JSON.stringify(body, null, 2));
      if (!response.ok) {
        setReady(false); setInspection(null);
        setError(t(response.status === 403 || response.status === 401 ? "settings.shadow.forbidden"
          : response.status === 409 ? "settings.shadow.conflict" : "settings.shadow.error"));
        return;
      }
      if (body.readiness) {
        setReady(false); setRecord(null); setInspection(null);
        setRecoveryRequired(body.readiness !== "not_provisioned");
        setNotice(t(body.readiness === "not_provisioned" ? "settings.shadow.notProvisioned" : "settings.shadow.storageMissing"));
        return;
      }
      setReady(true);
      if (operation === "initialize") {
        setConfirmed(false); setRecord(null); setInspection(null); setEditor(emptyConfig);
        setNotice(t("settings.shadow.initialized"));
      } else {
        setRecord(body.config);
        setEditor(body.config ? JSON.stringify(body.config.config, null, 2) : emptyConfig);
        setInspection(operation === "inspect" ? body : null);
        setNotice(t(operation === "configure" ? "settings.shadow.saved" : "settings.shadow.loaded"));
      }
    } catch {
      setReady(false); setInspection(null); setError(t("settings.shadow.error"));
    } finally { setBusy(false); }
  }

  const buttonClass = "h-auto min-h-9 max-w-full whitespace-normal text-left";
  return <section aria-labelledby="scheduled-shadow-title" className="min-w-0 space-y-3 rounded-2xl border border-border bg-background p-4 sm:p-5">
    <h3 id="scheduled-shadow-title" className="font-semibold">{t("settings.shadow.title")}</h3>
    <p className="text-sm text-muted-foreground">{t("settings.shadow.description")}</p>
    <p className="text-sm font-medium">{t("settings.shadow.execution")}</p>
    <p className="text-sm">{t("settings.shadow.jobGate")}</p>
    <div className="flex flex-wrap gap-2">
      <Button className={buttonClass} disabled={busy} onClick={() => request("inspect")}>{t("settings.shadow.inspect")}</Button>
      <Button className={buttonClass} variant="outline" disabled={busy || !confirmed || ready || recoveryRequired} onClick={() => request("initialize")}>{t("settings.shadow.initialize")}</Button>
    </div>
    <label className="flex items-start gap-2 text-sm"><input className="mt-1 shrink-0" type="checkbox" checked={confirmed} disabled={busy || ready} onChange={e => setConfirmed(e.target.checked)} />{t("settings.shadow.firstUse")}</label>
    <p className="text-xs text-muted-foreground">{t("settings.shadow.separateStores")}</p>
    <div aria-live="polite" aria-busy={busy}>
      {busy && <p role="status">{t("settings.shadow.loading")}</p>}
      {notice && <p role="status" className="break-words rounded border p-2 text-sm">{notice}</p>}
      {error && <p role="alert" className="break-words rounded border border-destructive p-2 text-sm text-destructive">{error}</p>}
      {!ready && !error && <p className="text-sm">{t("settings.shadow.notLoaded")}</p>}
      {ready && <p className="text-sm">{record ? t("settings.shadow.configState", { revision: record.revision, enabled: String(record.config.enabled), killed: String(record.config.killed) }) : t("settings.shadow.empty")}</p>}
    </div>
    <label className="block text-sm">{t("settings.shadow.revision")}<input className="mt-1 block w-full rounded border border-input bg-muted p-2" readOnly value={ready ? record?.revision ?? 0 : ""} /></label>
    <label className="block text-sm">{t("settings.shadow.editor")}<textarea className="mt-1 block min-h-64 w-full min-w-0 rounded border border-input bg-background p-2 font-mono text-xs" spellCheck={false} disabled={busy || !ready} value={editor} onChange={e => setEditor(e.target.value)} /></label>
    <p className="text-xs text-muted-foreground">{t("settings.shadow.fields")}</p>
    <p className="text-xs text-muted-foreground">{t("settings.shadow.targets")}</p>
    <Button className={buttonClass} disabled={busy || !ready || !editor.trim()} onClick={() => request("configure")}>{t("settings.shadow.save")}</Button>
    <p className="text-xs text-muted-foreground">{t("settings.shadow.activation")}</p>
    {inspection && <div className="space-y-2 border-t pt-3 text-sm">
      <h4 className="font-medium">{t("settings.shadow.diagnostics")}</h4>
      <p>{t("settings.shadow.heartbeat")}: {inspection.heartbeatAtMs === null ? t("settings.shadow.none") : new Date(inspection.heartbeatAtMs).toISOString()}</p>
      <p>{t("settings.shadow.missed", { count: inspection.missedOccurrences })}</p>
      <p>{t("settings.shadow.uncertain", { count: inspection.uncertainOrInFlight })}</p>
      <p className="text-xs text-muted-foreground">{t("settings.shadow.evidence")}</p>
      <h4 className="font-medium">{t("settings.shadow.history", { shown: inspection.history.length, total: inspection.totalClaims, limit: inspection.historyLimit })}</h4>
      {inspection.historyTruncated && <p>{t("settings.shadow.truncated")}</p>}
      {inspection.history.length === 0 ? <p>{t("settings.shadow.noHistory")}</p> : <ul className="space-y-2">{inspection.history.map(row => <li key={row.key} className="break-words rounded border p-2 text-xs">
        <p>{t("settings.shadow.claim", { revision: row.configRevision, time: new Date(row.dueAtMs).toISOString() })}</p>
        <p>{row.observation ? row.observation.status : t("settings.shadow.pending")}</p>
        {row.observation && <p>{row.observation.reasons.join(", ")}</p>}
      </li>)}</ul>}
    </div>}
    {technical && <details><summary className="cursor-pointer text-sm">{t("settings.shadow.details")}</summary><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">{technical}</pre></details>}
  </section>;
}
