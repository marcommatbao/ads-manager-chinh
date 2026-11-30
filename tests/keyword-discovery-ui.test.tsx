import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { KeywordDiscoveryPanel } from '@/components/search/KeywordDiscoveryPanel';
import { I18nProvider } from '@/lib/i18n/client';
import { makeT } from '@/lib/i18n/translate';

it.each(['vi', 'en'] as const)('renders actual read-only discovery form with labelled controls (%s)', locale => {
  const html = renderToStaticMarkup(<I18nProvider locale={locale}><KeywordDiscoveryPanel company="MBC" from="2026-11-01" to="2026-11-27" campaigns={[{ id: '123', name: 'Search fixture' }]} /></I18nProvider>);
  const t = makeT(locale);
  expect(html).toContain(t('google.discovery.readOnly'));
  expect(html).toContain(t('google.discovery.target'));
  expect(html).toContain('value="123"');
  expect(html).toContain('MBC');
  expect(html).toContain('2026-11-27');
  expect(html).toContain('<label');
  expect(html.match(/<select/g)).toHaveLength(2);
  expect(html).toContain(t('google.discovery.chooseTarget'));
  expect(html).not.toContain('inputMode=');
  expect(html).not.toContain('pattern=');
  expect(html).toContain('disabled=');
  expect(html).not.toMatch(/\/api\/.*apply|XAC NHAN/);
});
