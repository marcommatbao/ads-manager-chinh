"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

type ConfigRecord = { revision: number; atMs: number; actorRef: string; config: { enabled: boolean; killed: boolean; [key: string]: unknown } };
type Inspection = {
  config: ConfigRecord | null;
  selectedConfig: ConfigRecord | null; configs: ConfigRecord[]; nextConfigBeforeRevision: number | null; nextCursor: string | null;
  evidence: { configRevision: number; state: "active" | "expired" | "disabled" | "killed" | "scheduled" | "superseded"; inspectedAtMs: number; firstDueAtMs: number; endExclusiveMs: number; expectedOccurrences: number; claimedOccurrences: number; successfulReadObservations: number; readFailed: number; unresolvedClaims: number; missedOccurrences: number } | null;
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
  const [revision, setRevision] = useState<number | undefined>();
  const [configs, setConfigs] = useState<ConfigRecord[]>([]);
  const [editor, setEditor] = useState(emptyConfig);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [technical, setTechnical] = useState("");

  async function request(operation: "initialize" | "inspect" | "configure", options: { configRevision?: number; cursor?: string; configBeforeRevision?: number } = {}) {
    setBusy(true); setError(""); setNotice(""); setTechnical("");
    try {
      let config: unknown;
      if (operation === "configure") {
        try { config = JSON.parse(editor); }
        catch { setError(t("settings.shadow.invalidJson")); return; }
      }
      const command = operation === "initialize" ? { operation, confirmation: "FIRST_USE_PERSISTENT_VOLUME" }
        : operation === "configure" ? { operation, expectedRevision: record?.revision ?? 0, config }
        : { operation, ...options };
      const response = await fetch("/api/settings/scheduled-shadow", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store", body: JSON.stringify(command),
      });
      const body = await response.json();
      setTechnical(JSON.stringify(body, null, 2));
      if (!response.ok) {
        setReady(false); setInspection(null); setConfigs([]);
        setError(t(response.status === 403 || response.status === 401 ? "settings.shadow.forbidden"
          : response.status === 409 ? "settings.shadow.conflict" : "settings.shadow.error"));
        return;
      }
      if (body.readiness) {
        setReady(false); setRecord(null); setInspection(null); setConfigs([]);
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
        if (operation === "inspect") {
          setRevision(options.configRevision);
          setConfigs(previous => [...previous, ...body.configs.filter((c: ConfigRecord) => !previous.some(p => p.revision === c.revision))]);
          setInspection(previous => options.cursor && previous ? { ...body, history: [...previous.history, ...body.history] } : body);
        } else { setInspection(null); setConfigs([]); setRevision(undefined); }
        setNotice(t(operation === "configure" ? "settings.shadow.saved" : "settings.shadow.loaded"));
      }
    } catch {
      setReady(false); setInspection(null); setConfigs([]); setError(t("settings.shadow.error"));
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
      <label className="block">{t("settings.shadow.selectRevision")}<select className="ml-2 max-w-full rounded border bg-background p-2" disabled={busy} value={revision ?? ""} onChange={e => request("inspect", { configRevision: e.target.value ? Number(e.target.value) : undefined })}>
        <option value="">{t("settings.shadow.currentSelection")}</option>
        {configs.map(c => <option key={c.revision} value={c.revision}>{c.revision} · {new Date(c.atMs).toISOString()}</option>)}
      </select></label>
      {inspection.nextConfigBeforeRevision !== null && <Button className={buttonClass} variant="outline" disabled={busy} onClick={() => request("inspect", { configRevision: revision, configBeforeRevision: inspection.nextConfigBeforeRevision! })}>{t("settings.shadow.olderConfigs")}</Button>}
      {inspection.selectedConfig && <p>{t("settings.shadow.configState", { revision: inspection.selectedConfig.revision, enabled: String(inspection.selectedConfig.config.enabled), killed: String(inspection.selectedConfig.config.killed) })}</p>}
      {inspection.evidence ? <div className="space-y-1">
        <p>{t("settings.shadow.window", { revision: inspection.evidence.configRevision, state: t(`settings.shadow.state.${inspection.evidence.state}`), start: new Date(inspection.evidence.firstDueAtMs).toISOString(), end: new Date(inspection.evidence.endExclusiveMs).toISOString(), now: new Date(inspection.evidence.inspectedAtMs).toISOString() })}</p>
        <p>{t("settings.shadow.expected", { count: inspection.evidence.expectedOccurrences })}</p>
        <p>{t("settings.shadow.claimed", { count: inspection.evidence.claimedOccurrences })}</p>
        <p>{t("settings.shadow.reads", { count: inspection.evidence.successfulReadObservations })}</p>
        <p>{t("settings.shadow.failed", { count: inspection.evidence.readFailed })}</p>
        <p>{t("settings.shadow.unresolved", { count: inspection.evidence.unresolvedClaims })}</p>
        <p>{t("settings.shadow.windowMissed", { count: inspection.evidence.missedOccurrences })}</p>
        {inspection.evidence.claimedOccurrences === 0 && <p>{t("settings.shadow.noWindowEvidence")}</p>}
      </div> : <p>{t("settings.shadow.noConfigEvidence")}</p>}
      <p>{t("settings.shadow.uncertain", { count: inspection.uncertainOrInFlight })}</p>
      <p className="text-xs text-muted-foreground">{t("settings.shadow.evidence")}</p>
      <h4 className="font-medium">{t("settings.shadow.history", { shown: inspection.history.length, total: inspection.totalClaims, limit: inspection.historyLimit })}</h4>
      {inspection.history.length === 0 ? <p>{t("settings.shadow.noHistory")}</p> : <ul className="space-y-2">{inspection.history.map(row => <li key={row.key} className="break-words rounded border p-2 text-xs">
        <p>{t("settings.shadow.claim", { revision: row.configRevision, time: new Date(row.dueAtMs).toISOString() })}</p>
        <p>{row.observation ? row.observation.status : t("settings.shadow.pending")}</p>
        {row.observation && <p>{row.observation.reasons.join(", ")}</p>}
      </li>)}</ul>}
      {inspection.nextCursor && <Button className={buttonClass} variant="outline" disabled={busy} onClick={() => request("inspect", { configRevision: revision, cursor: inspection.nextCursor! })}>{t("settings.shadow.olderClaims")}</Button>}
    </div>}
    {technical && <details><summary className="cursor-pointer text-sm">{t("settings.shadow.details")}</summary><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">{technical}</pre></details>}
  </section>;
}
