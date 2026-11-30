"use client";
import { useEffect, useRef, useState } from 'react';
import { KeywordApprovalEntry } from './KeywordApprovalEntry';
import { Download, Loader2, Search, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useIntlLocale, useT } from '@/lib/i18n/client';
import type { MessageKey } from '@/lib/i18n/messages';
import type { DiscoverySnapshot, DiscoverySession, DiscoveryHistoryItem } from '@/types/keyword-discovery';
import type { TargetList } from '@/lib/keyword-discovery/targets';

/** Legacy snapshots deliberately show unknown origins instead of reconstructing them. */
export function DiscoverySeedCounts({ counts }: { counts: DiscoverySnapshot['seedCounts'] }) {
  const t = useT();
  return <span>{t('google.discovery.userProvided')}: {counts.userProvided ?? t('google.discovery.unknown')} · {t('google.discovery.autoAdded')}: {counts.autoAdded ?? t('google.discovery.unknown')} · {t('google.discovery.totalPlanned')}: {counts.requested} · {t('google.discovery.processed')}: {counts.processed}</span>;
}

export function KeywordDiscoveryPanel({ company, from, to, campaigns }: { company: string; from: string; to: string; campaigns: { id: string; name: string }[] }) {
  // Remount on scope changes: stale results/selections never travel to a new company/range.
  return <DiscoveryForm key={`${company}:${from}:${to}`} {...{ company, from, to, campaigns }} />;
}
function DiscoveryForm({ company, from, to, campaigns }: { company: string; from: string; to: string; campaigns: { id: string; name: string }[] }) {
  const t = useT(); const locale = useIntlLocale();
  const label = (key: string) => t(`google.discovery.${key}` as MessageKey);
  const [campaignId, setCampaign] = useState(''); const [targetId, setTarget] = useState(''); const [seeds, setSeeds] = useState('');
  const [snapshot, setSnapshot] = useState<DiscoverySnapshot | null>(null); const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const [session, setSession] = useState<DiscoverySession | null>(null);
  const [history, setHistory] = useState<DiscoveryHistoryItem[]>([]);
  const [historyBusy, setHistoryBusy] = useState(true); const [historyError, setHistoryError] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  const [targets, setTargets] = useState<TargetList | null>(null);
  const [targetLoading, setTargetLoading] = useState(false);
  const [targetError, setTargetError] = useState('');
  useEffect(() => {
    if (!campaignId) return;
    const controller = new AbortController();
    let active = true;
    fetch(`/api/google/keyword-discovery/targets?${new URLSearchParams({ company, campaignId })}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!active) return;
        if (!response.ok || !result.success) { setTargetError(response.status === 401 || response.status === 403 ? 'noPermission' : response.status === 429 ? 'quota' : response.status === 404 || response.status === 422 ? 'badTarget' : 'error'); return; }
        setTargets(result.data);
      })
      .catch(() => { if (active) setTargetError('error'); })
      .finally(() => { if (active) setTargetLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [company, campaignId]);
  function clear() { generation.current++; setSession(null); setSnapshot(null); setSelected(new Set()); setError(''); setBusy(false); }
  async function analyze(e: React.FormEvent) {
    e.preventDefault(); const current = ++generation.current;
    setBusy(true); setError(''); setSession(null); setSnapshot(null); setSelected(new Set());
    try {
      const response = await fetch('/api/google/keyword-discovery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, campaignId, targetId, from, to, seeds: seeds.split('\n').map(s => s.trim()).filter(Boolean) }) });
      const result = await response.json();
      if (current !== generation.current) return;
      if (!response.ok || !result.success) { setError(response.status === 401 || response.status === 403 ? 'noPermission' : response.status === 429 ? 'quota' : response.status === 400 || response.status === 413 ? 'badInput' : response.status === 404 || response.status === 422 ? 'badTarget' : 'error'); return; }
      accept(result.session); setHistoryVersion(v => v + 1);
    } catch { if (current === generation.current) setError('error'); }
    finally { if (current === generation.current) setBusy(false); }
  }
  function accept(value: DiscoverySession) {
    setConfirmArchive(false); setSession(value); setSnapshot(value.snapshot); setSelected(new Set(value.selectedIds));
  }
  const dirty = !!session && (selected.size !== session.selectedIds.length || session.selectedIds.some(id => !selected.has(id)));
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    fetch(`/api/google/keyword-discovery?${new URLSearchParams({ company, includeArchived: String(includeArchived) })}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => { const result = await response.json(); if (!active) return; if (!response.ok || !result.success) { setHistoryError(response.status === 401 || response.status === 403 ? 'noPermission' : 'historyError'); return; } setHistory(result.data); })
      .catch(() => { if (active) setHistoryError('historyError'); })
      .finally(() => { if (active) setHistoryBusy(false); });
    return () => { active = false; controller.abort(); };
  }, [company, historyVersion, includeArchived]);
  async function reopen(id: string) {
    const current = ++generation.current; setBusy(true); setError(''); setSession(null); setSnapshot(null); setSelected(new Set());
    try {
      const response = await fetch(`/api/google/keyword-discovery/${id}?${new URLSearchParams({ company })}`, { cache: 'no-store' });
      const result = await response.json(); if (current !== generation.current) return;
      if (!response.ok || !result.success) { setError(response.status === 409 ? 'bindingChanged' : response.status === 403 || response.status === 401 ? 'noPermission' : 'error'); return; }
      accept(result.session);
    } catch { if (current === generation.current) setError('error'); }
    finally { if (current === generation.current) setBusy(false); }
  }
  async function save() {
    if (!session || session.archived) return;
    const current = ++generation.current; setBusy(true); setError('');
    try {
      const response = await fetch(`/api/google/keyword-discovery/${session.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, expectedRevision: session.revision, selectedIds: [...selected] }) });
      const result = await response.json(); if (current !== generation.current) return;
      if (!response.ok || !result.success) { setError(response.status === 409 ? 'conflict' : response.status === 401 || response.status === 403 ? 'noPermission' : 'error'); return; }
      accept(result.session); setHistoryVersion(v => v + 1);
    } catch { if (current === generation.current) setError('error'); }
    finally { if (current === generation.current) setBusy(false); }
  }
  async function archive() {
    if (!session || !confirmArchive || dirty || session.archived) return;
    const current = ++generation.current; setBusy(true); setError('');
    try {
      const response = await fetch(`/api/google/keyword-discovery/${session.id}/archive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, expectedRevision: session.revision }) });
      const result = await response.json(); if (current !== generation.current) return;
      if (!response.ok || !result.success) { setError(response.status === 409 ? 'conflict' : response.status === 401 || response.status === 403 ? 'noPermission' : 'error'); return; }
      accept(result.session); setHistoryVersion(v => v + 1);
    } catch { if (current === generation.current) setError('error'); }
    finally { if (current === generation.current) setBusy(false); }
  }
  async function download() {
    if (!session || dirty || !selected.size) return;
    const current = ++generation.current; setBusy(true); setError('');
    try {
      const response = await fetch(`/api/google/keyword-discovery/${session.id}/export?${new URLSearchParams({ company, revision: String(session.revision), format: 'csv' })}`, { cache: 'no-store' });
      if (current !== generation.current) return;
      if (!response.ok) { setError(response.status === 409 ? 'bindingChanged' : 'error'); return; }
      const blob = await response.blob(); if (current !== generation.current) return;
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `keyword-discovery-r${session.revision}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { if (current === generation.current) setError('error'); }
    finally { if (current === generation.current) setBusy(false); }
  }
  const number = (n: number | null | undefined) => n == null ? label('unknown') : n.toLocaleString(locale, { maximumFractionDigits: 2 });
  const control = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
  return <section aria-label={label('title')} className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-4">
    <h2 className="flex items-center gap-2 font-semibold"><Search className="size-4" />{label('title')}</h2>
    <p className="text-sm text-muted-foreground flex gap-2"><ShieldCheck className="size-4 shrink-0" />{label('readOnly')}</p>
    <p className="text-xs text-muted-foreground">{company} · {from} → {to}</p>
    <details><summary>{label('history')}</summary>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeArchived} onChange={e => { setHistoryBusy(true); setHistoryError(''); setIncludeArchived(e.target.checked); }} />{label('includeArchived')}</label>
      <Button type="button" variant="outline" disabled={historyBusy} onClick={() => { setHistoryBusy(true); setHistoryError(''); setHistoryVersion(v => v + 1); }}>{label('reloadHistory')}</Button>
      {historyBusy && <p role="status">{label('loading')}</p>}{historyError && <p role="alert">{label(historyError)}</p>}
      {!historyBusy && !historyError && !history.length && <p role="status">{label('historyEmpty')}</p>}
      <ul>{history.map(h => <li key={h.id}><Button className="h-auto max-w-full whitespace-normal break-words text-left" type="button" variant="outline" disabled={busy} onClick={() => reopen(h.id)}>{label('reopen')} · {h.campaignId}/{h.targetId} · {h.from} → {h.to} · {h.readAt} · r{h.revision}{h.stale ? ` · ${label('stale')}` : ''}{h.archived ? ` · ${label('archived')}` : h.archiveDue ? ` · ${label('archiveDue')}` : ''}</Button></li>)}</ul>
    </details>
    <form onSubmit={analyze} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm space-y-1">{label('campaign')}<select required value={campaignId} onChange={e => { clear(); setCampaign(e.target.value); setTarget(''); setTargets(null); setTargetError(''); setTargetLoading(Boolean(e.target.value)); }} className={control}><option value="">{label('choose')}</option>{campaigns.map(c => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}</select></label>
      <label className="text-sm space-y-1">{label('target')}<select required value={targetId} disabled={targetLoading || !targets?.targets.length} aria-busy={targetLoading} onChange={e => { clear(); setTarget(e.target.value); }} className={control}><option value="">{label('chooseTarget')}</option>{targets?.targets.map(target => <option key={target.id} value={target.id}>{target.name} ({label(`targetStatus.${target.status}`)}) · {target.id}</option>)}</select></label>
      <div className="sm:col-span-2 text-sm" aria-live="polite">
        {targetLoading && <p role="status">{label('targetsLoading')}</p>}
        {targetError && <p role="alert" className="text-destructive">{label(targetError)}</p>}
        {targets && <><p className="text-xs text-muted-foreground">{label('targetsCheckedAt')}: {targets.checkedAt}</p>{!targets.targets.length && <p role="status">{label('targetsEmpty')}</p>}{targets.partial && <p role="status">{label('targetsPartial')}</p>}</>}
      </div>
      <label className="text-sm space-y-1 sm:col-span-2">{label('seeds')}<textarea value={seeds} onChange={e => { clear(); setSeeds(e.target.value); }} className={control} rows={3} /></label>
      <Button disabled={busy || targetLoading || !campaignId || !targetId} type="submit">{busy && <Loader2 className="size-4 animate-spin" />}{label(busy ? 'loading' : 'analyze')}</Button>
    </form>
    {error && <p role="alert" className="text-sm text-destructive">{label(error)}</p>}
    {snapshot && <>
      {session && <p role="status" className="text-sm">{label('savedRevision')}: {session.revision} · {snapshot.context.company} / {snapshot.context.customerId} · {snapshot.input.from} → {snapshot.input.to} {session.stale || clock >= Date.parse(session.expiresAt) ? ` · ${label('stale')}` : ''}</p>}
      {session && <Button type="button" variant="outline" disabled={busy} onClick={() => reopen(session.id)}>{label('reopen')}</Button>}
      <Button type="button" disabled={busy || !dirty || !!session?.archived} onClick={save}>{label('saveSelection')}</Button>
      {session?.archived ? <p role="status">{label('archived')}</p> : session && <div className="space-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmArchive} disabled={busy || dirty} onChange={e => setConfirmArchive(e.target.checked)} />{label('confirmArchive')}</label><Button variant="outline" type="button" disabled={busy || dirty || !confirmArchive} onClick={archive}>{label('archive')}</Button></div>}
      {dirty && <p role="status">{label('unsaved')}</p>}
      <p className="text-sm">{snapshot.context.campaignName} ({snapshot.context.campaignStatus}) → {snapshot.context.targetName} ({snapshot.context.targetStatus}) · {snapshot.context.currency ?? label('unknown')} · {snapshot.context.timezone ?? label('unknown')} · {snapshot.readAt}</p>
      <p className="text-xs text-muted-foreground">{label('targeting')}: {snapshot.context.locations.join(', ') || label('unknown')} / {snapshot.context.languages.join(', ') || label('unknown')} / {snapshot.context.network ?? label('unknown')} · <DiscoverySeedCounts counts={snapshot.seedCounts} /></p>
      {snapshot.partial && <p role="status" className="text-sm text-muted-foreground">{label('partial')}</p>}
      <details className="text-xs"><summary className="cursor-pointer">{label('evidence')}</summary><ul className="space-y-1 mt-2">{Object.entries(snapshot.sources).map(([key, source]) => <li key={key}>{label(`source.${key}`)}: {label(`quality.${source.quality}`)} · {source.readAt} · {source.reasons.map(reason => label(`reason.${reason}`)).join('; ')}</li>)}</ul><p className="mt-2">{label('limitations')}</p></details>
      <Button variant="outline" type="button" disabled={busy || dirty || !session || !selected.size} onClick={download}><Download className="size-4" />{label('export')} ({selected.size})</Button>
      <KeywordApprovalEntry company={company} sessionId={session?.id} revision={session?.revision} savedIds={session?.selectedIds ?? []} selectedIds={[...selected]} hidden={busy || !!session?.archived || session?.executionEligible === false || !!session?.stale || (!!session && clock >= Date.parse(session.expiresAt))} />
      {!snapshot.candidates.length ? <p role="status">{label('empty')}</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><caption className="text-left text-xs text-muted-foreground py-2">{label('metricsNote')}</caption><thead><tr>{['select', 'keyword', 'state', 'sources', 'observed', 'historical'].map(k => <th key={k} scope="col" className="p-2 text-left">{label(k)}</th>)}</tr></thead><tbody>{snapshot.candidates.map(c => <tr key={c.id} className="border-t border-border">
        <td className="p-2"><input type="checkbox" disabled={busy || !!session?.archived} aria-label={`${label('select')} ${c.text}`} checked={selected.has(c.id)} onChange={e => setSelected(prev => { const next = new Set(prev); if (e.target.checked) next.add(c.id); else next.delete(c.id); return next; })} /></td>
        <td className="p-2 min-w-40">{c.text}<div className="text-xs text-muted-foreground">EXACT</div></td><td className="p-2">{label(`state.${c.state}`)}<details className="mt-1 text-xs"><summary>{label('reasons')}</summary>{c.reasons.map((r, i) => <p key={i}>{label(`reason.${r}`)}</p>)}</details></td><td className="p-2">{c.sources.map(s => label(`source.${s}`)).join(', ')}</td>
        <td className="p-2 text-right whitespace-nowrap">{number(c.observed?.clicks)} / {number(c.observed?.conversions)} / {number(c.observed?.cost)}</td><td className="p-2 text-right whitespace-nowrap">{number(c.historical?.avgMonthlySearches)} / {number(c.historical?.bidLow)}–{number(c.historical?.bidHigh)}<div className="text-xs">{c.historical?.competition ?? label('unknown')}</div>{!!c.historical?.closeVariants.length && <div className="text-xs">{label('variants')}: {c.historical.closeVariants.join(', ')}</div>}</td>
      </tr>)}</tbody></table></div>}
    </>}
  </section>;
}
