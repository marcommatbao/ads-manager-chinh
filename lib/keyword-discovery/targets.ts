import { z } from 'zod';
import { numericId, DiscoveryError } from './schema';
import { enumName, type ReadProvider } from './provider';
import { admitRead } from './admission';
export const targetQuerySchema = z.object({ company: z.string().min(1).max(64), campaignId: numericId }).strict();
export interface TargetList {
  company: string; campaignId: string;
  targets: { id: string; name: string; status: 'ENABLED' | 'PAUSED' }[];
  checkedAt: string; partial: boolean; cap: number;
  source: { quality: 'complete' | 'partial'; readAt: string; reasons: string[] };
}
export async function listTargets(input: z.infer<typeof targetQuerySchema>, p: ReadProvider): Promise<TargetList> {
  const release = admitRead(p.customerId);
  try {
    const parents = await p.query(`SELECT customer.id, campaign.id, campaign.status, campaign.advertising_channel_type FROM campaign WHERE campaign.id = ${input.campaignId} AND campaign.status != 'REMOVED' LIMIT 2`);
    const parent = parents[0];
    if (parents.length !== 1 || String(parent?.customer?.id) !== p.customerId || String(parent?.campaign?.id) !== input.campaignId || !['ENABLED', 'PAUSED'].includes(enumName('CampaignStatus', parent?.campaign?.status))) throw new DiscoveryError('TARGET_NOT_FOUND', 404);
    if (enumName('AdvertisingChannelType', parent.campaign.advertising_channel_type) !== 'SEARCH') throw new DiscoveryError('SEARCH_ONLY', 422);
    const rows = await p.query(`SELECT customer.id, campaign.id, ad_group.id, ad_group.name, ad_group.status FROM ad_group WHERE campaign.id = ${input.campaignId} AND campaign.status != 'REMOVED' AND ad_group.status IN ('ENABLED', 'PAUSED') ORDER BY ad_group.id LIMIT 501`);
    const targets: TargetList['targets'] = [];
    const seen = new Set<string>();
    for (const row of rows.slice(0, 501)) {
      const id = String(row.ad_group?.id ?? '');
      const status = enumName('AdGroupStatus', row.ad_group?.status);
      if (String(row.customer?.id) !== p.customerId || String(row.campaign?.id) !== input.campaignId || !numericId.safeParse(id).success || !['ENABLED', 'PAUSED'].includes(status) || seen.has(id)) throw new DiscoveryError('PROVIDER_UNAVAILABLE', 503);
      seen.add(id);
      if (targets.length < 500) targets.push({ id, name: String(row.ad_group?.name ?? ''), status: status as 'ENABLED' | 'PAUSED' });
    }
    const checkedAt = new Date().toISOString();
    const partial = rows.length > 500;
    return { ...input, targets, checkedAt, partial, cap: 500, source: { quality: partial ? 'partial' : 'complete', readAt: checkedAt, reasons: partial ? ['TARGET_CAP'] : [] } };
  } finally { release(); }
}
