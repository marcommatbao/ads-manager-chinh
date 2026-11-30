import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ preflight: vi.fn(), approve: vi.fn(), execute: vi.fn(), reconcile: vi.fn(), undo: vi.fn() }));
vi.mock('@/lib/supervised-keywords/runtime', () => ({ keywordService: () => mock }));
import { handleKeywordAction, type Action } from '@/lib/supervised-keywords/http';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
import type { RecordView } from '@/lib/supervised-keywords/store';
const id = '11111111-1111-4111-8111-111111111111'; const approvalId = '22222222-2222-4222-8222-222222222222';
const h = 'a'.repeat(64); const params = { params: Promise.resolve({ id }) };
const ref = { company: 'MBC', approvalId, hash: h };
function request(body: unknown, origin: string | null = 'https://fixture.invalid') { return new Request(`https://fixture.invalid/api/google/keyword-discovery/${id}/execute`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify(body) }); }
beforeEach(() => { vi.resetAllMocks(); const r = { plan: { id: approvalId, sessionId: id, revision: 2, target: { company: 'MBC', account: '1234567890', campaign: '123', adGroup: '456' }, binding: 'secret-binding-not-public', expiresAt: 1, additions: [] }, hash: h, state: 'unknown', resources: [] } as unknown as RecordView; for (const fn of Object.values(mock)) fn.mockResolvedValue(r); });
it.each(['preflight', 'approve', 'execute', 'reconcile', 'undo'] as Action[])('rejects forged raw/actor/operation fields for %s', async action => {
  const body = action === 'preflight' ? { company: 'MBC', expectedRevision: 2 } : action === 'approve' ? { ...ref, decision: 'approve', confirmed: true } : action === 'undo' ? { ...ref, confirmed: true } : ref;
  for (const extra of [{ actor: 'super-admin' }, { operations: [] }, { metric: 'cost' }, { resourceName: 'arbitrary' }]) {
    const res = await handleKeywordAction(action, request({ ...body, ...extra }), params); expect(res.status).toBe(400);
  }
  expect(mock[action]).not.toHaveBeenCalled();
});
it.each([null, 'https://evil.invalid'])('requires same origin: %s', async origin => {
  expect((await handleKeywordAction('execute', request(ref, origin), params)).status).toBe(403); expect(mock.execute).not.toHaveBeenCalled();
});
it.each(['approve', 'undo'] as const)('requires explicit human confirmation for %s', async action => {
  const body = { ...ref, ...(action === 'approve' ? { decision: 'approve' } : {}) };
  for (const confirmed of [undefined, false, 'true']) expect((await handleKeywordAction(action, request({ ...body, confirmed }), params)).status).toBe(400);
  expect(mock[action]).not.toHaveBeenCalled();
});
it('forwards only references and projects safe response', async () => {
  const res = await handleKeywordAction('execute', request(ref), params); expect(res.status).toBe(200);
  expect(mock.execute).toHaveBeenCalledWith('MBC', id, approvalId, h);
  expect(await res.text()).not.toContain('secret-binding'); expect(res.headers.get('Cache-Control')).toBe('private, no-store');
});
it('supports revoke separately, without pretending it can revoke a submitted request', async () => {
  expect((await handleKeywordAction('approve', request({ ...ref, decision: 'revoke', confirmed: true }), params)).status).toBe(200);
  expect(mock.approve).toHaveBeenCalledWith('MBC', id, approvalId, h, true);
});
it('sanitizes unknown SDK/auth/store exceptions', async () => {
  mock.execute.mockRejectedValue(new Error('refresh-token provider raw request'));
  const response = await handleKeywordAction('execute', request(ref), params);
  expect(response.status).toBe(503); const body = await response.text(); expect(body).not.toContain('refresh-token'); expect(body).toContain('DISCOVERY_UNAVAILABLE');
  mock.execute.mockRejectedValue(new DiscoveryError('FORBIDDEN', 403));
  expect((await handleKeywordAction('execute', request(ref), params)).status).toBe(403);
});
it('bounds input before any service invocation', async () => {
  expect((await handleKeywordAction('execute', request({ ...ref, oversized: 'x'.repeat(66000) }), params)).status).toBe(413);
  expect(mock.execute).not.toHaveBeenCalled();
});
