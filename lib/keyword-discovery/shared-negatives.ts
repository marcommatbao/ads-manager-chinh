import type { InventoryKeyword, Source } from '@/types/keyword-discovery';
import { enumName, type ReadProvider } from './provider';

/** Bounded, fail-closed shared/account keyword inventory on installed v23 schema. */
export async function collectSharedNegatives(p: ReadProvider, campaignId: string): Promise<{ negatives: InventoryKeyword[]; source: Source }> {
  const source: Source = { quality: 'complete', readAt: new Date().toISOString(), reasons: [] };
  const negatives: InventoryKeyword[] = [];
  const setPattern = new RegExp(`^customers/${p.customerId}/sharedSets/[1-9][0-9]{0,19}$`);
  const read = async (query: string, cap: number) => {
    const rows = await p.query(`${query} LIMIT ${cap + 1}`);
    if (rows.length > cap) { source.quality = 'partial'; source.reasons.push('ROW_CAP'); }
    return rows.slice(0, cap);
  };
  try {
    const links = await read(`SELECT campaign.id, campaign_shared_set.shared_set FROM campaign_shared_set WHERE campaign.id = ${campaignId} AND campaign_shared_set.status = 'ENABLED' AND shared_set.type = 'NEGATIVE_KEYWORDS' AND shared_set.status = 'ENABLED'`, 100);
    const account = await read("SELECT customer_negative_criterion.negative_keyword_list.shared_set FROM customer_negative_criterion WHERE customer_negative_criterion.type = 'NEGATIVE_KEYWORD_LIST'", 100);
    const sets = new Set<string>();
    for (const row of links) {
      if (String(row.campaign?.id) !== campaignId) throw new Error('scope');
      const name = row.campaign_shared_set?.shared_set;
      if (typeof name !== 'string' || !setPattern.test(name)) throw new Error('scope');
      sets.add(name);
    }
    for (const row of account) {
      const name = row.customer_negative_criterion?.negative_keyword_list?.shared_set;
      if (typeof name !== 'string' || !setPattern.test(name)) throw new Error('scope');
      sets.add(name);
    }
    if (sets.size > 100) { source.quality = 'partial'; source.reasons.push('ROW_CAP'); }
    if (sets.size) {
      const names = [...sets].slice(0,100);
      const rows = await read(`SELECT shared_set.resource_name, shared_criterion.keyword.text, shared_criterion.keyword.match_type FROM shared_criterion WHERE shared_set.resource_name IN (${names.map(s => `'${s}'`).join(',')}) AND shared_set.status = 'ENABLED'`, 500);
      for (const row of rows) {
        if (!names.includes(String(row.shared_set?.resource_name))) throw new Error('scope');
        const text = row.shared_criterion?.keyword?.text;
        const match = enumName('KeywordMatchType', row.shared_criterion?.keyword?.match_type);
        if (typeof text !== 'string' || !text || !['EXACT','PHRASE','BROAD'].includes(match)) throw new Error('shape');
        negatives.push({ text, match, status: 'ENABLED', negative: true, targetId: '' });
      }
    }
  } catch { source.quality = 'unavailable'; source.reasons = ['SHARED_ACCOUNT_NEGATIVES_UNVERIFIED']; return { negatives: [], source }; }
  return { negatives, source };
}
