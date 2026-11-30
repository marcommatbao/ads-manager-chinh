"use client";
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import type { MessageKey } from '@/lib/i18n/messages';
import type { DiscoveryPolicy } from '@/lib/keyword-discovery/policy';
export default function KeywordDiscoveryPolicyPanel() {
  const t = useT(); const label = (key: string) => t(`google.discovery.${key}` as MessageKey);
  const [policy, setPolicy] = useState<DiscoveryPolicy | null>(null);
  const [busy, setBusy] = useState(true); const [error, setError] = useState('');
  async function load() {
    setBusy(true); setError('');
    try { const response = await fetch('/api/settings/keyword-discovery', { cache: 'no-store' }); const result = await response.json(); if (!response.ok) { setError(response.status === 401 || response.status === 403 ? 'noPermission' : 'error'); return; } setPolicy(result.policy); }
    catch { setError('error'); } finally { setBusy(false); }
  }
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    fetch('/api/settings/keyword-discovery', { cache: 'no-store', signal: controller.signal }).then(async response => {
      const result = await response.json(); if (!active) return;
      if (!response.ok) { setError(response.status === 401 || response.status === 403 ? 'noPermission' : 'error'); return; }
      setPolicy(result.policy);
    }).catch(() => { if (active) setError('error'); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; controller.abort(); };
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!policy) return; setBusy(true); setError('');
    try {
      const response = await fetch('/api/settings/keyword-discovery', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedRevision: policy.revision, policy: { cacheMs: policy.cacheMs, retentionMs: policy.retentionMs } }) });
      const result = await response.json();
      if (!response.ok) { setError(response.status === 409 ? 'conflict' : response.status === 401 || response.status === 403 ? 'noPermission' : 'error'); return; }
      setPolicy(result.policy);
    } catch { setError('error'); } finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-3" aria-label={label('policyTitle')}>
    <h2 className="font-semibold">{label('policyTitle')}</h2><p className="text-sm text-muted-foreground">{label('retentionNote')}</p>
    {busy && <p role="status">{label('loading')}</p>}{error && <p role="alert" className="text-destructive">{label(error)}</p>}
    <Button variant="outline" disabled={busy} onClick={load}>{label('reloadHistory')}</Button>
    {policy && <form onSubmit={save} className="space-y-3"><p>{label('savedRevision')}: {policy.revision}</p>
      <label className="block text-sm">{label('cacheMinutes')}<input className="block rounded-md border border-input bg-background p-2" type="number" min={1} max={60} step={1} required disabled={busy} value={policy.cacheMs / 60000} onChange={e => setPolicy({ ...policy, cacheMs: Number(e.target.value) * 60000 })} /></label>
      <label className="block text-sm">{label('retentionDays')}<input className="block rounded-md border border-input bg-background p-2" type="number" min={1} max={365} step={1} required disabled={busy} value={policy.retentionMs / 86400000} onChange={e => setPolicy({ ...policy, retentionMs: Number(e.target.value) * 86400000 })} /></label>
      <Button type="submit" disabled={busy || !!error}>{label('savePolicy')}</Button>
    </form>}
  </section>;
}
