import type { DiscoveryContext, Historical, Source } from '@/types/keyword-discovery';
import { nullableNumber } from './schema';
import { enumName, type ReadProvider } from './provider';
export async function planner(p: ReadProvider, c: DiscoveryContext, seeds: string[], targeting: Source) {
  const source: Source = { quality: 'unavailable', readAt: new Date().toISOString(), reasons: [] };
  if (!seeds.length) { source.reasons.push('NO_SEEDS'); return { rows: [] as Historical[], source, processed: 0 }; }
  if (targeting.quality !== 'complete' || !c.currency || c.languages.length !== 1 || !c.locations.length || !c.network) { source.reasons.push('PLANNER_CONTEXT_UNSUPPORTED'); return { rows: [] as Historical[], source, processed: 0 }; }
  try {
    const response = await p.ideas({ customer_id: p.customerId, language: c.languages[0], geo_target_constants: c.locations, keyword_plan_network: c.network, keyword_seed: { keywords: seeds }, page_size: 100 });
    // SDK wrapper and gateway contract variants. Never interpret unknown shape as an empty success.
    const raw = response as { results?: unknown[]; next_page_token?: string };
    const entries = Array.isArray(response) ? response : raw?.results;
    if (!entries) throw new Error('shape');
    source.quality = 'partial';
    source.reasons.push('PLANNER_PAGINATION_UNVERIFIED', 'HISTORICAL_CLOSE_VARIANTS_NOT_UNIQUE_DEMAND', 'PLANNER_LOCATION_OPTIONS_NOT_EQUIVALENT');
    if (entries.length > 100 || raw?.next_page_token) source.reasons.push('PLANNER_CAP');
    const rows: Historical[] = entries.slice(0, 100).map(value => {
      const r = value as { text?: string; keyword_idea_metrics?: Record<string, unknown>; close_variants?: string[] };
      const m = r.keyword_idea_metrics;
      const money = (v: unknown) => { const n = nullableNumber(v); return n === null ? null : n / 1e6; };
      return { text: String(r.text ?? ''), avgMonthlySearches: nullableNumber(m?.avg_monthly_searches), competition: m?.competition == null ? null : enumName('KeywordPlanCompetitionLevel', m.competition), bidLow: money(m?.low_top_of_page_bid_micros), bidHigh: money(m?.high_top_of_page_bid_micros), closeVariants: Array.isArray(r.close_variants) ? r.close_variants.map(String) : [] };
    }).filter(r => r.text);
    return { rows, source, processed: seeds.length };
  } catch { source.reasons.push('PLANNER_UNAVAILABLE'); return { rows: [] as Historical[], source, processed: 0 }; }
}
