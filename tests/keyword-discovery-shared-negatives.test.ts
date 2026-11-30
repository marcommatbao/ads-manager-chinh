import { expect, it, vi } from 'vitest';
import { collectSharedNegatives } from '@/lib/keyword-discovery/shared-negatives';
it('resolves campaign and account shared sets once and preserves negative match types', async () => {
 const name='customers/1234567890/sharedSets/1';
 const query=vi.fn().mockResolvedValueOnce([{ campaign:{id:'123'}, campaign_shared_set:{shared_set:name} }]).mockResolvedValueOnce([{customer_negative_criterion:{negative_keyword_list:{shared_set:name}}}]).mockResolvedValueOnce([{shared_set:{resource_name:name},shared_criterion:{keyword:{text:'jobs',match_type:'BROAD'}}}]);
 const result=await collectSharedNegatives({customerId:'1234567890',query,ideas:vi.fn()},'123');
 expect(result.source.quality).toBe('complete'); expect(result.negatives).toEqual([{text:'jobs',match:'BROAD',status:'ENABLED',negative:true,targetId:''}]);expect(query).toHaveBeenCalledTimes(3);
 expect(query.mock.calls[2][0].match(/customers\/1234567890\/sharedSets\/1/g)).toHaveLength(1);
});
it('complete empty source requires successful campaign and account reads',async()=>{
 const query=vi.fn().mockResolvedValue([]);const result=await collectSharedNegatives({customerId:'1234567890',query,ideas:vi.fn()},'123');expect(result.source.quality).toBe('complete');expect(result.negatives).toEqual([]);expect(query).toHaveBeenCalledTimes(2);
});
it.each(['error','foreign','malformed'])('fails closed rather than empty success: %s',async kind=>{
 const query=vi.fn();if(kind==='error')query.mockRejectedValue(new Error('PRIVATE token'));else query.mockResolvedValueOnce([{campaign:{id:'123'},campaign_shared_set:{shared_set:kind==='foreign'?'customers/9999999999/sharedSets/1':"x' OR TRUE"}}]).mockResolvedValueOnce([]);
 const result=await collectSharedNegatives({customerId:'1234567890',query,ideas:vi.fn()},'123');expect(result.source.quality).toBe('unavailable');expect(result.negatives).toEqual([]);expect(JSON.stringify(result)).not.toContain('PRIVATE');
});
it('marks capped lists partial and never queries injected resource strings',async()=>{
 const query=vi.fn().mockResolvedValueOnce(Array.from({length:101},(_,i)=>({campaign:{id:'123'},campaign_shared_set:{shared_set:`customers/1234567890/sharedSets/${i+1}`}}))).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
 const result=await collectSharedNegatives({customerId:'1234567890',query,ideas:vi.fn()},'123');expect(result.source.quality).toBe('partial');expect(result.source.reasons).toContain('ROW_CAP');
});
