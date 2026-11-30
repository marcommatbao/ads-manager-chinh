import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; role: string; companies: string[] }, source: vi.fn(), open: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => mocks.user }));
vi.mock('@/lib/creative-brief/store', () => ({ getDraft: mocks.source }));
vi.mock('@/lib/experiments/store', () => ({ ExperimentStore: class { constructor() { mocks.open(); } }, view: vi.fn() }));
import { GET, POST } from '@/app/api/experiments/route';
import { boundedBody } from '@/lib/experiments/http';
beforeEach(() => { mocks.user = null; mocks.source.mockClear(); mocks.open.mockClear(); });
it('denies missing session and foreign company before source or SQLite access', async () => {
  expect((await GET(new NextRequest('http://localhost/api/experiments?company=MBC&briefId=b'))).status).toBe(401);
  mocks.user = { id: 'actor', role: 'admin_mbc', companies: ['ALL'] };
  expect((await GET(new NextRequest('http://localhost/api/experiments?company=MBI&briefId=b'))).status).toBe(403);
  expect(mocks.source).not.toHaveBeenCalled(); expect(mocks.open).not.toHaveBeenCalled();
});
it('denies viewer writes and actor forgery without opening source or store', async () => {
  mocks.user = { id: 'actor', role: 'viewer_mbc', companies: ['ALL'] };
  const body = { action: 'accept', company: 'MBC', id: '00000000-0000-4000-8000-000000000000', expectedRevision: 1, hypothesisHash: 'a'.repeat(64) };
  const request = (payload: unknown) => new NextRequest('http://localhost/api/experiments', { method: 'POST', body: JSON.stringify(payload) });
  expect((await POST(request(body))).status).toBe(403);
  expect((await POST(request({ ...body, actorId: 'forged' }))).status).toBe(400);
  expect(mocks.source).not.toHaveBeenCalled(); expect(mocks.open).not.toHaveBeenCalled();
});
it('rejects unregistered company even for platform admin before sources', async () => {
  mocks.user = { id: 'admin', role: 'super_admin', companies: ['ALL'] };
  expect((await GET(new NextRequest('http://localhost/api/experiments?company=UNKNOWN&briefId=b'))).status).toBe(400);
  expect(mocks.source).not.toHaveBeenCalled(); expect(mocks.open).not.toHaveBeenCalled();
});
it('bounds actual streamed bytes, independent of content-length', async () => {
  const request = new Request('http://localhost', { method: 'POST', body: JSON.stringify({ text: 'x'.repeat(12000) }) });
  await expect(boundedBody(request)).rejects.toMatchObject({ status: 413 });
});
