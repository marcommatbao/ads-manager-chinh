'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { publicApproval } from '@/lib/supervised-keywords/service';
type Approval = ReturnType<typeof publicApproval>;
type Action = 'preflight' | 'approve' | 'execute' | 'reconcile' | 'undo';
export interface KeywordApprovalLabels {
  title: string; preflight: string; approve: string; revoke: string; execute: string; reconcile: string; undo: string;
  confirmApproval: string; confirmUndo: string; irreversibleWarning: string; blockedWarning: string; loading: string;
  company: string; account: string; campaign: string; adGroup: string; revision: string; expires: string; hash: string;
  text: string; match: string; status: string; positive: string; resources: string;
  states: Record<Approval['state'], string>; errors: Record<string, string>; unavailable: string;
}
export function KeywordApprovalError({ code, labels }: { code: string; labels: KeywordApprovalLabels }) {
  return <p role="alert" className="text-destructive">{labels.errors[code] ?? labels.unavailable}</p>;
}
export function KeywordApprovalPanel({ company, sessionId, revision, labels, initialApproval, endpoints }: {
  company: string; sessionId: string; revision: number; labels: KeywordApprovalLabels; initialApproval?: Approval;
  endpoints?: Partial<Record<Action, string>>;
}) {
  const [approval, setApproval] = useState(initialApproval);
  const [clock, setClock] = useState(0);
  const generation = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    const scopeGeneration = generation.current;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => { clearInterval(timer); generation.current = scopeGeneration + 1; pending.current = false; };
  }, [company, sessionId, revision]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false); const [undoConfirmed, setUndoConfirmed] = useState(false);
  const current = approval?.sessionId === sessionId && approval.revision === revision && approval.target.company === company;
  async function act(action: Action, revoke = false) {
    if (pending.current || (action !== 'preflight' && !current)) return;
    const requestGeneration = generation.current;
    if (action === 'execute' && approval && approval.expiresAt <= Date.now()) { setError('APPROVAL_EXPIRED'); return; }
    pending.current = true; setBusy(true); setError('');
    try {
      const endpoint = new URL(endpoints?.[action] ?? `/api/google/keyword-discovery/${encodeURIComponent(sessionId)}/${action}`, window.location.origin);
      if (endpoint.origin !== window.location.origin) throw new Error();
      const body = action === 'preflight' ? { company, expectedRevision: revision } : {
        company, approvalId: approval?.id, hash: approval?.hash,
        ...(action === 'approve' ? { decision: revoke ? 'revoke' : 'approve', confirmed: true } : {}),
        ...(action === 'undo' ? { confirmed: true } : {}),
      };
      const response = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      if (requestGeneration !== generation.current) return;
      if (!response.ok || !result.success) { setError(typeof result.code === 'string' ? result.code : 'UNAVAILABLE'); return; }
      setApproval(result.approval); setConfirmed(false); setUndoConfirmed(false);
    } catch { if (requestGeneration === generation.current) setError('UNAVAILABLE'); } finally { if (requestGeneration === generation.current) { pending.current = false; setBusy(false); } }
  }
  return <section aria-label={labels.title} aria-busy={busy} className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground text-sm">
    <h3 className="font-semibold">{labels.title}</h3>
    <p>{labels.blockedWarning}</p><p>{labels.irreversibleWarning}</p>
    <Button type="button" disabled={busy} onClick={() => act('preflight')}>{labels.preflight}</Button>
    {approval && current && <>
      <dl className="grid grid-cols-2 gap-2">
        <dt>{labels.company}</dt><dd>{approval.target.company}</dd>
        <dt>{labels.account}</dt><dd>{approval.target.account}</dd>
        <dt>{labels.campaign}</dt><dd>{approval.target.campaign}</dd>
        <dt>{labels.adGroup}</dt><dd>{approval.target.adGroup}</dd>
        <dt>{labels.revision}</dt><dd>{approval.revision}</dd>
        <dt>{labels.expires}</dt><dd>{new Date(approval.expiresAt).toISOString()}</dd>
        <dt>{labels.hash}</dt><dd className="break-all">{approval.hash}</dd>
        <dt>{labels.status}</dt><dd>{labels.states[approval.state]}</dd>
      </dl>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th scope="col">{labels.text}</th><th scope="col">{labels.match}</th><th scope="col">{labels.status}</th><th scope="col">{labels.positive}</th></tr></thead>
        <tbody>{approval.additions.map(k => <tr key={k.text}><td>{k.text}</td><td>{k.match}</td><td>{k.status}</td><td>{labels.positive}</td></tr>)}</tbody>
      </table></div>
      {approval.state === 'validated' && <><label><input type="checkbox" disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{labels.confirmApproval}</label>
        <Button type="button" disabled={busy || !confirmed || clock >= approval.expiresAt} onClick={() => act('approve')}>{labels.approve}</Button></>}
      {['validated', 'approved'].includes(approval.state) && <Button type="button" disabled={busy} onClick={() => act('approve', true)}>{labels.revoke}</Button>}
      {approval.state === 'approved' && <Button type="button" disabled={busy || clock >= approval.expiresAt} onClick={() => act('execute')}>{labels.execute}</Button>}
      {['claimed', 'unknown', 'undo_claimed', 'undo_unknown'].includes(approval.state) && <Button type="button" disabled={busy} onClick={() => act('reconcile')}>{labels.reconcile}</Button>}
      {approval.state === 'verified' && <><label><input type="checkbox" disabled={busy} checked={undoConfirmed} onChange={e => setUndoConfirmed(e.target.checked)} />{labels.confirmUndo}</label>
        <Button type="button" disabled={busy || !undoConfirmed} onClick={() => act('undo')}>{labels.undo}</Button></>}
      {!!approval.resources.length && <div><p>{labels.resources}</p><ul>{approval.resources.map(n => <li key={n}>{n}</li>)}</ul></div>}
    </>}
    {current && approval && clock >= approval.expiresAt && <p role="status">{labels.errors.APPROVAL_EXPIRED ?? labels.unavailable}</p>}
    {busy && <p role="status">{labels.loading}</p>}{error && <KeywordApprovalError code={error} labels={labels} />}
  </section>;
}
