import { beforeEach, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
const fake = vi.hoisted(() => ({ user: vi.fn(), authorize: vi.fn(), provider: vi.fn(), discover: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getCurrentUser: fake.user }));
vi.mock('@/lib/keyword-discovery/access', () => ({ authorizeDiscovery: fake.authorize }));
vi.mock('@/lib/keyword-discovery/provider', () => ({ readProvider: fake.provider }));
vi.mock('@/lib/keyword-discovery/sessions', () => ({ createSession: fake.discover, currentBinding: vi.fn() }));
import { POST } from '@/app/api/google/keyword-discovery/route';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
import { input, snapshot } from './keyword-discovery-fixtures';
const request = (body: unknown) => new NextRequest('http://localhost/api/google/keyword-discovery', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
beforeEach(() => { vi.resetAllMocks(); fake.user.mockResolvedValue({ id: 'actor-1', role: 'viewer_mbc' }); fake.provider.mockReturnValue({}); fake.discover.mockResolvedValue({ id: 'session', revision: 1, snapshot, selectedIds: [] }); });
it('rejects unauthenticated, malformed and forbidden input before creating provider', async () => {
  fake.user.mockResolvedValueOnce(null); expect((await POST(request(input))).status).toBe(401);
  expect((await POST(request({ ...input, company: undefined }))).status).toBe(400);
  fake.authorize.mockImplementationOnce(() => { throw new DiscoveryError('FORBIDDEN', 403); }); expect((await POST(request(input))).status).toBe(403);
  expect(fake.provider).not.toHaveBeenCalled(); expect(fake.discover).not.toHaveBeenCalled();
});
it('rejects password-change sessions and client mutation fields without provider access', async () => {
  fake.user.mockResolvedValueOnce({ role: 'viewer_mbc', mustChangePassword: true });
  expect((await POST(request(input))).status).toBe(403);
  expect((await POST(request({ ...input, apply: true, actor: 'forged' }))).status).toBe(400);
  expect(fake.authorize).not.toHaveBeenCalled();
  expect(fake.provider).not.toHaveBeenCalled();
  expect(fake.discover).not.toHaveBeenCalled();
});
it('returns no-store snapshot and safe errors/retry headers', async () => {
  const r = await POST(request(input)); expect(r.status).toBe(200); expect(r.headers.get('Cache-Control')).toContain('no-store'); expect((await r.json()).data.capabilities.apply).toBe(false); expect(fake.discover).toHaveBeenCalledWith(input, 'actor-1');
  fake.discover.mockRejectedValueOnce(new Error('token=secret')); const error = await POST(request(input)); expect(error.status).toBe(503); expect(JSON.stringify(await error.json())).not.toContain('secret');
  fake.discover.mockRejectedValueOnce(new DiscoveryError('RATE_LIMITED', 429)); const quota = await POST(request(input)); expect(quota.status).toBe(429); expect(quota.headers.get('Retry-After')).toBe('60');
  expect((await POST(request({ ...input, seeds: ['x'.repeat(9000)] }))).status).toBe(413);
});
