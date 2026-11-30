import { enums, services } from 'google-ads-api';
import { getGoogleAdsCustomer } from '@/lib/google-ads-client';
import { readProvider, enumName } from '@/lib/keyword-discovery/provider';
import { readContext } from '@/lib/keyword-discovery/context';
import { collect } from '@/lib/keyword-discovery/collect';
import { currentBinding } from '@/lib/keyword-discovery/sessions';
import { hash, fail, keywordSchema, targetSchema, type Addition, type KeywordAdapter, type Resource, type Target } from './model';
/** Private SDK bridge uses the existing connector/customer/auth. No SDK/customer escapes this module. */
export function googleKeywordAdapter(): KeywordAdapter {
  const namesFor = (t: Target, names: readonly string[]) => {
    targetSchema.parse(t);
    if (!names.length || names.length > 20 || new Set(names).size !== names.length || names.some(n => !new RegExp(`^customers/${t.account}/adGroupCriteria/${t.adGroup}~[0-9]+$`).test(n))) fail('INVALID_RECEIPT');
  };
  const write = async (t: Target, additions: readonly Addition[], validateOnly: boolean, removed?: readonly Resource[]) => {
    targetSchema.parse(t);
    if (removed) namesFor(t, removed.map(r => r.resourceName));
    else if (!additions.length || additions.length > 20) fail('INVALID_SELECTION');
    if (readProvider(t.company).customerId !== t.account) fail('BINDING_CHANGED');
    const customer = getGoogleAdsCustomer(t.company);
    type Options = { timeout: number; retry: null; otherArgs: { headers: Record<string, string> } };
    type Client = { mutateAdGroupCriteria: (request: services.MutateAdGroupCriteriaRequest, options: Options) => Promise<[{ results?: { resource_name?: string | null }[] | null; partial_failure_error?: unknown }]> };
    const sdk = customer as unknown as { loadService: (name: string) => Client; readonly callHeaders: Record<string, string> };
    const operations = removed ? removed.map(r => ({ remove: r.resourceName })) : additions.map(k => {
      keywordSchema.parse(k);
      return { create: { ad_group: `customers/${t.account}/adGroups/${t.adGroup}`, status: enums.AdGroupCriterionStatus.ENABLED, negative: false, keyword: { text: k.text, match_type: enums.KeywordMatchType.EXACT } } };
    });
    const [response] = await sdk.loadService('AdGroupCriterionServiceClient').mutateAdGroupCriteria(new services.MutateAdGroupCriteriaRequest({ customer_id: t.account, validate_only: validateOnly, partial_failure: false, operations }), { timeout: 15000, retry: null, otherArgs: { headers: sdk.callHeaders } });
    if (response.partial_failure_error) fail('PROVIDER_WRITE_UNCERTAIN', 503);
    return (response.results ?? []).map(r => r.resource_name ?? '');
  };
  const readResources = async (target: Target, names: readonly string[]): Promise<Resource[]> => {
    namesFor(target, names);
    const p = readProvider(target.company);
    if (p.customerId !== target.account) fail('BINDING_CHANGED');
    const rows = await p.query(`SELECT campaign.id, ad_group.id, ad_group_criterion.resource_name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.negative, ad_group_criterion.status FROM ad_group_criterion WHERE campaign.id = ${target.campaign} AND ad_group.id = ${target.adGroup} AND ad_group_criterion.resource_name IN (${names.map(n => `'${n}'`).join(',')}) AND ad_group_criterion.status != 'REMOVED' LIMIT 21`);
    if (rows.length > 20) fail('READBACK_MISMATCH');
    return rows.map(row => {
      const c = row.ad_group_criterion;
      const match = enumName('KeywordMatchType', c?.keyword?.match_type); const status = enumName('AdGroupCriterionStatus', c?.status);
      if (!['EXACT', 'PHRASE', 'BROAD'].includes(match) || !['ENABLED', 'PAUSED'].includes(status) || typeof c?.negative !== 'boolean' || typeof c?.keyword?.text !== 'string' || typeof c?.resource_name !== 'string' || String(row.campaign?.id) !== target.campaign || String(row.ad_group?.id) !== target.adGroup) return fail('READBACK_MISMATCH');
      return { target, text: c.keyword.text, match: match as Resource['match'], status: status as Resource['status'], negative: c.negative, resourceName: c.resource_name };
    });
  };
  return {
    readCurrent: async target => {
      const readAt = Date.now();
      targetSchema.parse(target);
      const p = readProvider(target.company); if (p.customerId !== target.account) fail('BINDING_CHANGED');
      const today = new Date().toISOString().slice(0, 10);
      const input = { company: target.company, campaignId: target.campaign, targetId: target.adGroup, from: today, to: today, seeds: [] };
      const { context, targeting } = await readContext(p, input);
      const data = await collect(p, input);
      if (!['ENABLED', 'PAUSED'].includes(context.campaignStatus) || !['ENABLED', 'PAUSED'].includes(context.targetStatus)) fail('TARGET_NOT_ENABLED');
      return { target, binding: currentBinding(target.company), readAt, search: true, campaignStatus: context.campaignStatus as 'ENABLED' | 'PAUSED', adGroupStatus: context.targetStatus as 'ENABLED' | 'PAUSED', contextHash: hash(context), contextComplete: targeting.quality === 'complete' && !!context.currency && !!context.timezone, inventoryComplete: data.sources.inventory.quality === 'complete',
        // Existing collector explicitly cannot prove shared/account negative completeness. Never upgrade it here.
        negativesComplete: data.sources.negatives.quality === 'complete',
        inventory: data.inventory.filter(k => !k.negative).map(k => ({ target, resourceName: '', text: k.text, match: k.match as Resource['match'], status: k.status as Resource['status'], negative: k.negative })), negatives: data.negatives.map(n => ({ text: n.text, match: n.match as 'EXACT' | 'PHRASE' | 'BROAD' })) };
    },
    validateExact: async (t, additions) => { await write(t, additions, true); },
    createExact: async (t, additions) => ({ resources: await write(t, additions, false) }),
    readResources,
    removeCreated: async (t, resources) => { await write(t, [], false, resources); },
  };
}
