import { it, expect, vi } from 'vitest';
import { planner } from '@/lib/keyword-discovery/planner';
import { context, complete } from './keyword-discovery-fixtures';
it('uses campaign targeting and preserves missing vs zero in customer currency', async () => {
  const p = { customerId: context.customerId, query: vi.fn(), ideas: vi.fn().mockResolvedValue({ results: [{ text: 'hosting', close_variants: ['hostings'], keyword_idea_metrics: { avg_monthly_searches: 0, low_top_of_page_bid_micros: 0, high_top_of_page_bid_micros: 1234567 } }] }) };
  const r = await planner(p, context, ['hosting'], complete); expect(r.rows[0]).toMatchObject({ avgMonthlySearches: 0, bidLow: 0, bidHigh: 1.234567, competition: null }); expect(p.ideas).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ language: context.languages[0], geo_target_constants: context.locations, keyword_plan_network: context.network, keyword_seed: { keywords: ['hosting'] } })); expect(r.source.quality).toBe('partial');
});
it('skips unsupported targeting and sanitizes provider failure', async () => {
  const p = { customerId: context.customerId, query: vi.fn(), ideas: vi.fn().mockRejectedValue(new Error('access_token=secret')) };
  expect((await planner(p, { ...context, locations: [] }, ['x'], complete)).processed).toBe(0); expect(p.ideas).not.toHaveBeenCalled();
  expect((await planner(p, context, ['x'], complete)).source.quality).toBe('unavailable'); expect(JSON.stringify(await planner(p, context, ['x'], complete))).not.toContain('secret');
});
