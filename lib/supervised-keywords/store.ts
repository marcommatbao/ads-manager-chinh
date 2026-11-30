import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { defaultPolicy, fail, hash, planSchema, policySchema, sameTarget, type Plan, type Policy, type Resource } from './model';
import { identity } from '@/lib/keyword-discovery/schema';
export type State = 'validated' | 'approved' | 'revoked' | 'claimed' | 'unknown' | 'verified' | 'undo_claimed' | 'undo_unknown' | 'undone';
export type RecordView = { plan: Plan; hash: string; state: State; approver: string | null; resources: string[]; verified: Resource[] };
/** One persistent local SQLite authority, not multi-host proof. No network inside these transactions. */
export class KeywordAuthority {
  readonly db: DatabaseSync;
  constructor(file = path.join(process.cwd(), 'data/supervised-keywords/authority.sqlite')) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS keyword_policy (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS keyword_approvals (id TEXT PRIMARY KEY, session TEXT NOT NULL, revision INTEGER NOT NULL, plan TEXT NOT NULL, hash TEXT NOT NULL, state TEXT NOT NULL, approver TEXT, resources TEXT NOT NULL DEFAULT '[]', verified TEXT NOT NULL DEFAULT '[]', UNIQUE(session,revision));
      CREATE TABLE IF NOT EXISTS keyword_executions (approval TEXT PRIMARY KEY, company TEXT NOT NULL, target TEXT NOT NULL, day TEXT NOT NULL, claimed_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS keyword_execution_items (identity TEXT PRIMARY KEY, approval TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS keyword_execution_events (id INTEGER PRIMARY KEY, approval TEXT NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL, at INTEGER NOT NULL);
    `);
    this.db.prepare('INSERT OR IGNORE INTO keyword_policy VALUES(1,?)').run(JSON.stringify(defaultPolicy));
  }
  close() { this.db.close(); }
  private tx<T>(fn: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  policy(): Policy { const r = this.db.prepare('SELECT body FROM keyword_policy WHERE id=1').get() as { body: string }; return policySchema.parse(JSON.parse(r.body)); }
  updatePolicy(expected: number, policy: Policy, actor: string, now: number) {
    return this.tx(() => { const p = policySchema.parse(policy); if (this.policy().revision !== expected || p.revision !== expected + 1) fail('POLICY_REVISION_CONFLICT'); this.db.prepare('UPDATE keyword_policy SET body=? WHERE id=1').run(JSON.stringify(p)); this.event('policy', actor, 'policy_revision', now); return p; });
  }
  private event(id: string, actor: string, event: string, now: number) { this.db.prepare('INSERT INTO keyword_execution_events(approval,actor,event,at) VALUES(?,?,?,?)').run(id, actor, event, now); }
  get(id: string, company: string): RecordView {
    const r = this.db.prepare('SELECT * FROM keyword_approvals WHERE id=?').get(id) as { plan: string; hash: string; state: State; approver: string | null; resources: string; verified: string } | undefined;
    if (!r) return fail('APPROVAL_NOT_FOUND', 404);
    const plan = planSchema.parse(JSON.parse(r.plan)); if (plan.target.company !== company) fail('APPROVAL_NOT_FOUND', 404);
    if (hash(plan) !== r.hash) fail('APPROVAL_CORRUPT', 503);
    return { plan, hash: r.hash, state: r.state, approver: r.approver, resources: JSON.parse(r.resources), verified: JSON.parse(r.verified) };
  }
  private policyCheck(plan: Plan) {
    const p = this.policy();
    if (!p.enabled || p.killSwitch || p.revision !== plan.policyRevision || !p.targets.some(t => sameTarget(t, plan.target))) fail('POLICY_BLOCKED');
    return p;
  }
  save(plan: Plan, now: number) { return this.tx(() => { planSchema.parse(plan); this.policyCheck(plan); if (this.db.prepare('SELECT id FROM keyword_approvals WHERE session=? AND revision=?').get(plan.sessionId, plan.revision)) fail('REVISION_ALREADY_PREFLIGHTED'); this.db.prepare('INSERT INTO keyword_approvals(id,session,revision,plan,hash,state) VALUES(?,?,?,?,?,?)').run(plan.id, plan.sessionId, plan.revision, JSON.stringify(plan), hash(plan), 'validated'); this.event(plan.id, plan.createdBy, 'validate_only_passed', now); return this.get(plan.id, plan.target.company); }); }
  approve(id: string, company: string, expectedHash: string, actor: string, now: number, revoke = false) {
    return this.tx(() => { const r = this.get(id, company); if (r.hash !== expectedHash) fail('HASH_MISMATCH');
      if (revoke) { if (!['validated', 'approved'].includes(r.state)) fail('ALREADY_CLAIMED'); }
      else { this.policyCheck(r.plan); if (r.plan.expiresAt <= now) fail('APPROVAL_EXPIRED'); if (r.state !== 'validated') fail('APPROVAL_STATE_CONFLICT'); }
      this.db.prepare('UPDATE keyword_approvals SET state=?,approver=? WHERE id=?').run(revoke ? 'revoked' : 'approved', actor, id); this.event(id, actor, revoke ? 'revoked' : 'approved', now); return this.get(id, company);
    });
  }
  claim(id: string, company: string, expectedHash: string, actor: string, now: number, undo = false) {
    return this.tx(() => {
      const r = this.get(id, company); const p = this.policyCheck(r.plan);
      if (r.hash !== expectedHash) fail('HASH_MISMATCH');
      const day = new Date(now).toISOString().slice(0, 10);
      const quota = this.db.prepare('SELECT COUNT(*) AS n FROM keyword_executions WHERE company=? AND day=?').get(company, day) as { n: number };
      if (quota.n >= p.dailyLimit) fail('DAILY_QUOTA');
      if (undo) {
        if (r.state !== 'verified' || !r.verified.length) fail('UNDO_NOT_VERIFIED');
        this.db.prepare('INSERT INTO keyword_executions VALUES(?,?,?,?,?)').run(`${id}:undo`, company, hash(r.plan.target), day, now);
      } else {
        if (r.state !== 'approved' || !r.approver) fail('ALREADY_CLAIMED'); if (r.plan.expiresAt <= now) fail('APPROVAL_EXPIRED');
        const key = hash(r.plan.target);
        const previous = this.db.prepare('SELECT claimed_at FROM keyword_executions WHERE target=? ORDER BY claimed_at DESC LIMIT 1').get(key) as { claimed_at: number } | undefined;
        if (previous && now - previous.claimed_at < p.cooldownMs) fail('TARGET_COOLDOWN');
        for (const k of r.plan.additions) {
          const item = hash([r.plan.target.account, r.plan.target.adGroup, identity(k.text), k.match]);
          if (this.db.prepare('SELECT identity FROM keyword_execution_items WHERE identity=?').get(item)) fail('OPERATION_ALREADY_RESERVED');
          this.db.prepare('INSERT INTO keyword_execution_items VALUES(?,?)').run(item, id);
        }
        this.db.prepare('INSERT INTO keyword_executions VALUES(?,?,?,?,?)').run(id, company, key, day, now);
      }
      this.db.prepare('UPDATE keyword_approvals SET state=? WHERE id=?').run(undo ? 'undo_claimed' : 'claimed', id); this.event(id, actor, undo ? 'undo_claimed' : 'claimed', now); return this.get(id, company);
    });
  }
  transition(id: string, company: string, from: State[], state: State, actor: string, now: number, resources?: string[], verified?: Resource[]) {
    return this.tx(() => { const r = this.get(id, company); if (!from.includes(r.state)) fail('EXECUTION_STATE_CONFLICT');
      this.db.prepare('UPDATE keyword_approvals SET state=?,resources=?,verified=? WHERE id=?').run(state, JSON.stringify(resources ?? r.resources), JSON.stringify(verified ?? r.verified), id);
      this.event(id, actor, state, now); return this.get(id, company);
    });
  }
}
