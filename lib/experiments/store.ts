import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { specSchema, observationSchema, digest, evaluate, fail, type Spec, type Observation } from './model';
import type { BriefDraft } from '@/lib/creative-brief/types';
const recordSchema = z.object({ id: z.string().uuid(), revision: z.number().int().positive(), spec: specSchema, hypothesisHash: z.string(), acceptedHash: z.string().optional(), observation: observationSchema.optional(), actorId: z.string().min(1).max(200), actorSource: z.literal('authenticated_session'), at: z.string().datetime() }).strict();
export type Experiment = z.infer<typeof recordSchema>;
export function reviewedBrief(spec: Spec, brief: BriefDraft | null) {
  if (!brief || brief.input.company !== spec.company) fail(404, 'Brief not found');
  if (brief.revision !== spec.briefRevision || brief.contentHash !== spec.briefHash) fail(409, 'Brief changed; reload and review');
  if (!brief.output || brief.review?.revision !== spec.briefRevision || brief.review?.contentHash !== spec.briefHash) fail(409, 'Exact brief revision must be reviewed');
}
/** Append-only immutable revisions. No eviction/deletion; capacity fails closed. Single-host shared filesystem. */
export class ExperimentStore {
  readonly db: DatabaseSync;
  constructor(file = path.join(process.cwd(), 'data/experiments/registry.sqlite')) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS experiment_revisions(id TEXT NOT NULL, company TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(id,revision));`);
  }
  close() { this.db.close(); }
  private decode(row: { body: string; hash: string; id: string; company: string; revision: number }) {
    try {
      if (digest(row.body) !== row.hash) fail(503, 'Registry integrity failure');
      const value = recordSchema.parse(JSON.parse(row.body));
      if (value.id !== row.id || value.spec.company !== row.company || value.revision !== row.revision || digest(value.spec) !== value.hypothesisHash || (value.acceptedHash && value.acceptedHash !== value.hypothesisHash)) fail(503, 'Registry integrity failure');
      return value;
    } catch { return fail(503, 'Registry integrity failure'); }
  }
  get(id: string, company: string): Experiment {
    const revisions = this.history(id, company);
    if (!revisions.length) return fail(404, 'Experiment not found');
    return revisions.at(-1)!;
  }

  list(company: string, briefId: string) {
    const rows = this.db.prepare(`SELECT e.* FROM experiment_revisions e WHERE company=? AND revision=(SELECT MAX(revision) FROM experiment_revisions WHERE id=e.id) ORDER BY rowid DESC`).all(company);
    return rows.map(r => this.decode(r as Parameters<ExperimentStore['decode']>[0])).filter(r => r.spec.briefId === briefId);
  }
  private tx<T>(fn: () => T) { this.db.exec('BEGIN IMMEDIATE'); try { const result = fn(); this.db.exec('COMMIT'); return result; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  private append(record: Experiment) {
    const value = recordSchema.parse(record);
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM experiment_revisions').get() as {n: number};
    if (count.n >= 10000 || value.revision > 100) fail(409, 'Registry retention capacity reached');
    const body = JSON.stringify(value);
    this.db.prepare('INSERT INTO experiment_revisions VALUES(?,?,?,?,?)').run(value.id, value.spec.company, value.revision, body, digest(body));
    return value;
  }
  create(input: Spec, actorId: string, brief: () => BriefDraft | null) {
    const spec = specSchema.parse(input);
    return this.tx(() => { reviewedBrief(spec, brief()); return this.append({ id: randomUUID(), revision: 1, spec, hypothesisHash: digest(spec), actorId, actorSource: 'authenticated_session', at: new Date().toISOString() }); });
  }
  update(id: string, company: string, expected: number, hash: string, actorId: string, brief: (spec: Spec) => BriefDraft | null, observation?: Observation) {
    return this.tx(() => {
      const old = this.get(id, company);
      if (old.revision !== expected || old.hypothesisHash !== hash) fail(409, 'Experiment revision conflict');
      reviewedBrief(old.spec, brief(old.spec));
      if (observation && old.acceptedHash !== hash) fail(409, 'Accept this exact hypothesis first');
      if (!observation && old.acceptedHash) fail(409, 'Hypothesis already accepted');
      return this.append({ ...old, revision: old.revision + 1, acceptedHash: hash, ...(observation ? { observation: observationSchema.parse(observation) } : {}), actorId, at: new Date().toISOString() });
    });
  }
  history(id: string, company: string) {
    const revisions = this.db.prepare('SELECT * FROM experiment_revisions WHERE id=? AND company=? ORDER BY revision').all(id, company).map(r => this.decode(r as Parameters<ExperimentStore['decode']>[0]));
    revisions.forEach((r, index) => {
      if (r.revision !== index + 1 || (index > 0 && (r.hypothesisHash !== revisions[index - 1].hypothesisHash || (revisions[index - 1].acceptedHash && r.acceptedHash !== revisions[index - 1].acceptedHash)))) fail(503, 'Registry history integrity failure');
    });
    return revisions;
  }
}
export function view(record: Experiment) { return { ...record, result: evaluate(record.spec, record.observation, record.acceptedHash === record.hypothesisHash) }; }
