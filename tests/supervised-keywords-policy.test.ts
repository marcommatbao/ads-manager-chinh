import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KeywordAuthority } from '@/lib/supervised-keywords/store';
import { defaultPolicy } from '@/lib/supervised-keywords/model';
const m = vi.hoisted(() => ({ user: vi.fn(), authority: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getCurrentUser: m.user }));
vi.mock('@/lib/supervised-keywords/runtime', () => ({ keywordAuthority: m.authority }));
import { GET, PUT } from '@/app/api/settings/keyword-execution/route';
let store: KeywordAuthority;
beforeEach(() => { store = new KeywordAuthority(':memory:'); m.authority.mockReturnValue(store); m.user.mockResolvedValue({ id: 'trusted-admin', role: 'super_admin' }); });
afterEach(() => store.close());
function req(body: unknown) { return new Request('https://fixture.invalid/api/settings/keyword-execution', { method: 'PUT', headers: { origin: 'https://fixture.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
it.each([null, { id: 'member', role: 'admin' }, { id: 'member', role: 'super_admin', mustChangePassword: true }, { id: 'seo_external', role: 'super_admin' }])('policy writes require trusted super_admin: %j', async user => {
  m.user.mockResolvedValue(user); expect([401, 403]).toContain((await PUT(req({}))).status); expect(store.policy().revision).toBe(1);
});
it('persists CAS revisions and never attests runtime from enabled boolean', async () => {
  const { revision: _, ...policy } = { ...defaultPolicy, enabled: true, killSwitch: false, targets: [{ company: 'MBC', account: '1234567890', campaign: '123', adGroup: '456' }] };
  void _;
  const result = await PUT(req({ expectedRevision: 1, policy })); expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ policy: { enabled: true, revision: 2 }, runtimeGate: 'EXECUTION_COORDINATION_UNVERIFIED' });
  expect((await PUT(req({ expectedRevision: 1, policy }))).status).toBe(409);
  expect(await (await GET()).json()).toMatchObject({ policy: { revision: 2 }, runtimeGate: 'EXECUTION_COORDINATION_UNVERIFIED' });
});
it('rejects injected gate/evidence flags and invalid scope', async () => {
  const { revision: _, ...policy } = defaultPolicy; void _;
  for (const altered of [{ ...policy, verified: true }, { ...policy, targets: [{ company: 'MBC', account: 'wrong', campaign: '123', adGroup: '456' }] }]) expect((await PUT(req({ expectedRevision: 1, policy: altered }))).status).toBe(400);
});
it('only current authenticated super_admin may view or change policy', async () => {
  for (const user of [null, { id: 'admin', role: 'admin' }, { id: 'seo_external', role: 'super_admin' }, { id: 'admin', role: 'super_admin', mustChangePassword: true }]) {
    m.user.mockResolvedValue(user); expect((await GET()).status).toBe(user ? 403 : 401);
    expect((await PUT(req({ expectedRevision: 1, policy: { ...defaultPolicy, revision: undefined } }))).status).toBe(user ? 403 : 401);
  }
});
it('revisioned durable admin enable remains unverified and rejects replay/evidence flags', async () => {
  const { revision: _revision, ...policy } = defaultPolicy; void _revision;
  const body = { expectedRevision: 1, policy: { ...policy, enabled: true, killSwitch: false, targets: [{ company: 'MBC', account: '1234567890', campaign: '123', adGroup: '456' }] } };
  const first = await PUT(req(body)); expect(first.status).toBe(200); expect(await first.json()).toMatchObject({ policy: { revision: 2, enabled: true }, runtimeGate: 'EXECUTION_COORDINATION_UNVERIFIED' });
  expect((await PUT(req(body))).status).toBe(409);
  expect((await PUT(req({ ...body, policy: { ...body.policy, runtimeVerified: true } }))).status).toBe(400);
  expect((await GET()).status).toBe(200);
});
