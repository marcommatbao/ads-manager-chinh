import { it, expect, vi } from 'vitest';
import { readContext } from '@/lib/keyword-discovery/context';
import { input, targetRow } from './keyword-discovery-fixtures';
it('denies wrong account, parent, channel, and missing target', async () => {
  for (const rows of [[], [{ ...targetRow, customer: { id: '9999999999' } }], [{ ...targetRow, campaign: { ...targetRow.campaign, id: '999' } }], [{ ...targetRow, ad_group: { id: '999' } }], [{ ...targetRow, campaign: { ...targetRow.campaign, advertising_channel_type: 'PERFORMANCE_MAX' } }]]) {
    const p = { customerId: '1234567890', query: vi.fn().mockResolvedValue(rows), ideas: vi.fn() };
    await expect(readContext(p, input)).rejects.toThrow(); expect(p.query).toHaveBeenCalledTimes(1); expect(p.ideas).not.toHaveBeenCalled();
  }
});
it('never substitutes default targeting when unavailable', async () => {
  const p = { customerId: '1234567890', query: vi.fn().mockResolvedValueOnce([targetRow]).mockRejectedValueOnce(new Error('secret')), ideas: vi.fn() };
  const r = await readContext(p, input); expect(r.context.currency).toBe('USD'); expect(r.context.locations).toEqual([]); expect(r.targeting.quality).toBe('partial'); expect(JSON.stringify(r)).not.toContain('secret');
});
