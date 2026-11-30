import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const fake = vi.hoisted(() => ({ user: vi.fn(), provider: vi.fn(), route: vi.fn(() => true) }));
vi.mock('@/lib/google-ads-client', () => ({ getGoogleAdsCustomer: vi.fn(), GOOGLE_CUSTOMER_IDS: {} }));
vi.mock('@/lib/auth', () => ({ getCurrentUser: fake.user }));
vi.mock('@/lib/companies/registry', () => ({ isCompany: (c: string) => ['MBC', 'MBI'].includes(c), companyIds: () => ['MBC', 'MBI'] }));
vi.mock('@/lib/tenants/resolver', () => ({ companyToTenantId: (c: string) => c.toLowerCase(), tenantIdToCompany: (t: string) => t.toUpperCase() }));
vi.mock('@/lib/rbac/tenant-access', async original => ({ ...await original<typeof import('@/lib/rbac/tenant-access')>(), tenantAwareCanAccessRoute: fake.route }));
vi.mock('@/lib/keyword-discovery/provider', async original => ({ ...await original<typeof import('@/lib/keyword-discovery/provider')>(), readProvider: fake.provider }));
import { GET } from '@/app/api/google/keyword-discovery/targets/route';
import { listTargets } from '@/lib/keyword-discovery/targets';
import { admitRead } from '@/lib/keyword-discovery/admission';
let account = 0;
const parent = (customer: string) => ({ customer: { id: customer }, campaign: { id: '123', status: 'ENABLED', advertising_channel_type: 'SEARCH' } });
function provider() {
  const customerId = String(++account);
  return { customerId, query: vi.fn().mockResolvedValueOnce([parent(customerId)]).mockResolvedValueOnce([{ ...parent(customerId), ad_group: { id: '90071992547409931234', name: 'Paused', status: 'PAUSED' } }]), ideas: vi.fn() };
}
const request = (query = 'company=MBC&campaignId=123') => new NextRequest(`http://localhost/api/google/keyword-discovery/targets?${query}`);
beforeEach(() => { vi.clearAllMocks(); fake.user.mockResolvedValue({ role: 'viewer_mbc', companies: ['MBC'] }); fake.route.mockReturnValue(true); fake.provider.mockReturnValue(provider()); });
it('uses real authorization intersection; rejects auth/password/tenant/module before provider', async () => {
  fake.user.mockResolvedValueOnce(null); expect((await GET(request())).status).toBe(401);
  fake.user.mockResolvedValueOnce({ role: 'viewer_mbc', companies: ['MBC'], mustChangePassword: true }); expect((await GET(request())).status).toBe(403);
  expect((await GET(request('company=MBI&campaignId=123'))).status).toBe(403);
  fake.route.mockReturnValueOnce(false); expect((await GET(request())).status).toBe(403);
  expect(fake.provider).not.toHaveBeenCalled();
});
it.each(['company=MBC&campaignId=0', 'company=MBC&campaignId=1&campaignId=2', 'company=MBC&campaignId=1&customerId=2', 'company=MBC', 'company=mbc&campaignId=123'])('strict query %s', async query => {
  expect((await GET(request(query))).status).toBe(400); expect(fake.provider).not.toHaveBeenCalled();
});
it('returns bounded read-only targets with string IDs, actual source time and no-store', async () => {
  const p = provider(); fake.provider.mockReturnValue(p);
  const response = await GET(request()); const body = await response.json();
  expect(response.status).toBe(200); expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(body.data.targets[0]).toEqual({ id: '90071992547409931234', name: 'Paused', status: 'PAUSED' });
  expect(body.data.source).toEqual({ quality: 'complete', readAt: body.data.checkedAt, reasons: [] });
  expect(Number.isFinite(Date.parse(body.data.checkedAt))).toBe(true);
  expect(p.query.mock.calls[1][0]).toContain("ad_group.status IN ('ENABLED', 'PAUSED')");
  expect(p.query.mock.calls[1][0]).toContain('LIMIT 501'); expect(p.ideas).not.toHaveBeenCalled();
});
it('marks cap and permits empty without inventing missing rows', async () => {
  const p = provider(); p.query.mockReset().mockResolvedValueOnce([parent(p.customerId)]).mockResolvedValueOnce(Array.from({ length: 501 }, (_, i) => ({ ...parent(p.customerId), ad_group: { id: String(i + 1), status: 'ENABLED' } })));
  const data = await listTargets({ company: 'MBC', campaignId: '123' }, p);
  expect(data.targets).toHaveLength(500); expect(data.partial).toBe(true); expect(data.source.reasons).toEqual(['TARGET_CAP']);
  const empty = provider(); empty.query.mockReset().mockResolvedValueOnce([parent(empty.customerId)]).mockResolvedValueOnce([]);
  expect((await listTargets({ company: 'MBC', campaignId: '123' }, empty)).targets).toEqual([]);
});
it.each(['customer', 'campaign', 'removed', 'channel', 'child'])('fails closed on %s scope', async kind => {
  const p = provider(); const row = parent(p.customerId);
  if (kind === 'customer') row.customer.id = 'other';
  if (kind === 'campaign') row.campaign.id = '456';
  if (kind === 'removed') row.campaign.status = 'REMOVED';
  if (kind === 'channel') row.campaign.advertising_channel_type = 'DISPLAY';
  p.query.mockReset().mockResolvedValueOnce([row]).mockResolvedValueOnce([{ ...parent('other'), ad_group: { id: '1', status: 'ENABLED' } }]);
  await expect(listTargets({ company: 'MBC', campaignId: '123' }, p)).rejects.toThrow();
  expect(p.query).toHaveBeenCalledTimes(kind === 'child' ? 2 : 1);
});
it('sanitizes failure and shares active/start quota with discovery admission', async () => {
  const p = provider(); p.query.mockReset().mockRejectedValue(new Error('token=secret')); fake.provider.mockReturnValue(p);
  const response = await GET(request()); expect(response.status).toBe(503); expect(await response.text()).not.toContain('secret');
  const release = admitRead(p.customerId);
  expect((await GET(request())).status).toBe(429); release();
  await GET(request()); const capped = await GET(request()); expect(capped.status).toBe(429); expect(capped.headers.get('Retry-After')).toBe('60');
});
