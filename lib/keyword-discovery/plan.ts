import type { Candidate, Historical, InventoryKeyword, Observed } from '@/types/keyword-discovery';
import { identity } from './schema';
export function planCandidates(seeds: string[], inventory: InventoryKeyword[], observed: Observed[], historical: Historical[], targetId: string, inventoryComplete: boolean, negatives: InventoryKeyword[]): Candidate[] {
  const candidates = new Map<string, Candidate>();
  function add(text: string, source: Candidate['sources'][number]) {
    const key = identity(text);
    let c = candidates.get(key);
    if (!c) { c = { id: String(candidates.size + 1), text, match: 'EXACT', sources: [], state: 'exploration', observed: null, historical: null, reasons: [] }; candidates.set(key, c); }
    if (!c.sources.includes(source)) c.sources.push(source);
    return c;
  }
  seeds.forEach(s => add(s, 'user_seed'));
  inventory.filter(k => !k.negative && k.targetId === targetId).forEach(k => add(k.text, 'existing_keyword'));
  for (const r of observed) {
    const c = add(r.text, 'observed_query');
    // Identical query rows are not independent evidence; avoid multiplying conversions.
    if (!c.observed) c.observed = { clicks: r.clicks, conversions: r.conversions, cost: r.cost };
    else c.reasons.push('DUPLICATE_OBSERVATION_REVIEW');
  }
  for (const r of historical) {
    const c = add(r.text, 'planner_idea');
    if (!c.historical) c.historical = { avgMonthlySearches: r.avgMonthlySearches, competition: r.competition, bidLow: r.bidLow, bidHigh: r.bidHigh, closeVariants: r.closeVariants };
  }
  for (const c of candidates.values()) {
    const key = identity(c.text);
    const exact = inventory.filter(k => !k.negative && k.targetId === targetId && k.match === c.match && identity(k.text) === key);
    // Only exact literal negative equality is classified. Phrase/broad relationships require review.
    const conflict = negatives.some(k => k.match === 'EXACT' && identity(k.text) === key);
    if (conflict) c.state = 'negative_conflict';
    else if (exact.some(k => k.status === 'ENABLED')) c.state = 'already_present';
    else if (exact.some(k => k.status === 'PAUSED')) c.state = 'paused_present';
    else if (!inventoryComplete) c.state = 'review_required';
    else c.state = (c.observed?.conversions ?? 0) > 0 ? 'observed_opportunity' : 'exploration';
    if (!inventoryComplete) c.reasons.push('INVENTORY_INCOMPLETE');
    if (inventory.some(k => !k.negative && identity(k.text) === key && k.match !== c.match)) c.reasons.push('OTHER_MATCH_PRESENT_NOT_SEMANTIC_COVERAGE');
    c.reasons.push('NEGATIVE_COVERAGE_REQUIRES_REVIEW');
  }
  return [...candidates.values()];
}
