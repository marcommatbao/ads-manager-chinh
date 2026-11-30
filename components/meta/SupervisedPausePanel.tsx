'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
type Target={company:string;account:string;campaign:string;adset:string};
type Source={campaigns:string[];from:string;to:string};
type Approval={id:string;hash:string;state:string;target:Target;diff:{before:'ACTIVE';after:'PAUSED'};revision:number;expiresAt:number};
export type Labels={title:string;preflight:string;approve:string;execute:string;undo:string;reconcile:string;confirm:string;busy:string;unavailable:string;expiry:string;warning:string;unauthorized?:string;mapping?:string;dirty?:string;expired?:string};
type Props={target:Target|null;source:Source;labels:Labels;authorized?:boolean;dirty?:boolean};
export function SupervisedPauseError({code,labels}:{code:string;labels:Labels}) {
  const message=code==='UNAUTHORIZED'||code==='FORBIDDEN' ? labels.unauthorized : code==='ACCOUNT_MAPPING_UNVERIFIED' ? labels.mapping : ['RUNTIME_UNVERIFIED','CONDITIONAL_ADAPTER_UNVERIFIED','CURRENT_SOURCE_UNVERIFIED'].includes(code) ? labels.warning : undefined;
  return <p role="alert" className="text-sm text-destructive">{message||labels.unavailable}</p>;
}
/** Scope changes destroy the old request/approval state before another target can act. */
export function SupervisedPausePanel(props:Props) {
  return <ScopedPanel key={JSON.stringify([props.target,props.source,props.authorized,props.dirty])} {...props}/>;
}
function ScopedPanel({target,source,labels,authorized=false,dirty=false}:Props) {
  const [approval,setApproval]=useState<Approval|null>(null),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  // Unknown until the timer effect runs; execution stays disabled during that interval.
  const [now,setNow]=useState<number|null>(null);
  const session=useRef<string|null>(null),revision=useRef(0),inFlight=useRef(false),generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[]);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),250);return ()=>clearInterval(timer);},[]);
  const blocked=!authorized||dirty||!target;
  async function act(action:string) {
    if(blocked||!target||inFlight.current) return;
    if(action!=='preflight'&&(!approval||(['approve','execute','undo'].includes(action)&&approval.expiresAt<=Date.now()))) return;
    inFlight.current=true;setBusy(true);setError('');
    const requestGeneration=++generation.current;
    try {
      session.current ??= crypto.randomUUID();
      const payload=action==='preflight' ? {target,source,session:session.current,revision:++revision.current} : {company:target.company,id:approval?.id,hash:approval?.hash,...(['approve','undo'].includes(action)?{confirmed}: {})};
      const response=await fetch(`/api/meta/supervised-pause/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(generation.current!==requestGeneration) return;
      if(!response.ok||!result.success) {setError(typeof result.error==='string'?result.error:'META_PAUSE_UNAVAILABLE');return;}
      setApproval(result.approval);setConfirmed(false);setNow(Date.now());
    } catch {if(generation.current===requestGeneration) setError('META_PAUSE_UNAVAILABLE');}
    finally {if(generation.current===requestGeneration) {inFlight.current=false;setBusy(false);}}
  }
  const expired=!!approval&&(now===null||approval.expiresAt<=now);
  return <section aria-label={labels.title} className="space-y-3 rounded-lg border border-border bg-card p-4 text-card-foreground">
    <h3 className="font-semibold">{labels.title}</h3><p className="text-sm text-muted-foreground">{labels.warning}</p>
    {blocked ? <p role="status">{!authorized?labels.unauthorized||labels.unavailable:dirty?labels.dirty||labels.unavailable:labels.mapping||labels.unavailable}</p> : <>
      <p className="break-all text-sm">{target.company} / {target.account} / {target.campaign} / {target.adset}</p>
      <Button type="button" variant="outline" disabled={busy} onClick={()=>act('preflight')}>{labels.preflight}</Button>
      {approval&&<><p>ACTIVE → PAUSED · {labels.expiry}: {new Date(approval.expiresAt).toISOString()}</p><code className="break-all">{approval.hash}</code>
        {expired&&<p role="status">{labels.expired||labels.unavailable}</p>}
        <label className="block text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/>{labels.confirm}</label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy||expired||!confirmed||approval.state!=='validated'} onClick={()=>act('approve')}>{labels.approve}</Button>
          <Button type="button" disabled={busy||expired||approval.state!=='approved'} onClick={()=>act('execute')}>{labels.execute}</Button>
          <Button type="button" variant="outline" disabled={busy||expired||!confirmed||approval.state!=='verified'} onClick={()=>act('undo')}>{labels.undo}</Button>
          <Button type="button" variant="outline" disabled={busy||!['unknown','claimed','undo_unknown','undo_claimed'].includes(approval.state)} onClick={()=>act('reconcile')}>{labels.reconcile}</Button>
        </div>
      </>}
    </>}
    {busy&&<p role="status">{labels.busy}</p>}{error&&<SupervisedPauseError code={error} labels={labels}/>}
  </section>;
}
/** Comparison currently has no independent account binding. Do not synthesize a target. */
export function SupervisedPauseReadiness({authorized,dirty}:{authorized:boolean;dirty:boolean}) {
  const t=useT();
  const labels:Labels={title:t('meta.supervised.title'),preflight:t('meta.supervised.preflight'),approve:t('meta.supervised.approve'),execute:t('meta.supervised.execute'),undo:t('meta.supervised.undo'),reconcile:t('meta.supervised.reconcile'),confirm:t('meta.supervised.confirm'),busy:t('meta.supervised.busy'),unavailable:t('meta.supervised.unavailable'),expiry:t('meta.supervised.expiry'),warning:t('meta.supervised.warning'),unauthorized:t('meta.supervised.unauthorized'),mapping:t('meta.supervised.mapping'),dirty:t('meta.supervised.dirty'),expired:t('meta.supervised.expired')};
  return <SupervisedPausePanel target={null} source={{campaigns:[],from:'',to:''}} labels={labels} authorized={authorized} dirty={dirty}/>;
}
