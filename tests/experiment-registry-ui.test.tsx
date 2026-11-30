import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ExperimentRegistry } from '@/components/creative/ExperimentRegistry';
import { I18nProvider } from '@/lib/i18n/client';
import { makeT } from '@/lib/i18n/translate';
import type { BriefDraft } from '@/lib/creative-brief/types';
const draft = { id:'fixture',name:'TEST ONLY',revision:1,contentHash:'a'.repeat(64),input:{company:'MBC'},createdAt:'2026-11-28T00:00:00Z',updatedAt:'2026-11-28T00:00:00Z' } as BriefDraft;
it.each(['vi','en'] as const)('actual experiment viewer exposes manual/causal caveats and no create form (%s)',locale=>{
 const t=makeT(locale);
 const html=renderToStaticMarkup(<I18nProvider locale={locale}><ExperimentRegistry draft={draft} canEdit={false}/></I18nProvider>);
 expect(html).toContain(t('creative.experiments.caveat'));expect(html).toContain(t('creative.experiments.readOnly'));expect(html).toContain(t('creative.experiments.unreviewed'));expect(html).not.toContain('<form');expect(html).not.toContain('XAC NHAN');
});
it('editor still cannot create an experiment from an unreviewed brief',()=>{
 const html=renderToStaticMarkup(<I18nProvider locale="en"><ExperimentRegistry draft={draft} canEdit={true}/></I18nProvider>);
 expect(html).not.toContain('<form');
});
