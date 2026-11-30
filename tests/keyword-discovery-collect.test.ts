import { it, expect, vi } from 'vitest';
import { collect, ROW_CAP } from '@/lib/keyword-discovery/collect';
import { input } from './keyword-discovery-fixtures';
it('collects enabled/paused/negative scoped inventory and marks caps/privacy/missing negatives', async () => {
  const row = { ad_group: { id: '456' }, ad_group_criterion: { keyword: { text: 'hosting', match_type: 'EXACT' }, status: 'PAUSED', negative: true } };
  const p = { customerId: '1234567890', query: vi.fn().mockResolvedValueOnce(Array(ROW_CAP + 1).fill(row)).mockResolvedValueOnce([{ search_term_view: { search_term: 'query' }, metrics: { clicks: 0, conversions: null } }]).mockRejectedValueOnce(new Error('token')), ideas: vi.fn() };
  const r = await collect(p, input); expect(r.inventory[0]).toMatchObject({ status: 'PAUSED', negative: true, match: 'EXACT' }); expect(r.inventory).toHaveLength(ROW_CAP); expect(r.sources.inventory.quality).toBe('partial'); expect(r.sources.negatives.quality).toBe('unavailable'); expect(r.observed[0]).toMatchObject({ clicks: 0, conversions: null, cost: null }); expect(r.sources.observed.quality).toBe('partial'); expect(JSON.stringify(r)).not.toContain('token');
  for (const [q] of p.query.mock.calls) { if (!q.includes('customer_negative_criterion')) expect(q).toContain('campaign.id = 123'); expect(q).toMatch(/LIMIT (501|101)$/); expect(q).not.toMatch(/mutate|INSERT|UPDATE/i); }
});
