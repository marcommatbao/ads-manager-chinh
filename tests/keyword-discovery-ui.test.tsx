import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { DiscoverySeedCounts, KeywordDiscoveryPanel } from '@/components/search/KeywordDiscoveryPanel';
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

it.each(['vi', 'en'] as const)('renders distinct seed origins and unknown legacy origins (%s)', locale => {
  const t = makeT(locale);
  const render = (counts: { requested: number; processed: number; userProvided?: number; autoAdded?: number }) => renderToStaticMarkup(<I18nProvider locale={locale}><DiscoverySeedCounts counts={counts} /></I18nProvider>);
  const current = render({ requested: 18, processed: 0, userProvided: 2, autoAdded: 16 });
  for (const [key, count] of [['userProvided', 2], ['autoAdded', 16], ['totalPlanned', 18], ['processed', 0]] as const) {
    expect(current).toContain(`${t(`google.discovery.${key}`)}: ${count}`);
  }
  const legacy = render({ requested: 18, processed: 0 });
  expect(legacy).toContain(`${t('google.discovery.userProvided')}: ${t('google.discovery.unknown')}`);
  expect(legacy).toContain(`${t('google.discovery.autoAdded')}: ${t('google.discovery.unknown')}`);
  expect(legacy).toContain(`${t('google.discovery.totalPlanned')}: 18`);
  expect(render({ requested: 2, processed: 2, userProvided: 2, autoAdded: 0 })).toContain(`${t('google.discovery.autoAdded')}: 0`);
});
