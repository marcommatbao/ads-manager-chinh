import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { MetaAuthority } from '@/lib/supervised-meta/store';
import { SupervisedMeta } from '@/lib/supervised-meta/service';
import { defaultPolicy, fail, type Current, type Gate, type PauseAdapter, type Receipt, type Target } from '@/lib/supervised-meta/model';
export const target:Target={company:'MBC',account:'123456789',campaign:'12345',adset:'23456'};
export const source={campaigns:['12345','34567'],from:'2026-11-01',to:'2026-11-20'};
export function fixture(file=':memory:') {
  let now=Date.parse('2026-11-28T00:00:00Z'), allowed=true;
  const store=new MetaAuthority(file);
  store.updatePolicy(1,{...defaultPolicy,revision:2,enabled:true,killSwitch:false,targets:[target],dailyLimit:20,cooldownMs:60000},'admin',now);
  let current:Current={target:{...target},binding:'fixture-binding',readAt:now,complete:true,campaignStatus:'ACTIVE',accountStatus:'ACTIVE',status:'ACTIVE',effectiveStatus:'ACTIVE',version:'v1',configurationHash:'unchanged-settings',activeSiblings:['45678']};
  let receipt:Receipt|null=null;
  const adapter:PauseAdapter={read:vi.fn(async()=>structuredClone(current)),eligible:vi.fn(async()=>{}),validate:vi.fn(async()=>{}),submit:vi.fn(async(t,d,c,operation)=>{receipt={target:t,beforeVersion:c.version,afterVersion:d==='pause'?'v2':'v3',operation}; current={...current,status:d==='pause'?'PAUSED':'ACTIVE',effectiveStatus:d==='pause'?'PAUSED':'ACTIVE',version:receipt.afterVersion}; return receipt;}),receipt:vi.fn(async()=>receipt)};
  const gate:Gate=async(t,b,r)=>({target:t,binding:b,policyRevision:r,expiresAt:now+10000,staging:'fixture-only',sharedAuthority:'fixture-only',conditionalAdapter:'fixture-only'});
  const deps={store,adapter,gate,authorize:async(co:string)=>{if(!allowed||co!=='MBC') fail('FORBIDDEN',403); return 'actor';},now:()=>now};
  const service=new SupervisedMeta(deps);
  return {store,service,adapter,deps,get current(){return current;},set current(c:Current){current=c;},setAllowed:(b:boolean)=>{allowed=b;},tick:(ms:number)=>{now+=ms;current.readAt=now;},preflight:()=>service.preflight(target,source,randomUUID(),1),async approved(){const r=await this.preflight();return service.approve('MBC',r.plan.id,r.hash);},setReceipt:(r:Receipt|null)=>{receipt=r;}};
}
