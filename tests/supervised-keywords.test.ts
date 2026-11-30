import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { KeywordAuthority } from '@/lib/supervised-keywords/store';
import { SupervisedKeywords, publicApproval, type Dependencies } from '@/lib/supervised-keywords/service';
import { defaultPolicy, hash, fail, type Addition, type Current, type KeywordAdapter, type Resource, type Target } from '@/lib/supervised-keywords/model';
import type { DiscoverySession } from '@/types/keyword-discovery';
import { snapshot } from './keyword-discovery-fixtures';
let now: number; let store: KeywordAuthority; let dir: string; let file: string; let service: SupervisedKeywords;
let session: DiscoverySession; let current: Current; let adapter: KeywordAdapter; let deps: Dependencies; let resources: Resource[];
const target: Target = { company: 'MBC', account: '1234567890', campaign: '123', adGroup: '456' };
const binding = 'a'.repeat(64);
beforeEach(() => {
  now = Date.parse('2026-11-28T00:00:00Z');
  dir = mkdtempSync(path.join(tmpdir(), 'supervised-keywords-')); file = path.join(dir, 'authority.sqlite'); store = new KeywordAuthority(file);
  store.updatePolicy(1, { ...defaultPolicy, revision: 2, enabled: true, killSwitch: false, targets: [target], dailyLimit: 20, cooldownMs: 60_000 }, 'super-admin', now);
  session = { id: randomUUID(), revision: 2, selectedIds: ['1'], createdAt: new Date(now).toISOString(), savedAt: new Date(now).toISOString(), stale: false, expiresAt: new Date(now + 900_000).toISOString(), snapshot: { ...structuredClone(snapshot), context: { ...snapshot.context, targetStatus: 'ENABLED' }, candidates: [{ id: '1', text: 'hosting tốt', match: 'EXACT', sources: ['user_seed'], state: 'exploration', observed: null, historical: null, reasons: [] }] } };
  current = { target, binding, readAt: now, campaignStatus: 'ENABLED', adGroupStatus: 'ENABLED', search: true, contextHash: 'current-parent-settings', contextComplete: true, inventoryComplete: true, negativesComplete: true, inventory: [], negatives: [] };
  resources = [];
  adapter = {
    readCurrent: vi.fn(async () => structuredClone(current)),
    validateExact: vi.fn(async () => {}),
    createExact: vi.fn(async (t: Target, additions: readonly Addition[]) => { resources = additions.map((k, i) => ({ ...k, target: t, resourceName: `customers/${t.account}/adGroupCriteria/${t.adGroup}~${i + 100}` })); return { resources: resources.map(r => r.resourceName) }; }),
    readResources: vi.fn(async () => structuredClone(resources)),
    removeCreated: vi.fn(async () => { resources = []; }),
  };
  deps = { store, adapter, authorize: vi.fn(async company => company === 'MBC' ? 'trusted-session-actor' : fail('FORBIDDEN', 403)), binding: () => binding, session: async () => structuredClone(session), now: () => now,
    gate: vi.fn(async (t, b, revision) => ({ target: t, binding: b, policyRevision: revision, expiresAt: now + 60_000, stagingAccountEvidence: 'fixture-only-account', sharedAuthorityEvidence: 'fixture-only-sqlite-process-drill', adapterContractEvidence: 'fixture-only-contract' })) };
  service = new SupervisedKeywords(deps);
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
async function preflight() { return service.preflight('MBC', session.id, session.revision); }
async function approved() { const r = await preflight(); return service.approve('MBC', session.id, r.plan.id, r.hash); }
async function executed() { const r = await approved(); return service.execute('MBC', session.id, r.plan.id, r.hash); }
it('requires validate_only before approval; immutable exact diff and trusted actor', async () => {
  const r = await preflight(); expect(r.state).toBe('validated'); expect(r.plan.createdBy).toBe('trusted-session-actor');
  expect(adapter.validateExact).toHaveBeenCalledWith(target, [{ text: 'hosting tốt', match: 'EXACT', status: 'ENABLED', negative: false }]);
  expect(adapter.createExact).not.toHaveBeenCalled(); expect(JSON.stringify(publicApproval(r))).not.toContain(binding);
  const a = await service.approve('MBC', session.id, r.plan.id, r.hash); expect(a.approver).toBe('trusted-session-actor');
  await expect(service.approve('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'APPROVAL_STATE_CONFLICT' });
});
it('default policy is disabled and cannot enable runtime evidence', async () => {
  const empty = new KeywordAuthority(':memory:'); expect(empty.policy()).toEqual(defaultPolicy); empty.close();
  deps.gate = async () => null;
  await expect(preflight()).rejects.toMatchObject({ code: 'EXECUTION_COORDINATION_UNVERIFIED' });
  expect(adapter.readCurrent).not.toHaveBeenCalled(); expect(adapter.createExact).not.toHaveBeenCalled();
});
it.each(['target', 'binding', 'revision', 'expired', 'empty'] as const)('rejects invalid attestation %s', async kind => {
  const good = await deps.gate(target, binding, 2);
  deps.gate = async () => ({ ...good!, ...(kind === 'target' ? { target: { ...target, adGroup: '999' } } : kind === 'binding' ? { binding: 'b'.repeat(64) } : kind === 'revision' ? { policyRevision: 3 } : kind === 'expired' ? { expiresAt: now } : { stagingAccountEvidence: '' }) });
  await expect(preflight()).rejects.toMatchObject({ code: 'EXECUTION_COORDINATION_UNVERIFIED' });
});
it.each(['context', 'inventory', 'negatives', 'old', 'future', 'parent', 'company', 'binding', 'paused', 'not-search'] as const)('blocks incomplete/stale/wrong context: %s', async kind => {
  if (kind === 'context') current.contextComplete = false;
  if (kind === 'inventory') current.inventoryComplete = false;
  if (kind === 'negatives') current.negativesComplete = false;
  if (kind === 'old') current.readAt -= 30_001;
  if (kind === 'future') current.readAt += 1001;
  if (kind === 'parent') current.target = { ...target, adGroup: '777' };
  if (kind === 'company') current.target = { ...target, company: 'MBI' };
  if (kind === 'binding') current.binding = 'b'.repeat(64);
  if (kind === 'paused') current.adGroupStatus = 'PAUSED';
  if (kind === 'not-search') current.search = false;
  await expect(preflight()).rejects.toBeDefined(); expect(adapter.validateExact).not.toHaveBeenCalled();
});
it.each(['EXACT', 'PHRASE', 'BROAD'] as const)('blocks %s negative overlap', async match => {
  current.negatives = [{ text: match === 'EXACT' ? 'hosting tốt' : 'hosting', match }];
  await expect(preflight()).rejects.toMatchObject({ code: 'NEGATIVE_CONFLICT' });
});
it('blocks existing paused positives', async () => {
  current.inventory = [{ ...targetResource(), status: 'PAUSED' }];
  await expect(preflight()).rejects.toMatchObject({ code: 'KEYWORD_PRESENT' });
});
function targetResource(): Resource { return { target, resourceName: 'customers/1234567890/adGroupCriteria/456~100', text: 'hosting tốt', match: 'EXACT', status: 'ENABLED', negative: false }; }
it.each(['empty', 'duplicate', 'over20', 'unknown', 'broad'] as const)('blocks invalid selection %s', async kind => {
  if (kind === 'empty') session.selectedIds = [];
  if (kind === 'duplicate') session.selectedIds = ['1', '1'];
  if (kind === 'over20') session.selectedIds = Array.from({ length: 21 }, (_, i) => String(i));
  if (kind === 'unknown') session.selectedIds = ['forged'];
  if (kind === 'broad') session.snapshot.candidates[0].match = 'BROAD' as 'EXACT';
  await expect(preflight()).rejects.toMatchObject({ code: 'INVALID_SELECTION' }); expect(adapter.createExact).not.toHaveBeenCalled();
});
it('provider validation failure persists no approval and no writes', async () => {
  vi.mocked(adapter.validateExact).mockRejectedValueOnce(new Error('raw-secret-provider-payload'));
  await expect(preflight()).rejects.toBeDefined(); expect(store.db.prepare('SELECT id FROM keyword_approvals').all()).toEqual([]);
});
it('hash tamper and cross-company/parent references cannot execute', async () => {
  const r = await approved();
  await expect(service.execute('MBC', session.id, r.plan.id, 'f'.repeat(64))).rejects.toMatchObject({ code: 'HASH_MISMATCH' });
  await expect(service.execute('MBI', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(service.execute('MBC', randomUUID(), r.plan.id, r.hash)).rejects.toMatchObject({ code: 'APPROVAL_NOT_FOUND' });
  expect(adapter.createExact).not.toHaveBeenCalled();
});
it('rechecks authorization for approve, revoke, execute, reconcile and undo', async () => {
  const r = await preflight(); deps.authorize = async () => fail('FORBIDDEN', 403);
  for (const call of [() => service.approve('MBC', session.id, r.plan.id, r.hash), () => service.approve('MBC', session.id, r.plan.id, r.hash, true), () => service.execute('MBC', session.id, r.plan.id, r.hash), () => service.reconcile('MBC', session.id, r.plan.id, r.hash), () => service.undo('MBC', session.id, r.plan.id, r.hash)]) await expect(call()).rejects.toMatchObject({ code: 'FORBIDDEN' });
});
it.each(['expired', 'revision', 'binding', 'selection', 'context', 'kill'] as const)('execute rejects changed %s', async kind => {
  const r = await approved();
  if (kind === 'expired') now = r.plan.expiresAt;
  if (kind === 'revision') session.revision++;
  if (kind === 'binding') deps.binding = () => 'b'.repeat(64);
  if (kind === 'selection') session.snapshot.candidates[0].text = 'changed';
  if (kind === 'context') current.contextHash = 'different';
  if (kind === 'kill') store.updatePolicy(2, { ...store.policy(), revision: 3, killSwitch: true }, 'admin', now);
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toBeDefined(); expect(adapter.createExact).not.toHaveBeenCalled();
});
it('kill switch during validate_only is rechecked before durable claim', async () => {
  const r = await approved(); vi.mocked(adapter.validateExact).mockImplementation(async () => { store.updatePolicy(2, { ...store.policy(), revision: 3, killSwitch: true }, 'admin', now); });
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'POLICY_BLOCKED' });
  expect(adapter.createExact).not.toHaveBeenCalled(); expect(store.get(r.plan.id, 'MBC').state).toBe('approved');
});
it('revoke prevents execution and never releases an existing claim', async () => {
  const r = await approved(); await service.approve('MBC', session.id, r.plan.id, r.hash, true);
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'ALREADY_CLAIMED' });
});
it('concurrent execute yields exactly one submission, then replay is rejected', async () => {
  const r = await approved(); const calls = await Promise.allSettled([service.execute('MBC', session.id, r.plan.id, r.hash), service.execute('MBC', session.id, r.plan.id, r.hash)]);
  expect(calls.filter(r => r.status === 'fulfilled')).toHaveLength(1); expect(adapter.createExact).toHaveBeenCalledTimes(1);
  expect(store.get(r.plan.id, 'MBC').state).toBe('verified');
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'ALREADY_CLAIMED' });
});
it('timeout retains claim and quota; read-only reconcile cannot adopt an identical unreceipted keyword', async () => {
  const r = await approved(); vi.mocked(adapter.createExact).mockImplementation(async () => { resources = [targetResource()]; throw new Error('timeout'); });
  expect((await service.execute('MBC', session.id, r.plan.id, r.hash)).state).toBe('unknown');
  expect((await service.reconcile('MBC', session.id, r.plan.id, r.hash)).state).toBe('unknown');
  expect(adapter.readResources).not.toHaveBeenCalled(); expect(store.db.prepare('SELECT * FROM keyword_executions').all()).toHaveLength(1);
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'ALREADY_CLAIMED' });
});
it('receipt persists before failed readback; cold restart reconciles without replay', async () => {
  const r = await approved(); vi.mocked(adapter.readResources).mockRejectedValueOnce(new Error('timeout'));
  const result = await service.execute('MBC', session.id, r.plan.id, r.hash); expect(result.state).toBe('unknown'); expect(result.resources).toHaveLength(1);
  store.close(); store = new KeywordAuthority(file); deps.store = store; service = new SupervisedKeywords(deps);
  expect((await service.reconcile('MBC', session.id, r.plan.id, r.hash)).state).toBe('verified'); expect(adapter.createExact).toHaveBeenCalledTimes(1);
});
it.each(['text', 'match', 'negative', 'status', 'parent', 'resource', 'duplicate', 'missing'] as const)('full readback rejects %s mismatch', async field => {
  const r = await approved();
  // Replace readback only; receipt remains the exact provider create response.
  vi.mocked(adapter.readResources).mockImplementation(async () => {
    const row = targetResource();
    if (field === 'text') row.text = 'different'; if (field === 'match') row.match = 'PHRASE';
    if (field === 'negative') row.negative = true; if (field === 'status') row.status = 'PAUSED';
    if (field === 'parent') row.target = { ...target, campaign: '999' };
    if (field === 'resource') row.resourceName = 'customers/1234567890/adGroupCriteria/777~100';
    return field === 'duplicate' ? [row, row] : field === 'missing' ? [] : [row];
  });
  expect((await service.execute('MBC', session.id, r.plan.id, r.hash)).state).toBe('unknown');
  await expect(service.undo('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'UNDO_NOT_VERIFIED' }); expect(adapter.removeCreated).not.toHaveBeenCalled();
});
it('undo removes only verified unchanged tool receipts and reads back removal', async () => {
  const r = await executed(); const result = await service.undo('MBC', session.id, r.plan.id, r.hash);
  expect(result.state).toBe('undone'); expect(adapter.removeCreated).toHaveBeenCalledWith(target, [targetResource()]);
  await expect(service.undo('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'UNDO_NOT_VERIFIED' });
});
it('undo refuses edited current resource', async () => {
  const r = await executed(); resources[0].text = 'human changed';
  await expect(service.undo('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'READBACK_MISMATCH' }); expect(adapter.removeCreated).not.toHaveBeenCalled();
});
it('undo timeout is never retried and reconciles read-only', async () => {
  const r = await executed(); vi.mocked(adapter.removeCreated).mockImplementation(async () => { resources = []; throw new Error('timeout'); });
  expect((await service.undo('MBC', session.id, r.plan.id, r.hash)).state).toBe('undo_unknown');
  expect((await service.reconcile('MBC', session.id, r.plan.id, r.hash)).state).toBe('undone'); expect(adapter.removeCreated).toHaveBeenCalledTimes(1);
});
it('atomic store rejects hash corruption, policy revision tampering, duplicate immutable revision', async () => {
  const r = await approved(); expect(() => store.save({ ...r.plan, id: randomUUID() }, now)).toThrow();
  store.db.prepare('UPDATE keyword_approvals SET plan=? WHERE id=?').run(JSON.stringify({ ...r.plan, additions: [{ ...r.plan.additions[0], text: 'tampered' }] }), r.plan.id);
  expect(() => store.get(r.plan.id, 'MBC')).toThrow('APPROVAL_CORRUPT');
});
it('quota, cooldown, and operation identity are shared across independent connections', async () => {
  const r = await approved(); store.claim(r.plan.id, 'MBC', r.hash, 'actor', now);
  const second = new KeywordAuthority(file);
  try {
    const p = { ...r.plan, id: randomUUID(), sessionId: randomUUID() }; second.save(p, now); second.approve(p.id, 'MBC', hash(p), 'actor', now);
    expect(() => second.claim(p.id, 'MBC', hash(p), 'actor', now)).toThrow('TARGET_COOLDOWN');
    now += 60_000; expect(() => second.claim(p.id, 'MBC', hash(p), 'actor', now)).toThrow('OPERATION_ALREADY_RESERVED');
    second.updatePolicy(2, { ...second.policy(), revision: 3, dailyLimit: 1 }, 'admin', now);
    const q = { ...p, id: randomUUID(), sessionId: randomUUID(), policyRevision: 3, additions: [{ ...p.additions[0], text: 'new text' }] };
    second.save(q, now); second.approve(q.id, 'MBC', hash(q), 'actor', now);
    expect(() => second.claim(q.id, 'MBC', hash(q), 'actor', now)).toThrow('DAILY_QUOTA');
  } finally { second.close(); }
});
// Child bootstrap kept inline: scoped ownership permits NEW tests/supervised-keywords*.ts only.
const childBootstrap = `const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=process.argv[1],ts=require(path.join(root,'node_modules/typescript')),resolve=Module._resolveFilename;
Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?path.join(root,name.slice(2)):name,...args)};
require.extensions['.ts']=function(m,f){m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f)};
const {KeywordAuthority}=require(path.join(root,'lib/supervised-keywords/store.ts'));
const [file,id,company,h,now]=process.argv.slice(2),s=new KeywordAuthority(file);
try{s.claim(id,company,h,'child',Number(now));process.stdout.write('claimed')}catch(e){process.stdout.write(e.code||'FAILED')}finally{s.close()}`;
it('native cross-process race grants one claim and durable restart cannot reclaim crash', async () => {
  const r = await approved();
  const child = () => promisify(execFile)(process.execPath, ['-e', childBootstrap, process.cwd(), file, r.plan.id, 'MBC', r.hash, String(now)]);
  const results = (await Promise.all([child(), child()])).map(r => r.stdout);
  expect(results.sort()).toEqual(['ALREADY_CLAIMED', 'claimed']);
  expect((await service.reconcile('MBC', session.id, r.plan.id, r.hash)).state).toBe('unknown');
  expect(adapter.createExact).not.toHaveBeenCalled(); expect((await child()).stdout).toBe('ALREADY_CLAIMED');
}, 15_000);
it('expired approved TTL and stale context after validate_only cannot claim', async () => {
  const r = await approved(); vi.mocked(adapter.validateExact).mockImplementation(async () => { now += 31_000; });
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'CONTEXT_STALE' }); expect(adapter.createExact).not.toHaveBeenCalled();
  now = r.plan.expiresAt; current.readAt = now;
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toBeDefined();
});
it('role/company revocation after provider validation blocks submission', async () => {
  const r = await approved(); vi.mocked(adapter.validateExact).mockImplementation(async () => { deps.authorize = async () => fail('FORBIDDEN', 403); });
  await expect(service.execute('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'FORBIDDEN' }); expect(adapter.createExact).not.toHaveBeenCalled();
});
it('cross-company, wrong session and hash tampering never submit', async () => {
  const r = await approved();
  await expect(service.execute('MBI', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(service.execute('MBC', randomUUID(), r.plan.id, r.hash)).rejects.toMatchObject({ code: 'APPROVAL_NOT_FOUND' });
  await expect(service.execute('MBC', session.id, r.plan.id, 'b'.repeat(64))).rejects.toMatchObject({ code: 'HASH_MISMATCH' });
  expect(adapter.createExact).not.toHaveBeenCalled();
});
it('malformed provider receipts cannot establish ownership or enable undo', async () => {
  const r = await approved(); vi.mocked(adapter.createExact).mockResolvedValue({ resources: ['customers/0000000000/adGroupCriteria/456~100'] });
  const result = await service.execute('MBC', session.id, r.plan.id, r.hash); expect(result.state).toBe('unknown'); expect(result.resources).toEqual([]);
  expect(adapter.readResources).not.toHaveBeenCalled();
});
it('undo counts against the same daily quota', async () => {
  const r = await executed(); await service.undo('MBC', session.id, r.plan.id, r.hash);
  expect(store.db.prepare('SELECT * FROM keyword_executions').all()).toHaveLength(2);
});
it('policy cannot fabricate verification evidence via extra fields', () => {
  expect(() => store.updatePolicy(2, { ...store.policy(), revision: 3, runtimeVerified: true } as typeof defaultPolicy, 'admin', now)).toThrow();
  expect(store.policy().revision).toBe(2);
});
it('20-item exact batch is verified and undo tolerates reordered readback without changing identity', async () => {
  session.snapshot.candidates = Array.from({ length: 20 }, (_, i) => ({ ...session.snapshot.candidates[0], id: String(i + 1), text: `fixture keyword ${i}` })); session.selectedIds = session.snapshot.candidates.map(c => c.id);
  const r = await executed(); expect(r.state).toBe('verified'); expect(r.resources).toHaveLength(20);
  resources.reverse(); expect((await service.undo('MBC', session.id, r.plan.id, r.hash)).state).toBe('undone'); expect(adapter.createExact).toHaveBeenCalledTimes(1);
});
it('expiry is checked by the atomic authority independently of provider context freshness', async () => {
  const r = await approved(); now = r.plan.expiresAt;
  expect(() => store.claim(r.plan.id, 'MBC', r.hash, 'actor', now)).toThrow('APPROVAL_EXPIRED'); expect(adapter.createExact).not.toHaveBeenCalled();
});
it('undo rechecks the kill switch after reading resource preconditions', async () => {
  const r = await executed();
  vi.mocked(adapter.readResources).mockImplementation(async () => { store.updatePolicy(2, { ...store.policy(), revision: 3, killSwitch: true }, 'admin', now); return structuredClone(resources); });
  await expect(service.undo('MBC', session.id, r.plan.id, r.hash)).rejects.toMatchObject({ code: 'POLICY_BLOCKED' }); expect(adapter.removeCreated).not.toHaveBeenCalled();
});
