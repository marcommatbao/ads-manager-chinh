import type { DiscoveryInput, InventoryKeyword, Observed, Source } from '@/types/keyword-discovery';
import { enumName, type ReadProvider } from './provider';
import { nullableNumber } from './schema';
import { collectSharedNegatives } from './shared-negatives';
export const ROW_CAP = 500;
export async function collect(p: ReadProvider, i: DiscoveryInput) {
  const sources = {} as Record<'inventory' | 'observed' | 'negatives', Source>;
  async function read(key: keyof typeof sources, query: string) {
    const source: Source = { quality: 'complete', readAt: new Date().toISOString(), reasons: [] }; sources[key] = source;
    try { const rows = await p.query(`${query} LIMIT ${ROW_CAP + 1}`); if (rows.length > ROW_CAP) { source.quality = 'partial'; source.reasons.push('ROW_CAP'); } return rows.slice(0, ROW_CAP); }
    catch { source.quality = 'unavailable'; source.reasons.push('SOURCE_UNAVAILABLE'); return []; }
  }
  const inventoryRows = await read('inventory', `SELECT ad_group.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.negative, ad_group_criterion.status FROM ad_group_criterion WHERE campaign.id = ${i.campaignId} AND ad_group.id = ${i.targetId} AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status IN ('ENABLED', 'PAUSED')`);
  const inventory: InventoryKeyword[] = inventoryRows.map(r => ({ text: String(r.ad_group_criterion?.keyword?.text ?? ''), match: enumName('KeywordMatchType', r.ad_group_criterion?.keyword?.match_type), status: enumName('AdGroupCriterionStatus', r.ad_group_criterion?.status), negative: r.ad_group_criterion?.negative === true, targetId: String(r.ad_group?.id ?? '') })).filter(k => k.text);
  const terms = await read('observed', `SELECT search_term_view.search_term, metrics.clicks, metrics.conversions, metrics.cost_micros FROM search_term_view WHERE campaign.id = ${i.campaignId} AND ad_group.id = ${i.targetId} AND segments.date BETWEEN '${i.from}' AND '${i.to}' ORDER BY metrics.clicks DESC`);
  // Generic provider conversions: never call these paid orders. Reporting may be privacy-filtered.
  const observed: Observed[] = terms.map(r => { const cost = nullableNumber(r.metrics?.cost_micros); return { text: String(r.search_term_view?.search_term ?? ''), clicks: nullableNumber(r.metrics?.clicks), conversions: nullableNumber(r.metrics?.conversions), cost: cost === null ? null : cost / 1e6 }; }).filter(r => r.text);
  sources.observed.quality = sources.observed.quality === 'unavailable' ? 'unavailable' : 'partial';
  sources.observed.reasons.push('PROVIDER_PRIVACY_FILTERING');
  const negativeRows = await read('negatives', `SELECT campaign_criterion.keyword.text, campaign_criterion.keyword.match_type FROM campaign_criterion WHERE campaign.id = ${i.campaignId} AND campaign_criterion.type = 'KEYWORD' AND campaign_criterion.negative = TRUE AND campaign_criterion.status != 'REMOVED'`);
  const negatives: InventoryKeyword[] = [...inventory.filter(k => k.negative), ...negativeRows.map(r => ({ text: String(r.campaign_criterion?.keyword?.text ?? ''), match: enumName('KeywordMatchType', r.campaign_criterion?.keyword?.match_type), status: 'ENABLED', negative: true, targetId: '' }))];
  const shared = await collectSharedNegatives(p, i.campaignId);
  negatives.push(...shared.negatives);
  if (shared.source.quality !== 'complete') {
    if (sources.negatives.quality !== 'unavailable') sources.negatives.quality = 'partial';
    sources.negatives.reasons.push(...shared.source.reasons);
  }
  if (sources.inventory.quality !== 'complete') {
    if (sources.negatives.quality !== 'unavailable') sources.negatives.quality = 'partial';
    sources.negatives.reasons.push('AD_GROUP_NEGATIVES_INCOMPLETE');
  }
  return { inventory, observed, negatives, sources };
}
