import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DiscoveryStore } from '@/lib/keyword-discovery/persistence';
import { snapshot } from './keyword-discovery-fixtures';
const fake = vi.hoisted(() => ({ user: vi.fn(), access: vi.fn(), store: null as unknown as DiscoveryStore }));
vi.mock('@/lib/auth', () => ({ getCurrentUser: fake.user }));
vi.mock('@/lib/rbac/tenant-access', () => ({ tenantAwareCanAccessRoute: fake.access }));
vi.mock('@/lib/keyword-discovery/persistence', async original => ({ ...await original<typeof import('@/lib/keyword-discovery/persistence')>(), discoveryStore: new Proxy({}, { get: (_, key) => { const value = Reflect.get(fake.store, key); return typeof value === 'function' ? value.bind(fake.store) : value; } }) }));
import { GET, PUT } from '@/app/api/settings/keyword-discovery/route';
let dir: string; let file: string; let now: number;
const binding = 'a'.repeat(64);
beforeEach(async () => {
  vi.clearAllMocks(); dir = await mkdtemp(path.join(os.tmpdir(), 'discovery-policy-')); file = path.join(dir, 'sessions.json'); now = Date.parse(snapshot.readAt) + 1000;
  fake.store = new DiscoveryStore(file, () => now); fake.user.mockResolvedValue({ id: 'admin-server', role: 'super_admin' }); fake.access.mockReturnValue(true);
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
const put = (body: object, origin = 'http://localhost') => PUT(new Request('http://localhost/api/settings/keyword-discovery', { method: 'PUT', headers: { origin }, body: JSON.stringify(body) }));
it('uses server role/module gates before reading or modifying policy', async () => {
  const read = vi.spyOn(fake.store, 'policy');
  fake.user.mockResolvedValue(null); expect((await GET()).status).toBe(401);
  for (const user of [{ id: 'ordinary', role: 'admin' }, { id: 'seo_1', role: 'super_admin' }, { id: 'admin', role: 'super_admin', mustChangePassword: true }]) {
    fake.user.mockResolvedValue(user); expect((await GET()).status).toBe(403);
  }
  fake.user.mockResolvedValue({ id: 'admin', role: 'super_admin' }); fake.access.mockReturnValue(false);
  expect((await GET()).status).toBe(403); expect(read).not.toHaveBeenCalled();
});
it('bounds policy, enforces origin, strict fields and CAS; persists atomic actor audit across restart', async () => {
  const policy = { cacheMs: 60_000, retentionMs: 86_400_000 };
  expect((await put({ expectedRevision: 1, policy }, 'http://other')).status).toBe(403);
  expect((await put({ expectedRevision: 1, policy: { ...policy, cacheMs: 0 } })).status).toBe(400);
  expect((await put({ expectedRevision: 1, policy, actor: 'forged' })).status).toBe(400);
  const results = await Promise.all([put({ expectedRevision: 1, policy }), put({ expectedRevision: 1, policy })]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect(await new DiscoveryStore(file).policy()).toEqual({ ...policy, revision: 2 });
  const raw = JSON.parse(await readFile(file, 'utf8')); expect(raw.policyAudit).toHaveLength(1); expect(raw.policyAudit[0].actor).toBe('admin-server');
});
it('reads legacy v1 unchanged and never revives expired evidence with larger TTL', async () => {
  const first = await fake.store.create(snapshot, binding, 'actor', 'key');
  const raw = JSON.parse(await readFile(file, 'utf8')); delete raw.sessions[0].expiresAt; await writeFile(file, JSON.stringify(raw));
  now = Date.parse(snapshot.readAt) + 900_000;
  expect((await fake.store.get('MBC', first.id, binding)).stale).toBe(true);
  await fake.store.updatePolicy(1, { cacheMs: 3_600_000, retentionMs: 86_400_000 }, 'admin');
  const reopened = await new DiscoveryStore(file, () => now).get('MBC', first.id, binding);
  expect(reopened.expiresAt).toBe(first.expiresAt); expect(reopened.executionEligible).toBe(false); expect(reopened.stale).toBe(true);
  expect(await fake.store.cached('MBC', binding, 'key')).toBeNull();
  expect(reopened.snapshot).toEqual(snapshot);
});
it('tightening then increasing TTL cannot undo the stricter expiry, including cache-derived sessions', async () => {
  const first = await fake.store.create(snapshot, binding, 'actor', 'key');
  await fake.store.updatePolicy(1, { cacheMs: 60_000, retentionMs: 86_400_000 }, 'admin');
  await fake.store.updatePolicy(2, { cacheMs: 3_600_000, retentionMs: 86_400_000 }, 'admin');
  const cached = await fake.store.cached('MBC', binding, 'key');
  const copy = await fake.store.create(cached!.snapshot, binding, 'actor', 'key', cached!.expiresAt);
  now = Date.parse(snapshot.readAt) + 60_000;
  expect((await fake.store.get('MBC', first.id, binding)).stale).toBe(true);
  expect((await fake.store.get('MBC', copy.id, binding)).stale).toBe(true);
});
it('retention flags review without deleting or rewriting historical snapshots', async () => {
  const first = await fake.store.create(snapshot, binding, 'actor', 'key');
  await fake.store.updatePolicy(1, { cacheMs: 60_000, retentionMs: 86_400_000 }, 'admin');
  now += 86_400_000;
  expect((await fake.store.list('MBC', binding))[0].archiveDue).toBe(true);
  expect((await fake.store.get('MBC', first.id, binding)).snapshot).toEqual(snapshot);
});
it('malformed policy fails closed preserving original bytes', async () => {
  const raw = '{"schemaVersion":1,"sessions":[],"policy":{"revision":1,"cacheMs":0,"retentionMs":1}}'; await writeFile(file, raw);
  await expect(fake.store.updatePolicy(1, { cacheMs: 60_000, retentionMs: 86_400_000 }, 'admin')).rejects.toMatchObject({ code: 'STORE_UNAVAILABLE' });
  expect(await readFile(file, 'utf8')).toBe(raw);
});
