'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import type { MessageKey } from '@/lib/i18n/messages';
import type { Policy, Target } from '@/lib/supervised-keywords/model';
import { useKeywordApprovalLabels } from '@/components/search/KeywordApprovalEntry';

export default function KeywordExecutionPolicyPanel() {
  const t = useT(); const labels = useKeywordApprovalLabels();
  const label = (key: string) => t(`google.keywordApproval.${key}` as MessageKey);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [busy, setBusy] = useState(true); const [error, setError] = useState('');
  const [locked, setLocked] = useState(false); const [saved, setSaved] = useState(false);
  const generation = useRef(0); const pending = useRef(false);
  async function request(save = false) {
    if (pending.current) return;
    pending.current = true; const token = generation.current;
    setBusy(true); setError(''); setSaved(false);
    try {
      const response = await fetch('/api/settings/keyword-execution', {
        method: save ? 'PUT' : 'GET', credentials: 'same-origin', cache: 'no-store',
        ...(save && policy ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedRevision: policy.revision, policy: {
          enabled: policy.enabled, killSwitch: policy.killSwitch,
          targets: policy.targets.map(({ company, account, campaign, adGroup }) => ({ company, account, campaign, adGroup })),
          dailyLimit: policy.dailyLimit, cooldownMs: policy.cooldownMs,
        } }) } : {}),
      });
      const result = await response.json(); if (token !== generation.current) return;
      if (!response.ok || !result.success) {
        setError(labels.errors[result.code] ?? labels.unavailable);
        if ([401, 403, 409].includes(response.status)) setLocked(true);
        return;
      }
      setPolicy(result.policy); setLocked(false); setSaved(save);
    } catch { if (token === generation.current) setError(labels.unavailable); }
    finally { if (token === generation.current) { pending.current = false; setBusy(false); } }
  }
  useEffect(() => {
    const scopeGeneration = generation.current;
    const timer = setTimeout(() => { void request(); }, 0);
    return () => { clearTimeout(timer); generation.current = scopeGeneration + 1; pending.current = false; };
    // Loading is independent of locale; subsequent actions use current translations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function target(index: number, key: keyof Target, value: string) {
    setPolicy(p => p && ({ ...p, targets: p.targets.map((row, i) => i === index ? { ...row, [key]: value } : row) }));
  }
  const control = 'block w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
  return <section aria-label={label('policyTitle')} aria-busy={busy} className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground">
    <h3 className="font-semibold">{label('policyTitle')}</h3>
    <p className="text-sm text-muted-foreground">{labels.blockedWarning}</p>
    {busy && <p role="status">{labels.loading}</p>}{error && <p role="alert" className="text-destructive">{error}</p>}{saved && <p role="status">{label('saved')}</p>}
    {policy && <form onSubmit={e => { e.preventDefault(); void request(true); }} className="space-y-3">
      <p>{labels.revision}: {policy.revision}</p>
      <fieldset disabled={busy || locked} className="space-y-3">
        {(['enabled', 'killSwitch'] as const).map(key => <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={policy[key]} onChange={e => setPolicy({ ...policy, [key]: e.target.checked })} />{label(key)}</label>)}
        {(['dailyLimit', 'cooldownMs'] as const).map(key => <label className="block text-sm" key={key}>{label(key)}<input className={control} required type="number" step="1" min={key === 'dailyLimit' ? 1 : 60000} max={key === 'dailyLimit' ? 20 : 86400000} value={policy[key]} onChange={e => setPolicy({ ...policy, [key]: Number(e.target.value) })} /></label>)}
        {policy.targets.map((row, index) => <fieldset key={index} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2"><legend>{index + 1}</legend>
          {(['company', 'account', 'campaign', 'adGroup'] as const).map(key => <label key={key} className="text-sm">{labels[key]}<input className={control} required maxLength={key === 'company' ? 64 : undefined} pattern={key === 'company' ? undefined : key === 'account' ? '[0-9]{10}' : '[0-9]+'} value={row[key]} onChange={e => target(index, key, e.target.value)} /></label>)}
          <Button type="button" variant="outline" onClick={() => setPolicy({ ...policy, targets: policy.targets.filter((_, i) => i !== index) })}>{label('removeTarget')} {index + 1}</Button>
        </fieldset>)}
        <Button type="button" variant="outline" disabled={policy.targets.length >= 20} onClick={() => setPolicy({ ...policy, targets: [...policy.targets, { company: '', account: '', campaign: '', adGroup: '' }] })}>{label('addTarget')}</Button>
        <Button type="submit">{label('save')}</Button>
      </fieldset>
    </form>}
    <Button type="button" variant="outline" disabled={busy} onClick={() => void request()}>{label('reload')}</Button>
  </section>;
}
