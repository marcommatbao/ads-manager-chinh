import { it, expect, vi } from 'vitest';
const fake = vi.hoisted(() => ({ search: vi.fn(), ideas: vi.fn(), getCustomer: vi.fn(), loadService: vi.fn() }));
vi.mock('@/lib/google-ads-client', () => ({ GOOGLE_CUSTOMER_IDS: { MBC: '123-456-7890' }, getGoogleAdsCustomer: fake.getCustomer }));
import { readProvider } from '@/lib/keyword-discovery/provider';
it('exposes read methods only and bounds pagination, timeout and retries on same connector', async () => {
  fake.loadService.mockReturnValue({ search: fake.search, generateKeywordIdeas: fake.ideas });
  fake.getCustomer.mockReturnValue({ loadService: fake.loadService, callHeaders: { 'developer-token': 'fixture-only' }, mutateResources: () => { throw new Error('forbidden'); } });
  fake.search.mockResolvedValue([[], null, {}]); fake.ideas.mockResolvedValue([[{ text: 'hosting' }], { page_token: 'next' }, {}]);
  const p = readProvider('MBC'); expect(Object.keys(p).sort()).toEqual(['customerId', 'ideas', 'query']);
  await p.query('SELECT campaign.id FROM campaign LIMIT 2');
  const r = await p.ideas({ customer_id: p.customerId, language: 'languageConstants/1040', geo_target_constants: ['geoTargetConstants/2704'], keyword_plan_network: 'GOOGLE_SEARCH', keyword_seed: { keywords: ['hosting'] }, page_size: 100 });
  expect(r).toMatchObject({ next_page_token: 'more' });
  for (const mock of [fake.search, fake.ideas]) expect(mock.mock.calls[0][1]).toMatchObject({ autoPaginate: false, timeout: 15000, retry: null });
  fake.search.mockResolvedValueOnce([[], { page_token: 'unexpected' }, {}]); await expect(p.query('SELECT campaign.id FROM campaign LIMIT 2')).rejects.toThrow('Incomplete source');
  expect(() => readProvider('unknown')).toThrow('CONNECTOR_UNAVAILABLE');
});
