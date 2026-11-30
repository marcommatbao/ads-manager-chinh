import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ExperimentStore, view } from '@/lib/experiments/store';
import { evaluate, specSchema, updateSchema, type Spec, type Observation } from '@/lib/experiments/model';
import type { BriefDraft } from '@/lib/creative-brief/types';
const spec: Spec = { company: 'MBC', briefId: 'brief', briefRevision: 1, briefHash: 'a'.repeat(64), hypothesis: 'Clearer message associates with more leads', objective: 'Leads', metric: 'leads', unit: 'count', design: 'observational', baseline: { range: { start: '2026-01-01', end: '2026-01-07' }, reference: 'aggregate-1', value: 8, sample: 100 }, minSample: 100, minWindowDays: 7, stopCriteria: 'Stop review if tracking changes', confounders: [] };
const observation: Observation = { source: 'user_reported', reference: 'aggregate-2', range: { start: '2026-01-08', end: '2026-01-14' }, metric: 'leads', unit: 'count', value: 9, sample: 100, comparable: true, confounders: [], stopTriggered: false };
function brief(s = spec): BriefDraft { return { id: s.briefId, revision: s.briefRevision, contentHash: s.briefHash, input: { company: s.company }, output: { company: s.company }, review: { revision: s.briefRevision, contentHash: s.briefHash, actorId: 'reviewer', reviewedAt: '2026-01-01T00:00:00Z' } } as BriefDraft; }
let dir: string; let file: string; let store: ExperimentStore;
beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'experiment-registry-')); file = path.join(dir, 'registry.sqlite'); store = new ExperimentStore(file); });
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
it('retains immutable scoped revisions across restart; output remains descriptive and never a mutation', () => {
  const original = store.create(spec, 'session-actor', () => brief());
  expect(() => store.get(original.id, 'MBI')).toThrow('not found');
  expect(store.list('MBI', 'brief')).toEqual([]);
  expect(() => store.update(original.id, 'MBI', 1, original.hypothesisHash, 'actor', () => brief())).toThrow('not found');
  expect(() => store.update(original.id, 'MBC', 1, original.hypothesisHash, 'actor', () => brief(), observation)).toThrow('Accept');
  const accepted = store.update(original.id, 'MBC', 1, original.hypothesisHash, 'actor', () => brief());
  const observed = store.update(original.id, 'MBC', 2, accepted.hypothesisHash, 'actor', () => brief(), observation);
  expect(store.history(original.id, 'MBC')[0]).toEqual(original);
  const restarted = new ExperimentStore(file);
  expect(restarted.get(original.id, 'MBC')).toEqual(observed); restarted.close();
  expect(view(observed).result).toMatchObject({ outcome: 'descriptive_only', source: 'user_reported', assignment: 'unverified', causalClaim: false });
  expect(JSON.stringify(view(observed))).not.toMatch(/access_token|campaignId|budget|publish|pause/);
});
it('rejects foreign, unreviewed and edited-after-review briefs without appending', () => {
  expect(() => store.create(spec, 'actor', () => brief({ ...spec, company: 'MBI' }))).toThrow('not found');
  expect(() => store.create(spec, 'actor', () => ({ ...brief(), review: undefined }))).toThrow('reviewed');
  const original = store.create(spec, 'actor', () => brief());
  expect(() => store.update(original.id, 'MBC', 1, original.hypothesisHash, 'actor', () => ({ ...brief(), revision: 2 }))).toThrow('changed');
  expect(() => store.update(original.id, 'MBC', 1, 'b'.repeat(64), 'actor', () => brief())).toThrow('conflict');
  expect(store.history(original.id, 'MBC')).toHaveLength(1);
});
it('fails closed on tampered data without replacing it', () => {
  const original = store.create(spec, 'actor', () => brief());
  store.db.prepare('UPDATE experiment_revisions SET body=? WHERE id=?').run('{}', original.id);
  expect(() => store.get(original.id, 'MBC')).toThrow('integrity');
  expect(() => store.update(original.id, 'MBC', 1, original.hypothesisHash, 'actor', () => brief())).toThrow('integrity');
  expect(store.db.prepare('SELECT body FROM experiment_revisions').get()).toMatchObject({ body: '{}' });
});
it('rejects invalid SQLite files without silently resetting', () => {
  const corrupt = path.join(dir, 'corrupt.sqlite'); writeFileSync(corrupt, 'broken sqlite');
  expect(() => new ExperimentStore(corrupt)).toThrow();
});
it('strict schemas reject forged fields, dates, provider claims and storage paths', () => {
  expect(specSchema.safeParse({ ...spec, storagePath: '/tmp/other' }).success).toBe(false);
  expect(specSchema.safeParse({ ...spec, baseline: { ...spec.baseline, range: { start: '2026-02-30', end: '2026-03-05' } } }).success).toBe(false);
  expect(updateSchema.safeParse({ action: 'observe', company: 'MBC', id: 'bad', expectedRevision: 1, hypothesisHash: 'a'.repeat(64), actorId: 'forged', observation: { ...observation, source: 'provider' } }).success).toBe(false);
});
it('enforces retention capacity without evicting evidence', () => {
  const original = store.create(spec, 'actor', () => brief());
  store.update(original.id, 'MBC', 1, original.hypothesisHash, 'actor', () => brief());
  for (let revision = 2; revision < 100; revision++) store.update(original.id, 'MBC', revision, original.hypothesisHash, 'actor', () => brief(), observation);
  expect(() => store.update(original.id, 'MBC', 100, original.hypothesisHash, 'actor', () => brief(), observation)).toThrow('capacity');
  expect(store.history(original.id, 'MBC')).toHaveLength(100);
});
it('separate processes serialize optimistic acceptance; restart reads winning revision', async () => {
  const original = store.create(spec, 'actor', () => brief());
  // Native child loads only these original TS modules using the installed compiler. No app, auth or provider calls.
  const script = `const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=process.argv[1],file=process.argv[2],id=process.argv[3],hash=process.argv[4],b=JSON.parse(process.argv[5]);
const ts=require(path.join(root,'node_modules/typescript'));require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const {ExperimentStore}=require(path.join(root,'lib/experiments/store.ts'));const s=new ExperimentStore(file);try{const r=s.update(id,'MBC',1,hash,'child',()=>b);process.stdout.write(JSON.stringify({revision:r.revision}));}catch(e){process.stdout.write(JSON.stringify({status:e.status}));}finally{s.close();}`;
  const child = () => promisify(execFile)(process.execPath, ['-e', script, process.cwd(), file, original.id, original.hypothesisHash, JSON.stringify(brief())]);
  const results = (await Promise.all([child(), child()])).map(r => JSON.parse(r.stdout));
  expect(results.filter(r => r.revision === 2)).toHaveLength(1);
  expect(results.filter(r => r.status === 409)).toHaveLength(1);
  expect(store.get(original.id, 'MBC').revision).toBe(2);
});
it('requires accepted comparable sufficient windows and preserves confounder uncertainty even for randomized designation', () => {
  expect(evaluate(spec).outcome).toBe('inconclusive');
  for (const patch of [{ comparable: false }, { metric: 'clicks' }, { unit: 'percent' }, { sample: 1 }, { range: { start: '2026-01-08', end: '2026-01-09' } }, { range: spec.baseline.range }, { confounders: ['seasonality'] }, { stopTriggered: true }]) {
    expect(evaluate(spec, { ...observation, ...patch }, true).outcome).toBe('inconclusive');
  }
  expect(evaluate({ ...spec, confounders: ['audience changed'] }, observation, true).outcome).toBe('inconclusive');
  expect(evaluate({ ...spec, design: 'randomized' }, observation, true)).toMatchObject({ outcome: 'descriptive_only', assignment: 'unverified', causalClaim: false });
  expect(evaluate(spec, observation, false).outcome).toBe('inconclusive');
});
