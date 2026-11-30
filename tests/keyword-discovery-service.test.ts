import { it, expect, vi } from 'vitest';
import { discover } from '@/lib/keyword-discovery/service';
import { input, targetRow } from './keyword-discovery-fixtures';
it('composes a bounded read-only slice with partial source failures and local quota', async () => {
  const query = vi.fn(async (q: string) => {
    if (q.includes('FROM ad_group WHERE')) return [{ ...targetRow, customer: { ...targetRow.customer, id: '1111111111' } }];
    if (q.includes("IN ('LOCATION', 'LANGUAGE')")) return [{ campaign_criterion: { location: { geo_target_constant: 'geoTargetConstants/2704' } } }, { campaign_criterion: { language: { language_constant: 'languageConstants/1040' } } }];
    if (q.includes('FROM search_term_view')) return [{ search_term_view: { search_term: 'hosting' }, metrics: { clicks: 2, conversions: 1, cost_micros: 1000000 } }];
    if (q.includes('FROM ad_group_criterion')) throw new Error('secret');
    return [];
  });
  const ideas = vi.fn().mockResolvedValue({ results: [{ text: 'new hosting', keyword_idea_metrics: {} }] });
  const p = { customerId: '1111111111', query, ideas };
  const r = await discover(input, p); expect(r.partial).toBe(true); expect(r.candidates.find(c => c.text === 'hosting')?.state).toBe('review_required'); expect(r.sources.inventory.quality).toBe('unavailable'); expect(query).toHaveBeenCalledTimes(7); expect(ideas).toHaveBeenCalledTimes(1); expect(r.capabilities).toEqual({ readOnly: true, apply: false }); expect(JSON.stringify(r)).not.toContain('secret');
  await discover(input, p); await discover(input, p); await expect(discover(input, p)).rejects.toThrow('RATE_LIMITED'); expect(query).toHaveBeenCalledTimes(21);
});

it('reports 2 deduplicated user + 16 inventory seeds = 18 planned, with zero processed for blocked context', async () => {
  const query = vi.fn(async (q: string) => {
    if (q.includes('FROM ad_group WHERE')) return [targetRow];
    if (q.includes("IN ('LOCATION', 'LANGUAGE')")) return [
      { campaign_criterion: { location: { geo_target_constant: 'geoTargetConstants/2704' } } },
      ...['1000', '1040'].map(id => ({ campaign_criterion: { language: { language_constant: `languageConstants/${id}` } } })),
      ...Array.from({ length: 17 }, (_, i) => ({ campaign_criterion: { negative: true, location: { geo_target_constant: `geoTargetConstants/${i + 1}` } } })),
    ];
    if (q.includes('FROM ad_group_criterion')) return [
      ...['HOSTING', ...Array.from({ length: 16 }, (_, i) => `inventory ${i}`)].map(text => ({ ad_group: { id: input.targetId }, ad_group_criterion: { keyword: { text, match_type: 'EXACT' }, status: 'ENABLED', negative: false } })),
      { ad_group_criterion: { keyword: { text: 'negative seed' }, negative: true } },
    ];
    return [];
  });
  const ideas = vi.fn();
  const result = await discover({ ...input, seeds: ['hosting', ' HOSTING ', 'domain'] }, { customerId: '1234567890', query, ideas });
  expect(result.seedCounts).toEqual({ requested: 18, processed: 0, userProvided: 2, autoAdded: 16 });
  expect(result.context.languages).toEqual(['languageConstants/1000', 'languageConstants/1040']);
  expect(result.context.excludedLocations).toHaveLength(17);
  expect(result.sources.targeting.reasons).toEqual(['PLANNER_TARGETING_UNSUPPORTED', 'PLANNER_MULTIPLE_LANGUAGES', 'PLANNER_EXCLUDED_LOCATIONS_UNSUPPORTED']);
  expect(result.sources.planner.reasons).toContain('PLANNER_CONTEXT_UNSUPPORTED');
  expect(ideas).not.toHaveBeenCalled();
});
