import { compareAudiences } from '@/lib/meta/audience-compare-fetch';
import { checkPausable } from '@/lib/meta/adset-pause';
import { resolveMetaNodeOwner } from '@/lib/meta-campaign-company';
import { fail, hash, type Current, type PauseAdapter, type Source, type Target } from './model';
/** Independent operations-owned discovery. Never derive account/company from campaign name. */
export type Discovery = (target: Target) => Promise<{ company: string; account: string; binding: string } | null>;
export function metaPauseAdapter(discover: Discovery, read: (t: Target) => Promise<Current>): PauseAdapter {
  async function membership(t: Target) {
    const mapped=await discover(t); if(!mapped || mapped.company!==t.company || mapped.account!==t.account || !mapped.binding) fail('ACCOUNT_MAPPING_UNVERIFIED',503);
    return mapped;
  }
  return {
    async read(t) { const mapped=await membership(t); const current=await read(t); if(hash(current.target)!==hash(t) || current.binding!==mapped.binding) fail('MEMBERSHIP_CHANGED'); return current; },
    async eligible(t: Target,s: Source) {
      await membership(t);
      const token=process.env.META_ACCESS_TOKEN; if(!token) fail('SOURCE_UNAVAILABLE',503);
      const owner=await resolveMetaNodeOwner(t.adset,token,{withStatus:true});
      if(owner.kind!=='child' || owner.campaignId!==t.campaign || owner.status!=='ACTIVE') fail('OWNER_CHANGED');
      // Check every comparison campaign against independent account discovery as well.
      for(const campaign of s.campaigns) await membership({...t,campaign});
      const result=await compareAudiences(t.company,s.campaigns,{from:s.from,to:s.to},{force:true});
      const check=checkPausable(result,t.adset);
      if(!check.ok || check.row.campaignId!==t.campaign) fail('SOURCE_NOT_PAUSABLE');
    },
    // Existing raw Meta POST has no conditional version/last-active or attributable receipt guarantee.
    // Do not weaken this interface to route through it. Operations must supply a verified adapter.
    async validate() { return fail('CONDITIONAL_ADAPTER_UNVERIFIED',503); },
    async submit() { return fail('CONDITIONAL_ADAPTER_UNVERIFIED',503); },
    async receipt() { return null; },
  };
}
