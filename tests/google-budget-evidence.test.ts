import { performance } from "node:perf_hooks";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ mapping:"123-456-7890", query:vi.fn(), customer:vi.fn() }));
vi.mock("../lib/google-ads-client", () => ({ GOOGLE_CUSTOMER_IDS: new Proxy({}, {get:()=>mock.mapping}), getGoogleAdsCustomer:mock.customer }));
import { collectHumanBudget, exactGoogleInteger } from "../lib/automation/google-budget-evidence";
const target = {company:"MBC",accountId:"1234567890",campaignId:"2"};
const campaign = "customers/1234567890/campaigns/2";
const budget = "customers/1234567890/campaignBudgets/3";
type TestRow = {customer?:{id:string;currency_code?:string};campaign?:{resource_name:string};campaign_budget?:{resource_name:string;amount_micros:unknown;explicitly_shared?:boolean;period?:number;reference_count?:string}};
function responses(amount:unknown="123456789"): TestRow[][] {
 return [[{customer:{id:"1234567890",currency_code:"USD"}}], [{customer:{id:"1234567890"},campaign:{resource_name:campaign},campaign_budget:{resource_name:budget,amount_micros:amount,explicitly_shared:false,period:2,reference_count:"1"}}], [{campaign:{resource_name:campaign}}]];
}
function setup(rows=responses()) {mock.query.mockReset(); for(const r of rows)mock.query.mockResolvedValueOnce(r);}
beforeEach(()=>{mock.mapping="123-456-7890";mock.customer.mockReset().mockReturnValue({query:mock.query});setup();});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it("queries actual account/campaign/budget references and preserves integer micros",async()=>{
 const s=await collectHumanBudget(target);
 expect(s.budget).toEqual({...target,provider:"google",budgetResource:budget,currency:"USD",moneyScale:1000000,budgetMinor:123456789,explicitlyShared:false,linkedCampaignIds:["2"]});
 expect(mock.query).toHaveBeenCalledTimes(3);
 expect(mock.customer).toHaveBeenCalledWith(target.company,target.accountId);
 expect(mock.query.mock.calls[0][0]).toContain("customer.currency_code FROM customer");
 expect(mock.query.mock.calls[1][0]).toContain("campaign_budget.amount_micros");
 expect(mock.query.mock.calls[2][0]).toContain(`campaign.campaign_budget = '${budget}' LIMIT 2`);
 expect(Date.parse(s.expiresAt)-Date.parse(s.observedAt)).toBe(30000);
});
it.each([1,Number.MAX_SAFE_INTEGER,"9007199254740991",{__isLong__:true,low:-1,high:2097151,unsigned:false}])("accepts exact SDK integer %j",raw=>{expect(Number.isSafeInteger(exactGoogleInteger(raw))).toBe(true);});
it.each([null,undefined,NaN,Infinity,0.1,9007199254740992,"9007199254740992","1e6","1.0"," 1","+1","01","-1",{}, {low:1,high:0,unsigned:false}, {__isLong__:true,low:0,high:-1,unsigned:false}])("rejects ambiguous/unsafe money %j",async raw=>{
 expect(()=>exactGoogleInteger(raw)).toThrow();const rows=responses();rows[1][0].campaign_budget!.amount_micros=raw;setup(rows);await expect(collectHumanBudget(target)).rejects.toThrow();
});
it("rejects zero money",async()=>{setup(responses(0));await expect(collectHumanBudget(target)).rejects.toThrow("GOOGLE_MONEY_INVALID");});
it("checks mapping before client creation and after every network read",async()=>{
 mock.mapping="9";await expect(collectHumanBudget(target)).rejects.toThrow("MAPPING");expect(mock.customer).not.toHaveBeenCalled();
 mock.mapping="123-456-7890";mock.query.mockReset().mockImplementationOnce(async()=>{mock.mapping="9";return responses()[0]});
 await expect(collectHumanBudget(target)).rejects.toThrow("MAPPING");expect(mock.query).toHaveBeenCalledTimes(1);
});
it.each(["shared","missingShared","count","missingCount","twoReferences","missingReferences","resource","account","currency","period","missingPeriod"])("rejects %s ownership/scope ambiguity",async kind=>{
 const rows=responses();const b=rows[1][0].campaign_budget!;
 if(kind==="period")b.period=5;
 if(kind==="missingPeriod")delete (b as Partial<typeof b>).period;
 if(kind==="shared")b.explicitly_shared=true;
 if(kind==="missingShared")delete (b as Partial<typeof b>).explicitly_shared;
 if(kind==="count")b.reference_count="2";
 if(kind==="missingCount")delete (b as Partial<typeof b>).reference_count;
 if(kind==="twoReferences")rows[2].push(rows[2][0]);
 if(kind==="missingReferences")rows[2]=[];
 if(kind==="resource")b.resource_name="customers/9/campaignBudgets/3";
 if(kind==="account")rows[1][0].customer!.id="9";
 if(kind==="currency")rows[0][0].customer!.currency_code="INVALID";
 setup(rows);await expect(collectHumanBudget(target)).rejects.toThrow();
});
it("stable evidence hashes exclude read time but bind exact amount",async()=>{
 vi.useFakeTimers();const first=await collectHumanBudget(target);vi.setSystemTime(Date.now()+1000);setup();const next=await collectHumanBudget(target);
 expect(next.observedAt).not.toBe(first.observedAt);expect(next.provenance).toBe(first.provenance);
 setup(responses("123456790"));expect((await collectHumanBudget(target)).provenance).not.toBe(first.provenance);
});
it("one total deadline prevents late reads from progressing without application retry",async()=>{
 vi.useFakeTimers();let finish!:(v:unknown)=>void;
 mock.query.mockReset().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 const pending=expect(collectHumanBudget(target)).rejects.toThrow("SOURCE_READ_TIMEOUT");
 await vi.advanceTimersByTimeAsync(5001);await pending;finish(responses()[0]);await Promise.resolve();expect(mock.query).toHaveBeenCalledTimes(1);
});

it("enforces total monotonic deadline across reads independently of the wall clock",async()=>{
 let elapsed=0;vi.spyOn(performance,"now").mockImplementation(()=>elapsed);
 const rows=responses();let index=0;
 mock.query.mockReset().mockImplementation(async()=>{elapsed+=2000;return rows[index++]});
 await expect(collectHumanBudget(target)).rejects.toThrow("SOURCE_READ_TIMEOUT");
 expect(mock.query).toHaveBeenCalledTimes(3);
});
