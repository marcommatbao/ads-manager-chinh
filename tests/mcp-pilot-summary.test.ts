import { expect, it, vi } from "vitest"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { McpContext } from "@/lib/mcp/auth"
const m = vi.hoisted(() => ({ state: vi.fn(), status: vi.fn(), observe: vi.fn(), save: vi.fn(), get: vi.fn(), mark: vi.fn(), claim: vi.fn(), settle: vi.fn(), close: vi.fn() }))
vi.mock('@/lib/mcp/proposal-claims', () => ({ ProposalClaims: class { settle = m.settle; close = m.close }, claimProposalForApply: m.claim }))
vi.mock("@/lib/google-ads-client", () => ({ GOOGLE_CUSTOMER_IDS: {} }))
vi.mock("@/lib/write-guard", () => ({ createdNames: vi.fn(), guardedMutate: vi.fn(), listWrites: vi.fn(), undoWrite: vi.fn() }))
vi.mock("@/lib/case/store", () => ({ readCase: vi.fn() }))
vi.mock("@/lib/case/service", () => ({ executeCase: vi.fn(), undoExecution: vi.fn() }))
vi.mock("@/lib/decision-memory/store", () => ({ getById: vi.fn(), updateEntry: vi.fn() }))
vi.mock("@/lib/writes/undo", () => ({ planUndo: vi.fn(), undoableReason: vi.fn() }))
vi.mock("@/lib/campaigns/mutations", () => ({ readGoogleCampaignState: vi.fn(), readMetaNodeState: m.state, setGoogleCampaignBudget: vi.fn(), setGoogleCampaignStatus: vi.fn(), setMetaBudget: vi.fn(), setMetaStatus: m.status }))
vi.mock("@/lib/mcp/store", () => ({ readSettings: () => ({ writesEnabled: true }), writesToday: () => 0, appendAudit: async () => {} }))
vi.mock("@/lib/mcp/proposals", () => ({ budgetRuleViolation: vi.fn(), CONFIRM_TEXT: "XAC NHAN", getProposalForApply: m.get, listProposals: vi.fn(), markUsed: m.mark, ProposalError: class extends Error {}, saveProposal: m.save }))
vi.mock("@/lib/mcp/tools/launch", () => ({ applyLaunch: vi.fn(), applyLaunchUndo: vi.fn(), planLaunchUndo: vi.fn() }))
vi.mock("@/lib/mcp/readiness", () => ({ entityState: m.observe, providerReadError: () => new Error("sanitized") }))
import { registerWriteTools } from "@/lib/mcp/tools/write"
it("adds verified account and parent to existing status proposal summary before saving", async () => {
  const callbacks = new Map<string, (a: unknown) => Promise<{ content: { text: string }[] }>>()
  const server = { registerTool: (name: string, _config: unknown, callback: (a: unknown) => Promise<{ content: { text: string }[] }>) => callbacks.set(name, callback) }
  const context = { user: { id: "u", role: "admin_mbc", email: "fixture@example.invalid", companies: ["ALL"] }, key: { id: "k", mode: "write" } } as McpContext
  m.state.mockResolvedValue({ company: "MBC" })
  m.observe.mockResolvedValue({ account_id: "4109242709312785", parent_id: "120252872171050736", campaign_id: "120252872171050736", checkedAt: "2026-11-28T00:00:00Z", source: "meta_exact_node_after_authorized_resolver", bindingLimitation: "Read-time only" })
  m.status.mockResolvedValue({ previous: { company: "MBC", name: "Fixture", status: "ACTIVE", dailyBudget: 10000 }, newStatus: "PAUSED" })
  m.save.mockImplementation(async p => ({ ...p, id: "prop_fixture", expiresAt: "later" }))
  registerWriteTools(server as unknown as McpServer, context)
  const result = await callbacks.get("propose_campaign_status")!({ platform: "meta", id: "120252872171060736", level: "adset", action: "pause" })
  expect(JSON.parse(result.content[0].text)).toMatchObject({ before: "ACTIVE", after: "PAUSED", dryRun: "passed", account_id: "4109242709312785", parent_id: "120252872171050736", proposal_id: "prop_fixture" })
  expect(m.status).toHaveBeenCalledWith(context.user, expect.objectContaining({ validateOnly: true }))
  expect(m.observe.mock.invocationCallOrder[0]).toBeLessThan(m.status.mock.invocationCallOrder[0])
  expect(m.save).toHaveBeenCalledTimes(1)
  m.observe.mockRejectedValueOnce(new Error("binding denied"))
  await callbacks.get("propose_campaign_status")!({ platform: "meta", id: "120252872171060736", level: "adset", action: "pause" })
  expect(m.save).toHaveBeenCalledTimes(1)
  expect(m.status).toHaveBeenCalledTimes(1)
})

it('actual apply callback claims before provider, verifies readback and never retries uncertain results', async () => {
  vi.clearAllMocks();
  const callbacks = new Map<string, (a: unknown) => Promise<{isError?:boolean;content:{text:string}[]}>>();
  const server = { registerTool: (name:string,_config:unknown,callback:(a:unknown)=>Promise<{content:{text:string}[]}>)=>callbacks.set(name,callback) };
  const context = {user:{id:'u',role:'admin_mbc',companies:['ALL']},key:{id:'k',mode:'write'}} as McpContext;
  const p={id:'prop_abcdefghijkl',keyId:'k',userId:'u',kind:'status',company:'MBC',fingerprint:'ACTIVE',summary:{before:'ACTIVE',after:'PAUSED'},payload:{platform:'meta',company:'MBC',id:'120252872171060736',level:'adset',action:'pause'}};
  m.get.mockReturnValue(p);m.claim.mockReturnValue({token:'fixture'});m.state.mockResolvedValueOnce({status:'ACTIVE',company:'MBC'}).mockResolvedValueOnce({status:'PAUSED',company:'MBC'});m.status.mockResolvedValue({newStatus:'PAUSED'});
  registerWriteTools(server as unknown as McpServer,context);
  const run=callbacks.get('apply_change')!;
  const result=await run({proposal_id:p.id,confirm:'XAC NHAN'});
  expect(JSON.parse(result.content[0].text)).toMatchObject({applied:true,submitted:true,verification:'readback_verified'});
  expect(m.claim.mock.invocationCallOrder[0]).toBeLessThan(m.status.mock.invocationCallOrder[0]);
  expect(m.settle).toHaveBeenLastCalledWith({token:'fixture'},'verified');
  m.claim.mockImplementationOnce(()=>{throw Error('already claimed')});m.state.mockResolvedValueOnce({status:'ACTIVE',company:'MBC'});
  expect((await run({proposal_id:p.id,confirm:'XAC NHAN'})).isError).toBe(true);expect(m.status).toHaveBeenCalledTimes(1);
  m.state.mockResolvedValueOnce({status:'ACTIVE',company:'MBC'});m.status.mockRejectedValueOnce(Error('timeout with PRIVATE token'));
  const unknown=await run({proposal_id:p.id,confirm:'XAC NHAN'});expect(unknown.isError).toBe(true);expect(unknown.content[0].text).toContain('needs reconciliation');expect(unknown.content[0].text).not.toContain('PRIVATE');expect(m.settle).toHaveBeenLastCalledWith({token:'fixture'},'unknown');expect(m.status).toHaveBeenCalledTimes(2);expect(m.close).toHaveBeenCalledTimes(3);
});
