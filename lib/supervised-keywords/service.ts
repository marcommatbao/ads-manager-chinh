import { randomUUID } from 'node:crypto';
import type { DiscoverySession } from '@/types/keyword-discovery';
import { fail, hash, keywordSchema, sameTarget, checkCurrent, checkDiff, verifyReceipt, verifyResources, type KeywordAdapter, type Plan, type RuntimeGate, type Target } from './model';
import { KeywordAuthority, type RecordView } from './store';
export interface Dependencies {
  store: KeywordAuthority;
  adapter: KeywordAdapter;
  gate: RuntimeGate;
  /** Current authenticated server session, including current role/company membership. Never a request-body actor. */
  authorize: (company: string) => Promise<string>;
  binding: (company: string) => string;
  /** Latest revision only, scoped by company and current credential binding. No network. */
  session: (company: string, id: string, binding: string) => Promise<DiscoverySession>;
  now?: () => number;
}
export class SupervisedKeywords {
  constructor(private readonly d: Dependencies) {}
  private now() { return (this.d.now ?? Date.now)(); }
  private async runtime(target: Target, binding: string, write = true) {
    const p = this.d.store.policy();
    if (write && (!p.enabled || p.killSwitch || !p.targets.some(t => sameTarget(t, target)))) fail('POLICY_BLOCKED');
    const e = await this.d.gate(target, binding, p.revision);
    if (!e || !sameTarget(e.target, target) || e.binding !== binding || e.policyRevision !== p.revision || e.expiresAt <= this.now() || !e.stagingAccountEvidence || !e.sharedAuthorityEvidence || !e.adapterContractEvidence) fail('EXECUTION_COORDINATION_UNVERIFIED', 503);
    if (this.d.binding(target.company) !== binding) fail('BINDING_CHANGED');
  }
  private async latest(plan: Plan) {
    if (this.d.binding(plan.target.company) !== plan.binding) fail('BINDING_CHANGED');
    const session = await this.d.session(plan.target.company, plan.sessionId, plan.binding);
    if (session.revision !== plan.revision) fail('REVISION_CONFLICT');
    if (session.stale || Date.parse(session.expiresAt) <= this.now()) fail('SESSION_STALE');
    const target: Target = { company: session.snapshot.context.company, account: session.snapshot.context.customerId, campaign: session.snapshot.context.campaignId, adGroup: session.snapshot.context.targetId };
    if (!sameTarget(target, plan.target)) fail('BINDING_CHANGED');
    const additions = this.selection(session);
    if (hash(additions) !== hash(plan.additions)) fail('SELECTION_CHANGED');
    return session;
  }
  private selection(s: DiscoverySession) {
    if (!s.selectedIds.length || s.selectedIds.length > 20 || new Set(s.selectedIds).size !== s.selectedIds.length) fail('INVALID_SELECTION', 400);
    return s.selectedIds.map(id => {
      const c = s.snapshot.candidates.find(c => c.id === id);
      if (!c || c.match !== 'EXACT' || ['already_present', 'paused_present', 'negative_conflict', 'review_required'].includes(c.state)) return fail('INVALID_SELECTION', 400);
      const parsed = keywordSchema.safeParse({ text: c.text, match: c.match, negative: false, status: 'ENABLED' });
      return parsed.success ? parsed.data : fail('INVALID_SELECTION', 400);
    });
  }
  async preflight(company: string, sessionId: string, expectedRevision: number) {
    const actor = await this.d.authorize(company); const binding = this.d.binding(company);
    const session = await this.d.session(company, sessionId, binding);
    if (session.revision !== expectedRevision) fail('REVISION_CONFLICT');
    if (session.stale || Date.parse(session.expiresAt) <= this.now()) fail('SESSION_STALE');
    const c = session.snapshot.context;
    const target: Target = { company: c.company, account: c.customerId, campaign: c.campaignId, adGroup: c.targetId };
    if (target.company !== company) fail('BINDING_CHANGED');
    await this.runtime(target, binding);
    const additions = this.selection(session);
    const current = await this.d.adapter.readCurrent(target);
    checkCurrent(current, target, binding, this.now()); checkDiff(current, additions);
    // Explicit validate_only is required before any human approval exists.
    await this.d.adapter.validateExact(target, additions);
    await this.runtime(target, binding);
    const plan: Plan = { id: randomUUID(), sessionId, revision: session.revision, target, binding, policyRevision: this.d.store.policy().revision, contextHash: current.contextHash, createdBy: actor, createdAt: this.now(), expiresAt: Math.min(this.now() + 5 * 60_000, Date.parse(session.expiresAt)), additions };
    await this.latest(plan);
    return this.d.store.save(plan, this.now());
  }
  async approve(company: string, sessionId: string, id: string, expectedHash: string, revoke = false) {
    const actor = await this.d.authorize(company); const r = this.scoped(company, sessionId, id);
    if (!revoke) { await this.runtime(r.plan.target, r.plan.binding); await this.latest(r.plan); }
    return this.d.store.approve(id, company, expectedHash, actor, this.now(), revoke);
  }
  private scoped(company: string, sessionId: string, id: string) { const r = this.d.store.get(id, company); if (r.plan.sessionId !== sessionId) fail('APPROVAL_NOT_FOUND', 404); return r; }
  async execute(company: string, sessionId: string, id: string, expectedHash: string) {
    const actor = await this.d.authorize(company); const r = this.scoped(company, sessionId, id);
    if (r.hash !== expectedHash) fail('HASH_MISMATCH');
    if (r.state !== 'approved') fail('ALREADY_CLAIMED');
    await this.runtime(r.plan.target, r.plan.binding); await this.latest(r.plan);
    const current = await this.d.adapter.readCurrent(r.plan.target);
    checkCurrent(current, r.plan.target, r.plan.binding, this.now()); checkDiff(current, r.plan.additions);
    if (current.contextHash !== r.plan.contextHash) fail('CONTEXT_CHANGED');
    await this.d.adapter.validateExact(r.plan.target, r.plan.additions);
    await this.runtime(r.plan.target, r.plan.binding); await this.latest(r.plan);
    if (await this.d.authorize(company) !== actor) fail('ACTOR_CHANGED', 403);
    checkCurrent(current, r.plan.target, r.plan.binding, this.now());
    this.d.store.claim(id, company, expectedHash, actor, this.now());
    // No retries. Claim survives timeout/process death. Every provider error is uncertain.
    try {
      const receipt = await this.d.adapter.createExact(r.plan.target, r.plan.additions);
      verifyReceipt(r.plan, receipt.resources);
      this.d.store.transition(id, company, ['claimed'], 'unknown', actor, this.now(), receipt.resources);
      const rows = await this.d.adapter.readResources(r.plan.target, receipt.resources);
      verifyResources(r.plan, receipt.resources, rows);
      return this.d.store.transition(id, company, ['unknown'], 'verified', actor, this.now(), receipt.resources, rows);
    } catch { return this.d.store.transition(id, company, ['claimed', 'unknown'], 'unknown', actor, this.now()); }
  }
  async reconcile(company: string, sessionId: string, id: string, expectedHash: string) {
    const actor = await this.d.authorize(company); const r = this.scoped(company, sessionId, id);
    if (r.hash !== expectedHash) fail('HASH_MISMATCH');
    if (!['claimed', 'unknown', 'undo_claimed', 'undo_unknown'].includes(r.state)) return r;
    await this.runtime(r.plan.target, r.plan.binding, false);
    // Without a durable provider receipt, equal keyword text cannot prove tool ownership.
    if (!r.resources.length) return this.d.store.transition(id, company, [r.state], 'unknown', actor, this.now());
    try {
      const current = await this.d.adapter.readCurrent(r.plan.target);
      checkCurrent(current, r.plan.target, r.plan.binding, this.now());
      const rows = await this.d.adapter.readResources(r.plan.target, r.resources);
      if (r.state.startsWith('undo_')) {
        if (rows.length) fail('UNDO_READBACK_MISMATCH');
        return this.d.store.transition(id, company, [r.state], 'undone', actor, this.now());
      }
      verifyResources(r.plan, r.resources, rows);
      return this.d.store.transition(id, company, [r.state], 'verified', actor, this.now(), r.resources, rows);
    } catch { return this.d.store.transition(id, company, [r.state], r.state.startsWith('undo_') ? 'undo_unknown' : 'unknown', actor, this.now()); }
  }
  async undo(company: string, sessionId: string, id: string, expectedHash: string) {
    const actor = await this.d.authorize(company); const r = this.scoped(company, sessionId, id);
    if (r.hash !== expectedHash) fail('HASH_MISMATCH');
    if (r.state !== 'verified') fail('UNDO_NOT_VERIFIED');
    await this.runtime(r.plan.target, r.plan.binding);
    const current = await this.d.adapter.readCurrent(r.plan.target);
    checkCurrent(current, r.plan.target, r.plan.binding, this.now());
    const rows = await this.d.adapter.readResources(r.plan.target, r.resources);
    verifyResources(r.plan, r.resources, rows);
    // Provider query order is not a resource precondition. Both sets must exactly match
    // the immutable plan and tool-created receipt, independently of row ordering.
    verifyResources(r.plan, r.resources, r.verified);
    await this.runtime(r.plan.target, r.plan.binding);
    if (await this.d.authorize(company) !== actor) fail('ACTOR_CHANGED', 403);
    checkCurrent(current, r.plan.target, r.plan.binding, this.now());
    this.d.store.claim(id, company, expectedHash, actor, this.now(), true);
    try {
      await this.d.adapter.removeCreated(r.plan.target, rows);
      const after = await this.d.adapter.readResources(r.plan.target, r.resources);
      if (after.length) fail('UNDO_READBACK_MISMATCH');
      return this.d.store.transition(id, company, ['undo_claimed'], 'undone', actor, this.now());
    } catch { return this.d.store.transition(id, company, ['undo_claimed'], 'undo_unknown', actor, this.now()); }
  }
}
/** Never expose credential-binding digests or actor metadata to the browser. */
export function publicApproval(r: RecordView) {
  return { id: r.plan.id, sessionId: r.plan.sessionId, revision: r.plan.revision, target: r.plan.target, hash: r.hash, state: r.state, expiresAt: r.plan.expiresAt, additions: r.plan.additions, resources: r.resources };
}
