import { describe, it, expect } from 'vitest';
import { planCandidates } from '@/lib/keyword-discovery/plan';
import { discoverySchema, identity } from '@/lib/keyword-discovery/schema';
import { input } from './keyword-discovery-fixtures';
const kw = { text: 'hosting', match: 'EXACT', status: 'PAUSED', targetId: '456', negative: false };
describe('discovery candidates', () => {
  it('preserves null, zero, source provenance and historical distinction', () => {
    const [c] = planCandidates(['hosting'], [kw], [{ text: 'hosting', clicks: 0, conversions: null, cost: 0 }], [{ text: 'hosting', avgMonthlySearches: 0, bidLow: null, bidHigh: 0, competition: null, closeVariants: ['hostings'] }], '456', true, []);
    expect(c.sources).toEqual(['user_seed', 'existing_keyword', 'observed_query', 'planner_idea']);
    expect(c.state).toBe('paused_present'); expect(c.observed?.conversions).toBeNull(); expect(c.historical?.avgMonthlySearches).toBe(0); expect(c.historical?.bidLow).toBeNull();
  });
  it('uses exact target/match and keeps paused, negatives and duplicates', () => {
    expect(planCandidates(['hosting'], [{ ...kw, targetId: '999' }], [], [], '456', true, [])[0].state).toBe('exploration');
    expect(planCandidates(['hosting'], [{ ...kw, match: 'PHRASE' }], [], [], '456', true, [])[0].state).toBe('exploration');
    expect(planCandidates(['hosting'], [kw], [], [], '456', true, [{ ...kw, negative: true }])[0].state).toBe('negative_conflict');
    expect(planCandidates(['hosting'], [{ ...kw, negative: true }], [], [], '456', false, [])[0].state).toBe('review_required');
    const [c] = planCandidates([], [], [{ text: 'hosting', clicks: 1, cost: 2, conversions: 1 }, { text: 'HOSTING', clicks: 1, cost: 2, conversions: 1 }], [], '456', true, []);
    expect(c.observed?.conversions).toBe(1); expect(c.reasons).toContain('DUPLICATE_OBSERVATION_REVIEW');
  });
  it('preserves conservative Unicode and punctuation identities', () => { expect(identity('  Tên   Miền.VN ')).toBe('tên miền.vn'); expect(identity('a-b')).not.toBe(identity('a b')); expect(identity('café')).not.toBe(identity('cafe')); expect(identity('Ａ')).not.toBe(identity('A')); });
  it('rejects oversized seeds, numeric coercion, extra fields and invalid dates', () => {
    expect(discoverySchema.safeParse(input).success).toBe(true);
    for (const patch of [{ company: '' }, { campaignId: 123 }, { campaignId: '1 OR 1=1' }, { targetId: '-1' }, { seeds: Array(21).fill('x') }, { seeds: ['x'.repeat(81)] }, { from: '2026-02-30' }, { to: '2026-05-01' }, { from: '2026-01-31' }, { customerId: 'evil' }]) expect(discoverySchema.safeParse({ ...input, ...patch }).success).toBe(false);
    expect(discoverySchema.safeParse({ ...input, campaignId: '9007199254740993' }).success).toBe(true);
  });
});
