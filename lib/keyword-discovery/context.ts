import type { DiscoveryContext, DiscoveryInput, Source } from '@/types/keyword-discovery';
import { DiscoveryError } from './schema';
import { enumName, type ReadProvider } from './provider';
export async function readContext(p: ReadProvider, input: DiscoveryInput): Promise<{ context: DiscoveryContext; targeting: Source }> {
  const rows = await p.query(`SELECT customer.id, customer.currency_code, customer.time_zone, campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.network_settings.target_google_search, campaign.network_settings.target_search_network, ad_group.id, ad_group.name, ad_group.status FROM ad_group WHERE campaign.id = ${input.campaignId} AND ad_group.id = ${input.targetId} AND campaign.status != 'REMOVED' AND ad_group.status != 'REMOVED' LIMIT 2`);
  const r = rows[0];
  if (rows.length !== 1 || String(r?.customer?.id) !== p.customerId || String(r?.campaign?.id) !== input.campaignId || String(r?.ad_group?.id) !== input.targetId) throw new DiscoveryError('TARGET_NOT_FOUND', 404);
  if (enumName('AdvertisingChannelType', r.campaign.advertising_channel_type) !== 'SEARCH') throw new DiscoveryError('SEARCH_ONLY', 422);
  const context: DiscoveryContext = { company: input.company, customerId: p.customerId, campaignId: input.campaignId, campaignName: String(r.campaign.name ?? ''), campaignStatus: enumName('CampaignStatus', r.campaign.status), targetId: input.targetId, targetName: String(r.ad_group.name ?? ''), targetStatus: enumName('AdGroupStatus', r.ad_group.status), currency: r.customer.currency_code || null, timezone: r.customer.time_zone || null, locations: [], excludedLocations: [], languages: [], network: r.campaign.network_settings?.target_google_search === true && typeof r.campaign.network_settings?.target_search_network === 'boolean' ? (r.campaign.network_settings.target_search_network === true ? 'GOOGLE_SEARCH_AND_PARTNERS' : 'GOOGLE_SEARCH') : null };
  const targeting: Source = { quality: 'complete', readAt: new Date().toISOString(), reasons: [] };
  try {
    const criteria = await p.query(`SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.location.geo_target_constant, campaign_criterion.language.language_constant FROM campaign_criterion WHERE campaign.id = ${input.campaignId} AND campaign_criterion.type IN ('LOCATION', 'LANGUAGE') AND campaign_criterion.status != 'REMOVED' LIMIT 101`);
    if (criteria.length >= 101) targeting.reasons.push('TARGETING_CAP');
    for (const row of criteria.slice(0, 100)) {
      const c = row.campaign_criterion;
      if (c?.location?.geo_target_constant) (c.negative ? context.excludedLocations : context.locations).push(String(c.location.geo_target_constant));
      if (c?.language?.language_constant && !c.negative) context.languages.push(String(c.language.language_constant));
    }
    const unsupported: string[] = [];
    if (!context.locations.length) unsupported.push('PLANNER_INCLUDED_LOCATIONS_MISSING');
    if (context.locations.length > 10) unsupported.push('PLANNER_INCLUDED_LOCATIONS_TOO_MANY');
    if (!context.languages.length) unsupported.push('PLANNER_LANGUAGE_MISSING');
    if (context.languages.length > 1) unsupported.push('PLANNER_MULTIPLE_LANGUAGES');
    if (context.excludedLocations.length) unsupported.push('PLANNER_EXCLUDED_LOCATIONS_UNSUPPORTED');
    if (!context.network) unsupported.push('PLANNER_NETWORK_UNKNOWN');
    if (unsupported.length) targeting.reasons.push('PLANNER_TARGETING_UNSUPPORTED', ...unsupported);
  } catch { targeting.reasons.push('TARGETING_UNAVAILABLE'); }
  if (targeting.reasons.length) targeting.quality = 'partial';
  return { context, targeting };
}
