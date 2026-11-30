import { randomUUID } from 'node:crypto';
import { checkCurrent, fail, fingerprint, hash, sourceSchema, targetSchema, type Current, type Gate, type PauseAdapter, type Receipt, type Source, type Target } from './model';
import { MetaAuthority, type Approval } from './store';
export class SupervisedMeta {
  constructor(private d: { store: MetaAuthority; adapter: PauseAdapter; authorize: (company: string) => Promise<string>; gate: Gate; now?: () => number }) {}
  private now() { return this.d.now?.() ?? Date.now(); }
  private async gate(t: Target, binding: string, revision: number) { const e = await this.d.gate(t,binding,revision); if (!e || hash(e.target)!==hash(t) || e.binding!==binding || e.policyRevision!==revision || (!Number.isFinite(e.expiresAt) || e.expiresAt<=this.now()) || !e.staging || !e.sharedAuthority || !e.conditionalAdapter) fail('RUNTIME_UNVERIFIED',503); }
  private async current(t: Target, status: 'ACTIVE'|'PAUSED') { await this.d.authorize(t.company); const c = await this.d.adapter.read(t); checkCurrent(c,t,this.now(),status); return c; }
  async preflight(target: Target, source: Source, session: string, revision: number) {
    targetSchema.parse(target); sourceSchema.parse(source); const actor=await this.d.authorize(target.company), p=this.d.store.policy();
    // Gate precedes any provider call, including validate_only.
    await this.gate(target,'preflight',p.revision);
    const c=await this.current(target,'ACTIVE'); await this.gate(target,c.binding,p.revision);
    if (!source.campaigns.includes(target.campaign)) fail('SOURCE_MEMBERSHIP');
    await this.d.adapter.eligible(target,source); await this.d.adapter.validate(target,'pause');
    const fresh=await this.current(target,'ACTIVE'); if(fingerprint(c)!==fingerprint(fresh)) fail('CURRENT_CHANGED');
    const now=this.now(); return this.d.store.save({id:randomUUID(),session,revision,actor,target,source,binding:c.binding,fingerprint:fingerprint(c),policyRevision:p.revision,createdAt:now,expiresAt:now+300000,diff:{action:'pause_one_adset',before:'ACTIVE',after:'PAUSED'}});
  }
  private async reference(co: string,id: string,digest: string) { const actor=await this.d.authorize(co), r=this.d.store.get(id,co); if(r.hash!==digest || r.plan.actor!==actor) fail('APPROVAL_BINDING'); return {actor,r}; }
  async approve(co: string,id: string,digest: string,revoke=false) { const {actor}=await this.reference(co,id,digest); return this.d.store.approve(id,co,digest,actor,this.now(),revoke); }
  async get(co: string,id: string,digest: string) { return (await this.reference(co,id,digest)).r; }
  private verify(r: Approval,c: Current,receipt: Receipt|null,undo: boolean) {
    checkCurrent(c,r.plan.target,this.now(),undo ? 'ACTIVE':'PAUSED');
    const before=undo ? r.after : null;
    if(c.binding!==r.plan.binding || !receipt || hash(receipt.target)!==hash(r.plan.target) || receipt.operation!==(undo ? `${r.plan.id}:undo`:r.plan.id) || receipt.afterVersion!==c.version || !receipt.beforeVersion || receipt.beforeVersion===receipt.afterVersion) fail('READBACK_RECEIPT_MISMATCH');
    if (undo ? receipt.beforeVersion!==before?.version : fingerprint({...c,status:'ACTIVE',effectiveStatus:'ACTIVE',version:receipt.beforeVersion})!==r.plan.fingerprint) fail('READBACK_CHANGED');
    if(undo && c.configurationHash!==r.after?.configurationHash) fail('EXTERNAL_EDIT');
  }
  async execute(co: string,id: string,digest: string,undo=false) {
    const {actor,r}=await this.reference(co,id,digest); this.d.store.checkPolicy(r.plan); await this.gate(r.plan.target,r.plan.binding,r.plan.policyRevision);
    const c=await this.current(r.plan.target,undo ? 'PAUSED':'ACTIVE');
    if(c.binding!==r.plan.binding || (undo ? !r.after || fingerprint(c)!==fingerprint(r.after) : fingerprint(c)!==r.plan.fingerprint)) fail('CURRENT_CHANGED');
    if (!undo) await this.d.adapter.eligible(r.plan.target,r.plan.source);
    await this.d.adapter.validate(r.plan.target,undo ? 'undo':'pause');
    const fresh=await this.current(r.plan.target,undo ? 'PAUSED':'ACTIVE'); if(fingerprint(fresh)!==fingerprint(c)) fail('CURRENT_CHANGED');
    await this.d.authorize(co); await this.gate(r.plan.target,r.plan.binding,r.plan.policyRevision);
    this.d.store.claim(id,co,digest,actor,this.now(),undo);
    // From here all errors are uncertain; never free a quota/claim or retry submission.
    try {
      const receipt=await this.d.adapter.submit(r.plan.target,undo ? 'undo':'pause',fresh,undo ? `${id}:undo`:id);
      const after=await this.d.adapter.read(r.plan.target); await this.d.authorize(co); this.verify(r,after,receipt,undo);
      return this.d.store.finish(id,co,[undo?'undo_claimed':'claimed'],undo?'undone':'verified',actor,this.now(),after,receipt);
    } catch { return this.d.store.finish(id,co,[undo?'undo_claimed':'claimed'],undo?'undo_unknown':'unknown',actor,this.now()); }
  }
  async reconcile(co: string,id: string,digest: string) {
    const {actor,r}=await this.reference(co,id,digest); const undo=['undo_claimed','undo_unknown'].includes(r.state);
    if(!['claimed','unknown','undo_claimed','undo_unknown'].includes(r.state)) fail('STATE_CONFLICT');
    // Read only: no resubmission, even after process death. Receipt attribution is mandatory.
    const receipt=await this.d.adapter.receipt(r.plan.target,undo?`${id}:undo`:id), c=await this.d.adapter.read(r.plan.target);
    await this.d.authorize(co); this.verify(r,c,receipt,undo);
    return this.d.store.finish(id,co,[r.state],undo?'undone':'verified',actor,this.now(),c,receipt!);
  }
}
export function publicApproval(r: Approval) { return { id:r.plan.id,hash:r.hash,state:r.state,target:r.plan.target,diff:r.plan.diff,revision:r.plan.revision,expiresAt:r.plan.expiresAt,policyRevision:r.plan.policyRevision }; }
