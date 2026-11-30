import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DiscoveryStore, discoveryPolicy } from '@/lib/keyword-discovery/persistence';
import { exportSelected } from '@/lib/keyword-discovery/export';
import { snapshot } from './keyword-discovery-fixtures';
const binding = 'a'.repeat(64);
const data = { ...snapshot, candidates: [{ id: '1', text: ' \t=SUM(1,2)', match: 'EXACT' as const, sources: ['user_seed' as const], state: 'exploration' as const, observed: null, historical: null, reasons: [] }] };
let dir: string; let file: string; let store: DiscoveryStore;
const now = Date.parse(snapshot.readAt) + 1000;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'discovery-store-')); file = path.join(dir, 'sessions.json'); store = new DiscoveryStore(file, () => now); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
it('persists normalized actual snapshot, immutable revisions and cold restart', async () => {
  const first = await store.create(data, binding, 'server-user', 'cache-key');
  const second = await store.select('MBC', first.id, binding, 1, ['1'], 'server-user');
  expect(second.revision).toBe(2); expect(second.selectedIds).toEqual(['1']);
  const restarted = new DiscoveryStore(file, () => now);
  expect((await restarted.get('MBC', first.id, binding, 1)).selectedIds).toEqual([]);
  expect((await restarted.get('MBC', first.id, binding)).snapshot).toEqual(data);
  expect(JSON.stringify(second)).not.toContain(binding);
  const result = await promisify(execFile)(process.execPath, [path.resolve('tests/fixtures/keyword-discovery-store-child.cjs'), process.cwd(), file, first.id, 'MBC', binding, 'get']);
  expect(JSON.parse(result.stdout)).toEqual({ revision: 2, selectedIds: ['1'] });
});
it('serializes independent processes: exactly one optimistic update wins', async () => {
  const first = await store.create(data, binding, 'actor', 'key');
  const child = () => promisify(execFile)(process.execPath, [path.resolve('tests/fixtures/keyword-discovery-store-child.cjs'), process.cwd(), file, first.id, 'MBC', binding, 'select']);
  const results = (await Promise.all([child(), child()])).map(r => JSON.parse(r.stdout));
  expect(results.filter(r => r.revision === 2)).toHaveLength(1);
  expect(results.filter(r => r.code === 'REVISION_CONFLICT')).toHaveLength(1);
  expect((await store.get('MBC', first.id, binding)).revision).toBe(2);
});
it('fails closed for malformed store and schema corruption, preserving bytes', async () => {
  for (const corrupt of ['{broken', '{"schemaVersion":1,"sessions":[],"unexpected":true}']) {
    await writeFile(file, corrupt);
    await expect(store.list('MBC', binding)).rejects.toMatchObject({ code: 'STORE_UNAVAILABLE' });
    await expect(store.create(data, binding, 'actor', 'key')).rejects.toMatchObject({ code: 'STORE_UNAVAILABLE' });
    expect(await readFile(file, 'utf8')).toBe(corrupt);
  }
});
it('does not steal an orphan/live lock and preserves data', async () => {
  const first = await store.create(data, binding, 'actor', 'key'); await mkdir(`${file}.lock`);
  await expect(store.select('MBC', first.id, binding, 1, ['1'], 'actor')).rejects.toMatchObject({ code: 'STORE_BUSY' });
  expect((await store.get('MBC', first.id, binding)).revision).toBe(1);
});
it('isolates tenant before binding lookup and invalidates account rebinds', async () => {
  const first = await store.create(data, binding, 'actor', 'key');
  await expect(store.get('MBI', first.id, 'b'.repeat(64))).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' });
  await expect(store.get('MBC', first.id, 'b'.repeat(64))).rejects.toMatchObject({ code: 'BINDING_CHANGED' });
  expect(await store.list('MBC', 'b'.repeat(64))).toEqual([]);
  expect(await store.cached('MBC', 'b'.repeat(64), 'key')).toBeNull();
});
it('bounds cache TTL and stale use explicitly, retains old history', async () => {
  const first = await store.create(data, binding, 'actor', 'key');
  expect(await store.cached('MBC', binding, 'wrong-context')).toBeNull();
  expect((await store.cached('MBC', binding, 'key'))?.id).toBe(first.id);
  const later = new DiscoveryStore(file, () => Date.parse(snapshot.readAt) + discoveryPolicy.cacheMs);
  expect(await later.cached('MBC', binding, 'key')).toBeNull();
  expect((await later.cached('MBC', binding, 'key', true))?.stale).toBe(true);
  expect((await later.list('MBC', binding))).toHaveLength(1);
  const expired = new DiscoveryStore(file, () => Date.parse(snapshot.readAt) + discoveryPolicy.staleMs);
  expect(await expired.cached('MBC', binding, 'key', true)).toBeNull();
});
it('rejects forged/duplicate selections and exports exact stored revision safely', async () => {
  const first = await store.create(data, binding, 'actor', 'key');
  for (const ids of [['forged'], ['1', '1']]) await expect(store.select('MBC', first.id, binding, 1, ids, 'actor')).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
  await store.select('MBC', first.id, binding, 1, ['1'], 'actor');
  const old = await store.get('MBC', first.id, binding, 1); const selected = await store.get('MBC', first.id, binding, 2);
  expect(exportSelected(old.snapshot, new Set(old.selectedIds))).not.toContain('SUM');
  expect(exportSelected(selected.snapshot, new Set(selected.selectedIds))).toContain('"\' \t=SUM(1,2)"');
  await expect(store.select('MBC', first.id, binding, 1, [], 'actor')).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
});
it('refuses revision capacity without silently deleting active history', async () => {
  const first = await store.create(data, binding, 'actor', 'key');
  const raw = JSON.parse(await readFile(file, 'utf8'));
  raw.sessions[0].revisions = Array.from({ length: discoveryPolicy.maxRevisions }, (_, i) => ({ revision: i + 1, savedAt: first.createdAt, actor: 'actor', selectedIds: [] }));
  await writeFile(file, JSON.stringify(raw));
  await expect(store.select('MBC', first.id, binding, discoveryPolicy.maxRevisions, ['1'], 'actor')).rejects.toMatchObject({ code: 'REVISION_CAPACITY' });
  expect((await store.get('MBC', first.id, binding)).revision).toBe(discoveryPolicy.maxRevisions);
});

it('refuses session capacity while keeping every existing scoped session', async () => {
  await store.create(data, binding, 'actor', 'key');
  const raw = JSON.parse(await readFile(file, 'utf8'));
  raw.sessions = Array.from({ length: discoveryPolicy.maxSessions }, () => ({ ...raw.sessions[0], id: randomUUID() }));
  await writeFile(file, JSON.stringify(raw));
  await expect(store.create(data, binding, 'actor', 'key')).rejects.toMatchObject({ code: 'STORE_CAPACITY' });
  expect(await store.list('MBC', binding)).toHaveLength(discoveryPolicy.maxSessions);
});

it.each([false, true])('reopens and exports persisted origin counts, including legacy absence (new=%s)', async withOrigins => {
  const seedCounts = withOrigins ? { requested: 18, processed: 0, userProvided: 2, autoAdded: 16 } : { requested: 18, processed: 0 };
  const first = await store.create({ ...data, seedCounts }, binding, 'actor', 'key');
  const reopened = await new DiscoveryStore(file, () => now).get('MBC', first.id, binding);
  expect(reopened.snapshot.seedCounts).toEqual(seedCounts);
  const selected = await store.select('MBC', first.id, binding, 1, ['1'], 'actor');
  expect(exportSelected(selected.snapshot, new Set(selected.selectedIds))).toContain('SUM');
  expect((await store.get('MBC', first.id, binding)).snapshot.seedCounts).toEqual(seedCounts);
});
