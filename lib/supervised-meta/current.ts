import { metaGet } from '@/lib/case/meta-graph';
import { fail, hash, type Current, type Target } from './model';
import type { Discovery } from './adapter';
type Node={id?:string;account_id?:string;campaign_id?:string;status?:string;effective_status?:string;account_status?:number;targeting?:unknown;optimization_goal?:string;promoted_object?:unknown};
export type ReadNode=(id:string,params:Record<string,string>)=>Promise<Node>;
/** Status observation only. Graph fields do not provide this slice's conditional revision contract. */
export function metaCurrentReader(discover:Discovery,get:ReadNode=metaGet) {
  return async(t:Target):Promise<Current>=>{
    const binding=await discover(t);
    if(!binding||binding.company!==t.company||binding.account!==t.account||!binding.binding) fail('ACCOUNT_MAPPING_UNVERIFIED',503);
    const account=await get(`act_${t.account}`,{fields:'id,account_status'});
    const campaign=await get(t.campaign,{fields:'id,account_id,status,effective_status'});
    const adset=await get(t.adset,{fields:'id,account_id,campaign_id,status,effective_status,targeting,optimization_goal,promoted_object'});
    if(account.id?.replace(/^act_/,'')!==t.account||campaign.id!==t.campaign||campaign.account_id!==t.account||adset.id!==t.adset||adset.account_id!==t.account||adset.campaign_id!==t.campaign) fail('MEMBERSHIP_CHANGED');
    return {target:{...t},binding:binding.binding,readAt:Date.now(),
      // No full sibling pagination, full configuration, edit history or atomic revision supplied.
      // This observation MUST fail checkCurrent; do not synthesize a version from updated_time/hash.
      complete:false,version:'',configurationHash:hash({targeting:adset.targeting??null,optimizationGoal:adset.optimization_goal??null,promotedObject:adset.promoted_object??null}),
      accountStatus:account.account_status===1?'ACTIVE':'UNKNOWN',campaignStatus:campaign.status==='ACTIVE'&&campaign.effective_status==='ACTIVE'?'ACTIVE':'UNKNOWN',
      status:adset.status??'UNKNOWN',effectiveStatus:adset.effective_status??'UNKNOWN',activeSiblings:[]};
  };
}
