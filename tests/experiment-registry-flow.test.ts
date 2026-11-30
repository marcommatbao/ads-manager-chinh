import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ user: { id: 'session-user', role: 'admin_mbc', companies: ['ALL'] }, brief: {} as Record<string, unknown> }));
vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => mocks.user }));
vi.mock('@/lib/creative-brief/store', () => ({ getDraft: () => mocks.brief }));
const spec = { company: 'MBC', briefId: 'brief', briefRevision: 1, briefHash: 'a'.repeat(64), hypothesis: 'Message clarity associates with leads', objective: 'Leads', metric: 'leads', unit: 'count', design: 'randomized', baseline: { range: { start: '2026-01-01', end: '2026-01-07' }, reference: 'aggregate-1', value: 8, sample: 100 }, minSample: 100, minWindowDays: 7, stopCriteria: 'Tracking changes', confounders: [] };
let scratch: string;
beforeEach(() => {
  vi.resetModules(); scratch = mkdtempSync(path.join(os.tmpdir(), 'experiment-flow-')); vi.spyOn(process, 'cwd').mockReturnValue(scratch);
  mocks.brief = { id: 'brief', input: { company: 'MBC' }, output: { company: 'MBC' }, revision: 1, contentHash: spec.briefHash, review: { revision: 1, contentHash: spec.briefHash } };
});
afterEach(() => { vi.restoreAllMocks(); rmSync(scratch, { recursive: true, force: true }); });
function req(body: unknown) { return new NextRequest('http://localhost/api/experiments', { method: 'POST', body: JSON.stringify(body) }); }
it('serves real create/read/accept/observe with server actor and retained stale brief history', async () => {
  const { POST, GET } = await import('@/app/api/experiments/route');
  const created = await POST(req({ action: 'create', spec })); expect(created.status).toBe(200);
  const first = (await created.json()).data.record;
  expect(first.actorId).toBe('session-user'); expect(first.result.outcome).toBe('inconclusive');
  const update = { company: 'MBC', id: first.id, expectedRevision: 1, hypothesisHash: first.hypothesisHash };
  expect((await POST(req({ ...update, action: 'accept' }))).status).toBe(200);
  expect((await POST(req({ ...update, action: 'accept' }))).status).toBe(409);
  const result = await POST(req({ ...update, expectedRevision: 2, action: 'observe', observation: { source: 'user_reported', reference: 'aggregate-2', range: { start: '2026-01-08', end: '2026-01-14' }, metric: 'leads', unit: 'count', value: 9, sample: 100, comparable: true, confounders: ['different audience'], stopTriggered: false } }));
  expect(result.status).toBe(200);
  expect((await result.json()).data.record.result).toMatchObject({ outcome: 'inconclusive', assignment: 'unverified', causalClaim: false, reasons: ['confounders_present'] });
  mocks.brief = { ...mocks.brief, revision: 2, contentHash: 'b'.repeat(64), review: undefined };
  expect((await POST(req({ ...update, expectedRevision: 3, action: 'accept' }))).status).toBe(409);
  const listed = await GET(new NextRequest('http://localhost/api/experiments?company=MBC&briefId=brief'));
  const data = (await listed.json()).data;
  expect(data.partial).toBe(true); expect(data.records[0].history).toHaveLength(3);
  expect(data.records[0].history[0].actorId).toBe('session-user');
});
