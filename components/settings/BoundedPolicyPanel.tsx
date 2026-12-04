"use client";
import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import type { BoundedDraftRecord, ShadowObservation } from "@/lib/automation/bounded-policy-store";

export default function BoundedPolicyPanel() {
  const t = useT();
  const [records, setRecords] = useState<BoundedDraftRecord[] | null>(null);
  const [policyId, setPolicyId] = useState("");
  const [revision, setRevision] = useState("0");
  const [policy, setPolicy] = useState("");
  const [candidate, setCandidate] = useState("");
  const [history, setHistory] = useState<ShadowObservation[] | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [nonce, setNonce] = useState("");
  const [busy, setBusy] = useState(false);
  const [firstUseConfirmed, setFirstUseConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [notice, setNotice] = useState("");
  const [storeReady, setStoreReady] = useState(false);
  const [closeBinding, setCloseBinding] = useState<string | null>(null);
  const [closeConfirmed, setCloseConfirmed] = useState(false);
  const selected = records?.find(record => record.policyId === policyId);
  const revoked = selected?.lifecycle === "revoked";
  const binding = JSON.stringify([policyId, revision]);
  function clearConfirmation() { setCloseBinding(null); setCloseConfirmed(false); }
  function prepareRevision() {
    clearConfirmation();
    try {
      const value = JSON.parse(policy);
      if (!value || typeof value !== "object" || Array.isArray(value) || !Number.isSafeInteger(Number(revision)) || Number(revision) < 0 || !Number.isSafeInteger(Number(revision) + 1)) throw new Error("INVALID_REVISION");
      setPolicy(JSON.stringify({ ...value, revision: String(Number(revision) + 1) }, null, 2));
      setError("");
    } catch { setError(t("settings.bounded.invalidJson")); }
  }
  async function request(operation: "initialize" | "inspect" | "save" | "archive" | "evaluate" | "history", offset = 0) {
    if ((operation === "save" || operation === "archive" || operation === "evaluate") && revoked) return;
    if (operation === "archive" && (closeBinding !== binding || !closeConfirmed || !selected || selected.revision !== Number(revision))) return;
    clearConfirmation();
    setBusy(true); setError(""); setResult(""); setNotice("");
    try {
      const command = operation === "initialize" ? { operation, confirmation: "FIRST_USE_PERSISTENT_VOLUME" }
        : operation === "inspect" ? { operation }
        : operation === "history" ? { operation, policyId, offset, limit: 20 }
        : { operation, policyId, expectedRevision: Number(revision),
          ...(operation === "save" ? { policy: JSON.parse(policy) } : {}),
          ...(operation === "evaluate" ? { candidate: JSON.parse(candidate), nonce: nonce || (() => { const value = crypto.randomUUID(); setNonce(value); return value; })() } : {}) };
      const response = await fetch("/api/settings/bounded-policy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
      const body = await response.json();
      if (!response.ok) throw new Error(`${response.status}: ${body.error === "SHADOW_MIGRATION_REQUIRED" ? t("settings.bounded.migration") : body.error}`);
      if (operation === "history") { setHistory(previous => offset ? [...(previous ?? []), ...body.records] : body.records); setNextOffset(body.nextOffset); }
      if (operation === "evaluate") { setHistory(null); setNextOffset(null); }
      if (operation === "inspect") {
        setRecords(body.records); setStoreReady(true);
        const current = body.records.find((record: BoundedDraftRecord) => record.policyId === policyId);
        if (current) { setRevision(String(current.revision)); setPolicy(JSON.stringify(current.policy, null, 2)); }
        setNotice(t("settings.bounded.loaded", { count: body.records.length }));
      }
      if (operation === "initialize") {
        setRecords([]); setStoreReady(true); setFirstUseConfirmed(false);
        setNotice(t("settings.bounded.initialized"));
      }
      setResult(JSON.stringify(body, null, 2));
      if (body.record) {
        setRecords(previous => [...(previous ?? []).filter(record => record.policyId !== body.record.policyId), body.record]);
        setNotice(t(operation === "archive" ? "settings.bounded.closed" : "settings.bounded.saved", { id: body.record.policyId, revision: body.record.revision }));
        setNonce(""); setHistory(null); setNextOffset(null); setRevision(String(body.record.revision)); setPolicy(JSON.stringify(body.record.policy, null, 2)); }
    } catch (e) { setError(e instanceof Error ? e.message : t("settings.bounded.error")); }
    finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
    <h3 className="font-semibold">{t("settings.bounded.title")}</h3>
    <p className="text-sm text-slate-600">{t("settings.bounded.description")}</p>
    <p className="text-sm font-medium">{t("settings.bounded.disabled")}</p>
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => request("inspect")}>{t("settings.bounded.inspect")}</Button>
      <Button disabled={busy || !firstUseConfirmed || storeReady} onClick={() => request("initialize")}>{t("settings.bounded.initialize")}</Button>
    </div>
    <label className="flex gap-2 text-xs text-slate-500"><input type="checkbox" checked={firstUseConfirmed} disabled={busy} onChange={e => setFirstUseConfirmed(e.target.checked)} />{t("settings.bounded.firstUse")}</label>
    {busy && <p role="status">{t("settings.bounded.loading")}</p>}
    {notice && <p role="status" className="rounded border border-green-200 bg-green-50 p-3 text-sm text-green-900">{notice}</p>}
    {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800 break-words">{error}</p>}
    {records === null ? <p>{t("settings.bounded.notLoaded")}</p> : records.length === 0 ? <p>{t("settings.bounded.empty")}</p> :
      <ul>{records.map(r => <li key={r.policyId}><button className="underline" disabled={busy} onClick={() => { clearConfirmation(); setNotice(""); setHistory(null); setNextOffset(null); setNonce(""); setPolicyId(r.policyId); setRevision(String(r.revision)); setPolicy(JSON.stringify(r.policy, null, 2)); setResult(""); }}>{r.policyId} · {r.revision} · {r.lifecycle} · {r.policy.mode}</button></li>)}</ul>}
    <label className="block text-sm">{t("settings.bounded.id")}<input className="block w-full rounded border p-2" value={policyId} onChange={e => { clearConfirmation(); setNotice(""); setPolicyId(e.target.value); setRevision(String(records?.find(record => record.policyId === e.target.value)?.revision ?? 0)); setHistory(null); setNextOffset(null); setNonce(""); }} disabled={busy} /></label>
    <label className="block text-sm">{t("settings.bounded.revision")}<input className="block w-full rounded border p-2" type="number" min="0" step="1" value={revision} onChange={e => { clearConfirmation(); setRevision(e.target.value); setNonce(""); }} disabled={busy} /></label>
    <label className="block text-sm">{t("settings.bounded.json")}<textarea className="block min-h-48 w-full rounded border p-2 font-mono text-xs" value={policy} onChange={e => { clearConfirmation(); setPolicy(e.target.value); }} disabled={busy} /></label>
    <p className="text-xs text-slate-600">{t("settings.bounded.revisionHelp", { revision: Number(revision) + 1 })}</p>
    {revoked && <p role="status">{t("settings.bounded.revoked")}</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy || revoked || !policy} onClick={prepareRevision}>{t("settings.bounded.prepareRevision")}</Button>
      <Button disabled={busy || revoked || !policyId || !policy} onClick={() => request("save")}>{t("settings.bounded.save")}</Button>
    </div>
    <details key={binding} onToggle={e => { if (!e.currentTarget.open) clearConfirmation(); }}>
      <summary className="cursor-pointer text-sm">{t("settings.bounded.archive")}</summary>
      <p className="text-sm">{t("settings.bounded.closeWarning")}</p>
      <p className="break-all font-mono text-sm">{policyId} · {revision}</p>
      <label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy || revoked || !selected || selected.revision !== Number(revision)} checked={closeBinding === binding && closeConfirmed} onChange={e => { setCloseBinding(binding); setCloseConfirmed(e.target.checked); }} />{t("settings.bounded.closeConfirm", { id: policyId, revision })}</label>
      <Button disabled={busy || revoked || !selected || selected.revision !== Number(revision) || closeBinding !== binding || !closeConfirmed} onClick={() => request("archive")}>{t("settings.bounded.archive")}</Button>
    </details>
    <label className="block text-sm">{t("settings.bounded.candidate")}<textarea className="block min-h-24 w-full rounded border p-2 font-mono text-xs" value={candidate} onChange={e => { setCandidate(e.target.value); setNonce(""); }} disabled={busy} /></label>
    <Button disabled={busy || revoked || !candidate || !policyId || Number(revision) < 1} onClick={() => request("evaluate")}>{t("settings.bounded.evaluate")}</Button>
    <p className="text-xs text-slate-600">{t("settings.bounded.uncertain")}</p>
    {nonce && <p className="break-all font-mono text-xs">Nonce: {nonce}</p>}
    <Button disabled={busy || !nonce} onClick={() => setNonce("")}>{t("settings.bounded.newObservation")}</Button>
    <div className="space-y-2 border-t pt-3">
      <h4 className="font-medium">{t("settings.bounded.history")}</h4>
      <Button disabled={busy || !policyId} onClick={() => request("history")}>{t("settings.bounded.loadHistory")}</Button>
      {history === null ? <p>{t("settings.bounded.historyNotLoaded")}</p> : history.length === 0 ? <p>{t("settings.bounded.historyEmpty")}</p> :
        <ul className="space-y-2">{history.map(row => <li className="break-words rounded border p-2 text-xs" key={row.eventId}>
          <p>{row.status === "read_failed" ? t("settings.bounded.readError") : t("settings.bounded.blocked")} · {row.policyId} · {row.revision}</p>
          <p>{t("settings.bounded.readAt")}: {new Date(row.readCompletedAtMs).toISOString()}</p>
          <p>{t("settings.bounded.sourceUnknown")}</p>
          <p>{row.companyId} · {row.accountId} · {row.campaignId}</p>
          <p>{row.currentValue ?? "?"} {row.currency ?? "?"} → {row.proposedValue} {row.policyCurrency} · {t("settings.bounded.scale")}: {row.moneyScale}</p>
          <p>{row.reasons.join(", ")}</p>
        </li>)}</ul>}
      {nextOffset !== null && <Button disabled={busy} onClick={() => request("history", nextOffset)}>{t("settings.bounded.moreHistory")}</Button>}
    </div>
    {result && <details><summary className="cursor-pointer text-sm">{t("settings.bounded.responseDetails")}</summary><pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-3 text-xs">{result}</pre></details>}
  </section>;
}
