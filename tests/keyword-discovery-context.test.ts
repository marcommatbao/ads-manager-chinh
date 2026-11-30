import { it, expect, vi } from 'vitest';
import { readContext } from '@/lib/keyword-discovery/context';
import { input, targetRow } from './keyword-discovery-fixtures';
it('denies wrong account, parent, channel, and missing target', async () => {
  for (const rows of [[], [{ ...targetRow, customer: { id: '9999999999' } }], [{ ...targetRow, campaign: { ...targetRow.campaign, id: '999' } }], [{ ...targetRow, ad_group: { id: '999' } }], [{ ...targetRow, campaign: { ...targetRow.campaign, advertising_channel_type: 'PERFORMANCE_MAX' } }]]) {
    const p = { customerId: '1234567890', query: vi.fn().mockResolvedValue(rows), ideas: vi.fn() };
    await expect(readContext(p, input)).rejects.toThrow(); expect(p.query).toHaveBeenCalledTimes(1); expect(p.ideas).not.toHaveBeenCalled();
  }
});
it('never substitutes default targeting when unavailable', async () => {
  const p = { customerId: '1234567890', query: vi.fn().mockResolvedValueOnce([targetRow]).mockRejectedValueOnce(new Error('secret')), ideas: vi.fn() };
  const r = await readContext(p, input); expect(r.context.currency).toBe('USD'); expect(r.context.locations).toEqual([]); expect(r.targeting.quality).toBe('partial'); expect(JSON.stringify(r)).not.toContain('secret');
});

it.each([
  { locations: 0, languages: 1, excluded: 0, network: true, reason: 'PLANNER_INCLUDED_LOCATIONS_MISSING' },
  { locations: 11, languages: 1, excluded: 0, network: true, reason: 'PLANNER_INCLUDED_LOCATIONS_TOO_MANY' },
  { locations: 1, languages: 0, excluded: 0, network: true, reason: 'PLANNER_LANGUAGE_MISSING' },
  { locations: 1, languages: 2, excluded: 0, network: true, reason: 'PLANNER_MULTIPLE_LANGUAGES' },
  { locations: 1, languages: 1, excluded: 17, network: true, reason: 'PLANNER_EXCLUDED_LOCATIONS_UNSUPPORTED' },
  { locations: 1, languages: 1, excluded: 0, network: false, reason: 'PLANNER_NETWORK_UNKNOWN' },
])('provides stable diagnostic $reason while retaining aggregate guard', async test => {
  const criteria = [
    ...Array.from({ length: test.locations }, (_, i) => ({ campaign_criterion: { location: { geo_target_constant: `geoTargetConstants/${i + 1}` } } })),
    ...Array.from({ length: test.languages }, (_, i) => ({ campaign_criterion: { language: { language_constant: `languageConstants/${1000 + i}` } } })),
    ...Array.from({ length: test.excluded }, (_, i) => ({ campaign_criterion: { negative: true, location: { geo_target_constant: `geoTargetConstants/${i + 20}` } } })),
  ];
  const row = test.network ? targetRow : { ...targetRow, campaign: { ...targetRow.campaign, network_settings: {} } };
  const p = { customerId: '1234567890', query: vi.fn().mockResolvedValueOnce([row]).mockResolvedValueOnce(criteria), ideas: vi.fn() };
  const result = await readContext(p, input);
  expect(result.targeting.quality).toBe('partial');
  expect(result.targeting.reasons).toEqual(['PLANNER_TARGETING_UNSUPPORTED', test.reason]);
});
