import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { I18nProvider } from '@/lib/i18n/client';
import { makeT } from '@/lib/i18n/translate';
import { KeywordApprovalEntry, useKeywordApprovalLabels } from '@/components/search/KeywordApprovalEntry';
import { KeywordApprovalError, KeywordApprovalPanel } from '@/components/search/KeywordApprovalPanel';
import KeywordExecutionPolicyPanel from '@/components/settings/KeywordExecutionPolicyPanel';

const props = { company: 'MBC', sessionId: 'fixture-session', revision: 2, savedIds: ['a'], selectedIds: ['a'] };
function render(locale: 'vi' | 'en', child: React.ReactNode) {
  return renderToStaticMarkup(<I18nProvider locale={locale}>{child}</I18nProvider>);
}
function ErrorFixture({ code }: { code: string }) { return <KeywordApprovalError code={code} labels={useKeywordApprovalLabels()} />; }
function ApprovalFixture({ revision = 2, state = 'unknown' }: { revision?: number; state?: 'unknown' | 'approved' }) {
  const labels = useKeywordApprovalLabels();
  return <KeywordApprovalPanel company="MBC" sessionId="fixture-session" revision={revision} labels={labels} initialApproval={{
    id: 'fixture-approval', sessionId: 'fixture-session', revision: 2,
    target: { company: 'MBC', account: '1234567890', campaign: '123', adGroup: '456' },
    hash: 'a'.repeat(64), state, expiresAt: 0, resources: [],
    additions: [{ text: '<fixture>', match: 'EXACT', status: 'ENABLED', negative: false }],
  }} />;
}
it.each(['vi', 'en'] as const)('saved discovery entry uses actual localized guarded UI (%s)', locale => {
  const html = render(locale, <KeywordApprovalEntry {...props} />); const t = makeT(locale);
  expect(html).toContain(t('google.keywordApproval.title'));
  expect(html).toContain(t('google.keywordApproval.blockedWarning'));
  expect(html).toContain(t('google.keywordApproval.preflight'));
  expect(html).toContain('data-slot="button"');
  expect(html).not.toContain('google.keywordApproval.');
  expect(html).not.toContain('attestation');
});
it('hides all approval controls until the exact saved selection is restored', () => {
  for (const change of [{ selectedIds: ['b'] }, { selectedIds: [] }, { savedIds: [] }, { hidden: true }, { sessionId: undefined }, { revision: undefined }]) {
    expect(render('en', <KeywordApprovalEntry {...props} {...change} />)).toBe('');
  }
});
it('renders new saved revisions and prevents an old approval from appearing in another revision', () => {
  expect(render('en', <KeywordApprovalEntry {...props} revision={3} />)).toContain('Validate saved revision');
  expect(render('en', <ApprovalFixture revision={3} />)).not.toContain('1234567890');
  const html = render('en', <ApprovalFixture />);
  expect(html).toContain('Read and reconcile receipt');
  expect(html).not.toContain('Submit approved additions');
  expect(html).toContain('&lt;fixture&gt;');
});
it('renders expired approval status with execute disabled without reading wall clock during render', () => {
  const html = render('en', <ApprovalFixture state="approved" />);
  expect(html).toContain('Approval expired.');
  expect(html).toMatch(/disabled=""[^>]*>Submit approved additions/);
});
it.each(['vi', 'en'] as const)('renders safe human errors and nonconfigurable policy guard (%s)', locale => {
  const t = makeT(locale);
  expect(render(locale, <ErrorFixture code="EXECUTION_COORDINATION_UNVERIFIED" />)).toContain(t('google.keywordApproval.blockedWarning'));
  const unknown = render(locale, <ErrorFixture code="INTERNAL_SECRET_PROVIDER_ERROR" />);
  expect(unknown).toContain('role="alert"'); expect(unknown).not.toContain('INTERNAL_SECRET');
  expect(unknown).toContain(t('google.keywordApproval.unavailable'));
  const policy = render(locale, <KeywordExecutionPolicyPanel />);
  expect(policy).toContain(t('google.keywordApproval.blockedWarning'));
  expect(policy).not.toContain('type="checkbox"');
  expect(policy).not.toContain('type="password"');
});
