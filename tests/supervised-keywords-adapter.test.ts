import { beforeEach, expect, it, vi } from 'vitest';
import { enums, services } from 'google-ads-api';
const m = vi.hoisted(() => ({ mutate: vi.fn(), customer: vi.fn(), query: vi.fn(), context: vi.fn(), collect: vi.fn() }));
vi.mock('@/lib/google-ads-client', () => ({ getGoogleAdsCustomer: m.customer }));
vi.mock('@/lib/keyword-discovery/provider', async original => {
  const actual = await original<typeof import('@/lib/keyword-discovery/provider')>();
  return { ...actual, readProvider: () => ({ customerId: '1234567890', query: m.query }) };
});
vi.mock('@/lib/keyword-discovery/context', () => ({ readContext: m.context }));
vi.mock('@/lib/keyword-discovery/collect', () => ({ collect: m.collect }));
vi.mock('@/lib/keyword-discovery/sessions', () => ({ currentBinding: () => 'a'.repeat(64) }));
import { googleKeywordAdapter } from '@/lib/supervised-keywords/google-adapter';
import type { Addition, Target } from '@/lib/supervised-keywords/model';
import { context } from './keyword-discovery-fixtures';
const target: Target = { company: 'MBC', account: '1234567890', campaign: '123', adGroup: '456' };
const additions: Addition[] = [{ text: 'hosting tốt', match: 'EXACT', status: 'ENABLED', negative: false }];
const name = 'customers/1234567890/adGroupCriteria/456~100';
beforeEach(() => {
  vi.clearAllMocks(); m.mutate.mockResolvedValue([{ results: [{ resource_name: name }] }]);
  m.customer.mockReturnValue({ loadService: (name: string) => { expect(name).toBe('AdGroupCriterionServiceClient'); return { mutateAdGroupCriteria: m.mutate }; }, callHeaders: { 'fixture-header': 'fixture-only' } });
  m.context.mockResolvedValue({ context: { ...context, targetStatus: 'ENABLED' }, targeting: { quality: 'complete' } });
  m.collect.mockResolvedValue({ inventory: [], negatives: [], sources: { inventory: { quality: 'complete' }, negatives: { quality: 'partial' } } });
});
it('builds SDK exact create envelope, validate_only, atomic batch and no retry', async () => {
  const a = googleKeywordAdapter(); await a.validateExact(target, additions);
  const [req, options] = m.mutate.mock.calls[0]; expect(req).toBeInstanceOf(services.MutateAdGroupCriteriaRequest);
  expect(req).toMatchObject({ customer_id: target.account, validate_only: true, partial_failure: false, operations: [{ create: { ad_group: 'customers/1234567890/adGroups/456', status: enums.AdGroupCriterionStatus.ENABLED, negative: false, keyword: { text: 'hosting tốt', match_type: enums.KeywordMatchType.EXACT } } }] });
  expect(options).toMatchObject({ timeout: 15000, retry: null });
  expect(await a.createExact(target, additions)).toEqual({ resources: [name] });
  expect(m.mutate.mock.calls[1][0].validate_only).toBe(false);
});
it('never promotes partial negative evidence to complete', async () => {
  const c = await googleKeywordAdapter().readCurrent(target); expect(c.negativesComplete).toBe(false); expect(c.inventoryComplete).toBe(true);
});
it('only reads target-scoped receipt resources and includes all precondition columns', async () => {
  m.query.mockResolvedValue([{ campaign: { id: '123' }, ad_group: { id: '456' }, ad_group_criterion: { resource_name: name, keyword: { text: 'hosting tốt', match_type: 2 }, negative: false, status: 2 } }]);
  const rows = await googleKeywordAdapter().readResources(target, [name]); expect(rows[0]).toMatchObject({ text: 'hosting tốt', match: 'EXACT', negative: false, status: 'ENABLED', target, resourceName: name });
  expect(m.query.mock.calls[0][0]).toContain('campaign.id = 123 AND ad_group.id = 456');
  for (const column of ['keyword.text', 'keyword.match_type', 'negative', 'status', 'resource_name']) expect(m.query.mock.calls[0][0]).toContain(column);
});
it('rejects cross-parent/injected receipt before SDK access', async () => {
  const a = googleKeywordAdapter();
  for (const bad of ['customers/1234567890/adGroupCriteria/999~100', `${name}' OR 1=1`, 'customers/0000000000/adGroupCriteria/456~100']) await expect(a.readResources(target, [bad])).rejects.toMatchObject({ code: 'INVALID_RECEIPT' });
  expect(m.query).not.toHaveBeenCalled(); expect(m.customer).not.toHaveBeenCalled();
});
it('treats SDK partial-failure envelope as uncertain', async () => {
  m.mutate.mockResolvedValue([{ partial_failure_error: { message: 'fixture provider error' } }]);
  await expect(googleKeywordAdapter().createExact(target, additions)).rejects.toMatchObject({ code: 'PROVIDER_WRITE_UNCERTAIN' });
});
it('undo has a dedicated resource removal method, no arbitrary mutation input', async () => {
  await googleKeywordAdapter().removeCreated(target, [{ ...additions[0], target, resourceName: name }]);
  expect(m.mutate.mock.calls[0][0]).toMatchObject({ validate_only: false, partial_failure: false, operations: [{ remove: name }] });
});
