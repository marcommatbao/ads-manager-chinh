"use client";
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import type { BriefDraft } from '@/lib/creative-brief/types';
import type { Experiment } from '@/lib/experiments/store';
import type { evaluate } from '@/lib/experiments/model';
type RecordView = Experiment & { result: ReturnType<typeof evaluate>; history?: Experiment[] };
const fieldStyle = 'block w-full rounded-md border border-input bg-background p-2 text-sm';
export function ExperimentRegistry({ draft, canEdit }: { draft: BriefDraft; canEdit: boolean }) {
  return <ExperimentRegistryContent key={`${draft.input.company}:${draft.id}:${draft.revision}`} draft={draft} canEdit={canEdit} />;
}
function ExperimentRegistryContent({ draft, canEdit }: { draft: BriefDraft; canEdit: boolean }) {
  const t = useT();
  const [records, setRecords] = useState<RecordView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [partial, setPartial] = useState(false);
  const [tick, setTick] = useState(0);
  const [forbidden, setForbidden] = useState(false);
  const reviewed = !!draft.review && draft.review.revision === draft.revision && draft.review.contentHash === draft.contentHash;
  useEffect(() => {
    let active = true;
    fetch(`/api/experiments?company=${encodeURIComponent(draft.input.company)}&briefId=${encodeURIComponent(draft.id)}`, { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) { if (active) setForbidden(res.status === 401 || res.status === 403); throw Error(); }
        const json = await res.json();
        if (!json.success || !Array.isArray(json.data?.records)) throw Error();
        if (active) { setRecords(json.data.records); setPartial(!!json.data.partial); }
      }).catch(() => { if (active) setError(t('creative.experiments.error')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [draft.id, draft.input.company, draft.revision, tick, t]);
  async function send(body: unknown, form?: HTMLFormElement) {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/experiments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) {
        setForbidden(res.status === 401 || res.status === 403);
        setError(t(res.status === 409 ? 'creative.experiments.conflict' : 'creative.experiments.error')); return;
      }
      form?.reset(); setTick(v => v + 1);
    } catch { setError(t('creative.experiments.error')); } finally { setBusy(false); }
  }
  const field = (name: string, type = 'text', required = true) => <label key={name} className="block text-sm">{t(`creative.experiments.${name}` as Parameters<typeof t>[0])}<input className={fieldStyle} name={name} type={type} required={required} maxLength={type === 'text' ? 400 : undefined} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined} disabled={busy} /></label>;
  const lines = (data: FormData, key: string) => String(data.get(key) ?? '').split('\n').map(s => s.trim()).filter(Boolean);
  const value = (data: FormData, key: string) => String(data.get(key) ?? '');
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    void send({ action: 'create', spec: {
      company: draft.input.company, briefId: draft.id, briefRevision: draft.revision, briefHash: draft.contentHash,
      hypothesis: value(data, 'hypothesis'), objective: value(data, 'objective'), metric: value(data, 'metric'), unit: value(data, 'unit'), design: value(data, 'design'),
      baseline: { range: { start: value(data, 'baselineStart'), end: value(data, 'baselineEnd') }, reference: value(data, 'reference'), value: Number(data.get('baselineValue')), sample: Number(data.get('baselineSample')) },
      minSample: Number(data.get('minSample')), minWindowDays: Number(data.get('minWindowDays')), stopCriteria: value(data, 'stopCriteria'), confounders: lines(data, 'confounders'),
    } }, form);
  }
  function observe(event: FormEvent<HTMLFormElement>, record: RecordView) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    void send({ action: 'observe', company: draft.input.company, id: record.id, expectedRevision: record.revision, hypothesisHash: record.hypothesisHash, observation: {
      source: 'user_reported', reference: value(data, 'reference'), range: { start: value(data, 'start'), end: value(data, 'end') },
      metric: value(data, 'metric'), unit: value(data, 'unit'), value: Number(data.get('value')), sample: Number(data.get('sample')),
      comparable: data.get('comparable') === 'on', stopTriggered: data.get('stopTriggered') === 'on', confounders: lines(data, 'confounders'),
    } }, form);
  }
  const confounders = <label className="block text-sm">{t('creative.experiments.confounders')}<textarea name="confounders" className={fieldStyle} maxLength={4800} disabled={busy} /></label>;
  return <section className="space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground" aria-labelledby="experiment-title">
    <h2 id="experiment-title" className="font-semibold">{t('creative.experiments.title')}</h2>
    <p className="text-sm text-muted-foreground">{t('creative.experiments.caveat')}</p>
    <p className="text-xs text-muted-foreground">{t('creative.experiments.privacy')}</p>
    <Button variant="outline" disabled={loading || busy} onClick={() => { setLoading(true); setError(''); setForbidden(false); setTick(v => v + 1); }}>{t('creative.experiments.reload')}</Button>
    {loading && <p role="status">{t('creative.experiments.loading')}</p>}
    {forbidden && <p role="alert">{t('creative.experiments.forbidden')}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {partial && <p role="status">{t('creative.experiments.partial')}</p>}
    {!loading && !error && !records.length && <p>{t('creative.experiments.empty')}</p>}
    {!reviewed && <p>{t('creative.experiments.unreviewed')}</p>}
    {!canEdit && <p>{t('creative.experiments.readOnly')}</p>}
    {records.map(record => <article key={record.id} className="space-y-3 rounded-lg border border-border p-3">
      <h3 className="font-medium">{record.spec.hypothesis}</h3>
      <p className="text-xs break-all">{record.spec.company} · {record.spec.briefId} · r{record.spec.briefRevision} · {record.spec.briefHash}</p>
      <p className="text-sm">{record.spec.objective} · {record.spec.metric} ({record.spec.unit}) · {t(`creative.experiments.${record.spec.design}`)}</p>
      <p className="text-sm">{t('creative.experiments.baselineValue')}: {record.spec.baseline.value}; {t('creative.experiments.sample')}: {record.spec.baseline.sample}; {record.spec.baseline.range.start} — {record.spec.baseline.range.end}; {record.spec.baseline.reference}</p>
      <p className="text-sm">{t('creative.experiments.minSample')}: {record.spec.minSample}; {t('creative.experiments.minWindowDays')}: {record.spec.minWindowDays}; {t('creative.experiments.stopCriteria')}: {record.spec.stopCriteria}</p>
      <p className="text-sm">{t('creative.experiments.confounders')}: {record.spec.confounders.join('; ') || '—'}</p>
      <p role="status">{t(`creative.experiments.${record.result.outcome}`)}</p>
      <ul className="text-sm">{record.result.reasons.map(reason => <li key={reason}>{t(`creative.experiments.${reason}` as Parameters<typeof t>[0])}</li>)}</ul>
      {record.observation && <p className="text-sm">{t('creative.experiments.userReported')}: {record.observation.value} {record.observation.unit}; {record.observation.metric}; n={record.observation.sample}; {record.observation.range.start} — {record.observation.range.end}; {record.observation.reference}; {record.observation.confounders.join('; ')}</p>}
      <details><summary>{t('creative.experiments.history')}</summary><ol className="text-xs">{record.history?.map(h => <li key={h.revision}>r{h.revision} · {h.at} · {h.actorId} · {h.acceptedHash ? t('creative.experiments.accepted') : t('creative.experiments.pending')} · {h.observation ? `${t('creative.experiments.userReported')}: ${h.observation.value} ${h.observation.unit}, n=${h.observation.sample}, ${h.observation.range.start}—${h.observation.range.end}, ${h.observation.reference}, ${h.observation.confounders.join('; ')}` : '—'}</li>)}</ol></details>
      {canEdit && reviewed && !forbidden && record.spec.briefHash === draft.contentHash && (record.acceptedHash ? <details><summary>{t('creative.experiments.observe')}</summary>
        <form onSubmit={e => observe(e, record)} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">{field('reference')}{field('start', 'date')}{field('end', 'date')}{field('metric')}{field('unit')}{field('value', 'number')}{field('sample', 'number')}</div>{confounders}
          <label className="block text-sm"><input type="checkbox" name="comparable" disabled={busy} /> {t('creative.experiments.comparable')}</label>
          <label className="block text-sm"><input type="checkbox" name="stopTriggered" disabled={busy} /> {t('creative.experiments.stopTriggered')}</label>
          <Button disabled={busy}>{t('creative.experiments.observe')}</Button>
        </form></details> : <Button disabled={busy} onClick={() => void send({ action: 'accept', company: draft.input.company, id: record.id, expectedRevision: record.revision, hypothesisHash: record.hypothesisHash })}>{t('creative.experiments.accept')}</Button>)}
    </article>)}
    {canEdit && reviewed && !forbidden && <details><summary>{t('creative.experiments.create')}</summary>
      <form onSubmit={create} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">{field('hypothesis')}{field('objective')}{field('metric')}{field('unit')}
          <label className="text-sm">{t('creative.experiments.design')}<select name="design" className={fieldStyle} disabled={busy}><option value="observational">{t('creative.experiments.observational')}</option><option value="randomized">{t('creative.experiments.randomized')}</option></select></label>
          {field('baselineStart', 'date')}{field('baselineEnd', 'date')}{field('reference')}{field('baselineValue', 'number')}{field('baselineSample', 'number')}{field('minSample', 'number')}{field('minWindowDays', 'number')}{field('stopCriteria')}
        </div>{confounders}<Button disabled={busy}>{t('creative.experiments.create')}</Button>
      </form></details>}
  </section>;
}
