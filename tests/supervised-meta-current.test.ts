import { expect,it,vi } from 'vitest';
import { metaCurrentReader, type ReadNode } from '@/lib/supervised-meta/current';
import { checkCurrent } from '@/lib/supervised-meta/model';
const target={company:'MBC',account:'123456789',campaign:'12345',adset:'23456'};
const discovery=async()=>({company:'MBC',account:target.account,binding:'fixture-only'});
function nodes(){return vi.fn<ReadNode>().mockResolvedValueOnce({id:'act_123456789',account_status:1}).mockResolvedValueOnce({id:'12345',account_id:'123456789',status:'ACTIVE',effective_status:'ACTIVE'}).mockResolvedValueOnce({id:'23456',account_id:'123456789',campaign_id:'12345',status:'ACTIVE',effective_status:'ACTIVE'});}
it('missing independent mapping makes no provider calls',async()=>{
  const get=nodes();await expect(metaCurrentReader(async()=>null,get)(target)).rejects.toMatchObject({code:'ACCOUNT_MAPPING_UNVERIFIED'});expect(get).not.toHaveBeenCalled();
});
it('maps observed IDs/status but never fabricates a complete inventory or conditional version',async()=>{
  const current=await metaCurrentReader(discovery,nodes())(target);
  expect(current.target).toEqual(target);expect(current.status).toBe('ACTIVE');expect(current.complete).toBe(false);expect(current.version).toBe('');
  expect(()=>checkCurrent(current,target,Date.now(),'ACTIVE')).toThrow();
});
it('independently rejects a different campaign/account parent',async()=>{
  const get=nodes();get.mockReset().mockResolvedValueOnce({id:'act_123456789',account_status:1}).mockResolvedValueOnce({id:'12345',account_id:'99999'}).mockResolvedValueOnce({id:'23456',account_id:'123456789',campaign_id:'34567'});
  await expect(metaCurrentReader(discovery,get)(target)).rejects.toMatchObject({code:'MEMBERSHIP_CHANGED'});
});
