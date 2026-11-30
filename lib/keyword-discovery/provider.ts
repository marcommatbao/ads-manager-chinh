import { enums, services } from 'google-ads-api';
import { getGoogleAdsCustomer, GOOGLE_CUSTOMER_IDS } from '@/lib/google-ads-client';
import { DiscoveryError } from './schema';
// Capability boundary: the pipeline receives only these two read methods.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ProviderRow = Record<string, any>;
export interface ReadProvider { customerId: string; query: (gaql: string) => Promise<ProviderRow[]>; ideas: (request: Record<string, unknown>) => Promise<unknown> }
export function readProvider(company: string): ReadProvider {
  const customerId = String(GOOGLE_CUSTOMER_IDS[company] ?? '').replace(/-/g, '');
  if (!/^\d{10}$/.test(customerId)) throw new DiscoveryError('CONNECTOR_UNAVAILABLE', 503);
  const customer = getGoogleAdsCustomer(company);
  // SDK v23 convenience methods auto-page and do not expose CallOptions.
  // Narrow bridge to the SAME customer's SDK service/auth (including gateway).
  // Never return this object or headers, and never alter shared SDK defaults/hooks.
  type Options = { autoPaginate: false; timeout: number; retry: null; otherArgs: { headers: Record<string, string> } };
  type ReadService = { search: (request: unknown, options: Options) => Promise<[ProviderRow[], unknown, { next_page_token?: string; nextPageToken?: string }]>; generateKeywordIdeas: (request: unknown, options: Options) => Promise<[unknown[], unknown, { next_page_token?: string; nextPageToken?: string }]> };
  const sdk = customer as unknown as { loadService: (name: string) => ReadService; readonly callHeaders: Record<string, string> };
  const options = (): Options => ({ autoPaginate: false, timeout: 15000, retry: null, otherArgs: { headers: sdk.callHeaders } });
  return {
    customerId,
    query: async gaql => {
      const [rows, next, response] = await sdk.loadService('GoogleAdsServiceClient').search(new services.SearchGoogleAdsRequest({ customer_id: customerId, query: gaql }), options());
      // Every GAQL query has LIMIT <= 501, below provider page size. Unexpected
      // pagination fails this source closed rather than claiming complete inventory.
      if (next || response?.next_page_token || response?.nextPageToken) throw new Error('Incomplete source');
      return rows;
    },
    ideas: async request => {
      const network = request.keyword_plan_network === 'GOOGLE_SEARCH' ? enums.KeywordPlanNetwork.GOOGLE_SEARCH : enums.KeywordPlanNetwork.GOOGLE_SEARCH_AND_PARTNERS;
      const [results, next, response] = await sdk.loadService('KeywordPlanIdeaServiceClient').generateKeywordIdeas(new services.GenerateKeywordIdeasRequest({ ...request, keyword_plan_network: network } as never), options());
      return { results, next_page_token: next ? 'more' : response?.next_page_token ?? response?.nextPageToken };
    },
  };
}
export function enumName(kind: 'CampaignStatus' | 'AdGroupStatus' | 'AdGroupCriterionStatus' | 'KeywordMatchType' | 'AdvertisingChannelType' | 'KeywordPlanCompetitionLevel', value: unknown): string {
  if (typeof value === 'string' && !/^\d+$/.test(value)) return value;
  const map = enums[kind] as unknown as Record<string, string | number>;
  return String(map[String(value)] ?? 'UNKNOWN');
}
