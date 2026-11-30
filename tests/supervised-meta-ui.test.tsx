import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { I18nProvider } from '@/lib/i18n/client';
import { makeT } from '@/lib/i18n/translate';
import { SupervisedPauseReadiness, SupervisedPauseError, SupervisedPausePanel, type Labels } from '@/components/meta/SupervisedPausePanel';
const labels:Labels={title:'Pause',preflight:'Check',approve:'Approve',execute:'Execute',undo:'Undo',reconcile:'Reconcile',confirm:'Confirm',busy:'Busy',unavailable:'Try again',expiry:'Expiry',warning:'Blocked',unauthorized:'No permission',mapping:'No mapping',dirty:'Compare again'};
const source={campaigns:['12345','34567'],from:'2026-11-01',to:'2026-11-20'};
const target={company:'MBC',account:'123456789',campaign:'12345',adset:'23456'};
it.each(['vi','en'] as const)('renders localized blocked readiness without a fabricated target or execute (%s)',locale=>{
  const html=renderToStaticMarkup(<I18nProvider locale={locale}><SupervisedPauseReadiness authorized dirty={false}/></I18nProvider>);
  const t=makeT(locale);
  expect(html).toContain(t('meta.supervised.mapping'));
  expect(html).toContain(t('meta.supervised.warning'));
  expect(html).not.toContain('<button');expect(html).not.toContain('meta.supervised.');
});
it.each([{authorized:false,dirty:false,message:'No permission'},{authorized:true,dirty:true,message:'Compare again'},{authorized:true,dirty:false,message:'No mapping'}])('blocks unsafe scope: $message',({message,...scope})=>{
  const html=renderToStaticMarkup(<SupervisedPausePanel target={null} source={source} labels={labels} {...scope}/>);
  expect(html).toContain(message);expect(html).not.toContain('<button');
});
it('real selected IDs allow a preflight control but never an execution control before server approval',()=>{
  const html=renderToStaticMarkup(<SupervisedPausePanel target={target} source={source} labels={labels} authorized/>);
  expect(html).toContain('123456789');expect(html).toContain('data-slot="button"');
  expect(html).not.toContain('>Execute<');expect(html).not.toContain('>Approve<');
});
it('maps authorization and unknown provider codes to human text without echoing exceptions',()=>{
  expect(renderToStaticMarkup(<SupervisedPauseError code="UNAUTHORIZED" labels={labels}/>)).toContain('No permission');
  const html=renderToStaticMarkup(<SupervisedPauseError code="access_token=secret" labels={labels}/>);
  expect(html).toContain('Try again');expect(html).not.toContain('secret');
});
