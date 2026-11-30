import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { defaultPolicy, fail, hash, planSchema, policySchema, type Plan, type Policy, type Current, type Receipt } from './model';
export type State = 'validated' | 'approved' | 'revoked' | 'claimed' | 'unknown' | 'verified' | 'undo_claimed' | 'undo_unknown' | 'undone';
export type Approval = { plan: Plan; hash: string; state: State; approver: string | null; after: Current | null; receipt: Receipt | null };
export class MetaAuthority {
  readonly db: DatabaseSync;
  constructor(file = path.join(process.cwd(), 'data/supervised-meta/authority.sqlite')) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS meta_policy(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS meta_approvals(id TEXT PRIMARY KEY,session TEXT NOT NULL,revision INTEGER NOT NULL,plan TEXT NOT NULL,hash TEXT NOT NULL,state TEXT NOT NULL,approver TEXT,after_body TEXT,receipt TEXT,UNIQUE(session,revision));
    CREATE TRIGGER IF NOT EXISTS meta_immutable BEFORE UPDATE OF plan,hash,session,revision ON meta_approvals BEGIN SELECT RAISE(ABORT,'immutable plan'); END;
    CREATE TABLE IF NOT EXISTS meta_claims(operation TEXT PRIMARY KEY,company TEXT NOT NULL,campaign TEXT NOT NULL,day TEXT NOT NULL,at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta_events(id INTEGER PRIMARY KEY,approval TEXT NOT NULL,actor TEXT NOT NULL,event TEXT NOT NULL,at INTEGER NOT NULL);`);
    this.db.prepare('INSERT OR IGNORE INTO meta_policy VALUES(1,?)').run(JSON.stringify(defaultPolicy));
  }
  close() { this.db.close(); }
  private tx<T>(fn: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch(e) { this.db.exec('ROLLBACK'); throw e; } }
  private event(id: string, actor: string, event: string, now: number) { this.db.prepare('INSERT INTO meta_events(approval,actor,event,at) VALUES(?,?,?,?)').run(id,actor,event,now); }
  policy(): Policy { return policySchema.parse(JSON.parse((this.db.prepare('SELECT body FROM meta_policy WHERE id=1').get() as {body:string}).body)); }
  updatePolicy(expected: number, value: Policy, actor: string, now: number) { return this.tx(() => { const p = policySchema.parse(value); if (this.policy().revision !== expected || p.revision !== expected + 1) fail('POLICY_CAS'); this.db.prepare('UPDATE meta_policy SET body=? WHERE id=1').run(JSON.stringify(p)); this.event('policy',actor,'policy_updated',now); return p; }); }
  get(id: string, company: string): Approval {
    const r = this.db.prepare('SELECT * FROM meta_approvals WHERE id=?').get(id) as {plan:string;hash:string;state:State;approver:string|null;after_body:string|null;receipt:string|null}|undefined;
    if (!r) return fail('NOT_FOUND',404); const plan = planSchema.parse(JSON.parse(r.plan));
    if (plan.target.company !== company) fail('NOT_FOUND',404); if (hash(plan) !== r.hash) fail('CORRUPT_APPROVAL',503);
    return {plan,hash:r.hash,state:r.state,approver:r.approver,after:r.after_body ? JSON.parse(r.after_body) : null,receipt:r.receipt ? JSON.parse(r.receipt) : null};
  }
  checkPolicy(plan: Plan) { const p = this.policy(); if (!p.enabled || p.killSwitch || p.revision !== plan.policyRevision || !p.targets.some(t => hash(t) === hash(plan.target))) fail('POLICY_BLOCKED'); return p; }
  save(value: Plan) { return this.tx(() => { const p = planSchema.parse(value); this.checkPolicy(p); const previous = this.db.prepare('SELECT plan,revision FROM meta_approvals WHERE session=? ORDER BY revision DESC LIMIT 1').get(p.session) as {plan:string;revision:number}|undefined; if(previous && (previous.revision >= p.revision || (JSON.parse(previous.plan) as Plan).actor !== p.actor)) fail('REVISION_CONFLICT'); this.db.prepare("UPDATE meta_approvals SET state='revoked' WHERE session=? AND state IN ('validated','approved')").run(p.session); this.db.prepare('INSERT INTO meta_approvals(id,session,revision,plan,hash,state) VALUES(?,?,?,?,?,?)').run(p.id,p.session,p.revision,JSON.stringify(p),hash(p),'validated'); this.event(p.id,p.actor,'validate_only_passed',p.createdAt); return this.get(p.id,p.target.company); }); }
  approve(id: string, co: string, digest: string, actor: string, now: number, revoke = false) { return this.tx(() => { const r = this.get(id,co); this.checkPolicy(r.plan); if (r.hash !== digest || r.plan.actor !== actor) fail('APPROVAL_BINDING'); if (r.plan.expiresAt <= now) fail('EXPIRED'); if (!['validated','approved'].includes(r.state) || (!revoke && r.state !== 'validated')) fail('STATE_CONFLICT'); this.db.prepare('UPDATE meta_approvals SET state=?,approver=? WHERE id=?').run(revoke ? 'revoked' : 'approved',actor,id); this.event(id,actor,revoke ? 'revoked' : 'approved',now); return this.get(id,co); }); }
  claim(id: string, co: string, digest: string, actor: string, now: number, undo = false) { return this.tx(() => {
    const r = this.get(id,co), p = this.checkPolicy(r.plan);
    if (r.hash !== digest || r.plan.actor !== actor || r.approver !== actor) fail('APPROVAL_BINDING');
    if (r.plan.expiresAt <= now) fail('EXPIRED');
    if (r.state !== (undo ? 'verified' : 'approved') || (undo && (!r.after || !r.receipt))) fail('ALREADY_CLAIMED');
    const day = new Date(now).toISOString().slice(0,10), campaign = hash([co,r.plan.target.account,r.plan.target.campaign]);
    const n = this.db.prepare('SELECT COUNT(*) n FROM meta_claims WHERE company=? AND day=?').get(co,day) as {n:number}; if(n.n >= p.dailyLimit) fail('QUOTA');
    // Serialize sibling pauses, including unknown/crashed claims, for the whole campaign.
    const open = this.db.prepare("SELECT id FROM meta_approvals WHERE id<>? AND state IN ('claimed','unknown','undo_claimed','undo_unknown')").all(id) as {id:string}[];
    for (const row of open) { const other = this.get(row.id, (JSON.parse((this.db.prepare('SELECT plan FROM meta_approvals WHERE id=?').get(row.id) as {plan:string}).plan) as Plan).target.company); if (hash([other.plan.target.company,other.plan.target.account,other.plan.target.campaign]) === campaign) fail('CAMPAIGN_RESERVED'); }
    const last = this.db.prepare('SELECT at FROM meta_claims WHERE campaign=? ORDER BY at DESC LIMIT 1').get(campaign) as {at:number}|undefined;
    if (!undo && last && now-last.at < p.cooldownMs) fail('COOLDOWN');
    this.db.prepare('INSERT INTO meta_claims VALUES(?,?,?,?,?)').run(undo ? `${id}:undo` : id,co,campaign,day,now);
    this.db.prepare('UPDATE meta_approvals SET state=? WHERE id=?').run(undo ? 'undo_claimed' : 'claimed',id); this.event(id,actor,undo ? 'undo_claimed' : 'claimed',now); return this.get(id,co);
  }); }
  finish(id: string, co: string, from: State[], state: State, actor: string, now: number, after?: Current, receipt?: Receipt) { return this.tx(() => { const r = this.get(id,co); if(!from.includes(r.state)) fail('STATE_CONFLICT'); this.db.prepare('UPDATE meta_approvals SET state=?,after_body=?,receipt=? WHERE id=?').run(state,JSON.stringify(after ?? r.after),JSON.stringify(receipt ?? r.receipt),id); this.event(id,actor,state,now); return this.get(id,co); }); }
}
