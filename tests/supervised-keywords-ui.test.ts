import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { KeywordApprovalPanel, type KeywordApprovalLabels } from '@/components/search/KeywordApprovalPanel';
const labels: KeywordApprovalLabels = {
  title: 'fixture title', preflight: 'fixture preflight', approve: 'fixture approve', revoke: 'fixture revoke', execute: 'fixture execute', reconcile: 'fixture reconcile', undo: 'fixture undo',
  confirmApproval: 'fixture human approval', confirmUndo: 'fixture undo approval', irreversibleWarning: 'fixture cannot restore money or learning', blockedWarning: 'fixture runtime remains blocked', loading: 'fixture loading',
  company: 'fixture company', account: 'fixture account', campaign: 'fixture campaign', adGroup: 'fixture group', revision: 'fixture revision', expires: 'fixture expires', hash: 'fixture hash',
  text: 'fixture text', match: 'fixture match', status: 'fixture status', positive: 'fixture positive', resources: 'fixture resources',
  states: { validated: 'fixture validated', approved: 'fixture approved', revoked: 'fixture revoked', claimed: 'fixture claimed', unknown: 'fixture unknown', verified: 'fixture verified', undo_claimed: 'fixture undo claimed', undo_unknown: 'fixture undo unknown', undone: 'fixture undone' }, errors: {}, unavailable: 'fixture unavailable',
};
const ref = { id: 'approval-id', sessionId: 'session-id', revision: 2, target: { company: 'MBC', account: '1234567890', campaign: '123', adGroup: '456' }, hash: 'a'.repeat(64), state: 'validated' as const, expiresAt: 9999999999999, additions: [{ text: '<script>fixture</script>', match: 'EXACT' as const, status: 'ENABLED' as const, negative: false as const }], resources: [] };
it('renders explicit labels, immutable diff, escaped text and unchecked confirmation', () => {
  const html = renderToStaticMarkup(createElement(KeywordApprovalPanel, { company: 'MBC', sessionId: 'session-id', revision: 2, labels, initialApproval: ref }));
  expect(html).toContain(labels.irreversibleWarning); expect(html).toContain(labels.blockedWarning); expect(html).toContain(labels.confirmApproval);
  expect(html).toContain('&lt;script&gt;fixture&lt;/script&gt;'); expect(html).not.toContain('<script>');
  expect(html).toContain('type="checkbox"'); expect(html).not.toContain('checked=""'); expect(html).toMatch(/<button[^>]*disabled=""[^>]*>fixture approve/);
});
it('unknown state offers read-only reconcile and no replay/undo', () => {
  const html = renderToStaticMarkup(createElement(KeywordApprovalPanel, { company: 'MBC', sessionId: 'session-id', revision: 2, labels, initialApproval: { ...ref, state: 'unknown' } }));
  expect(html).toContain('>fixture reconcile</button>'); expect(html).not.toContain('>fixture execute</button>'); expect(html).not.toContain('>fixture undo</button>');
});
it('does not render approval controls for a different revision/company', () => {
  const html = renderToStaticMarkup(createElement(KeywordApprovalPanel, { company: 'MBI', sessionId: 'session-id', revision: 3, labels, initialApproval: ref }));
  expect(html).not.toContain(labels.confirmApproval); expect(html).not.toContain('1234567890');
});
