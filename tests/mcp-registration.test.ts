import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpContext } from '@/lib/mcp/auth';

// Factories replace IO boundaries before the route's dependency graph is imported.
// No register module, kit, discovery schema/access, server or transport is mocked.
const isolation = vi.hoisted(() => {
  const calls: string[] = [];
  const blocked = (name: string) => vi.fn(() => {
    calls.push(name);
    throw new Error(`Unexpected registration IO: ${name}`);
  });
  const boundary = (name: string, constants: Record<string, unknown> = {}) => new Proxy(constants, {
    get(target, key) {
      if (key === 'then') return undefined;
      if (typeof key !== 'string') return undefined;
      if (!(key in target)) target[key] = blocked(`${name}.${key}`);
      return target[key];
    },
  });
  return { calls, boundary, authenticate: vi.fn(), rateLimited: vi.fn(() => false), touchKey: vi.fn(async () => {}) };
});
vi.mock('@/lib/mcp/auth', () => ({ authenticateMcp: isolation.authenticate }));
vi.mock('@/lib/mcp/store', () => isolation.boundary('mcp/store', {
  rateLimited: isolation.rateLimited, touchKey: isolation.touchKey,
}));
vi.mock('@/lib/campaigns/performance', () => isolation.boundary('campaigns/performance'));
vi.mock('@/lib/campaigns/mutations', () => isolation.boundary('campaigns/mutations'));
vi.mock('@/lib/case/service', () => isolation.boundary('case/service'));
vi.mock('@/lib/case/board', () => isolation.boundary('case/board'));
vi.mock('@/lib/case/store', () => isolation.boundary('case/store'));
vi.mock('@/lib/inbox/store', () => isolation.boundary('inbox/store'));
vi.mock('@/lib/search/xray', () => isolation.boundary('search/xray'));
vi.mock('@/lib/pmax/xray', () => isolation.boundary('pmax/xray'));
vi.mock('@/lib/meta/xray', () => isolation.boundary('meta/xray'));
vi.mock('@/lib/meta/creative-truth', () => isolation.boundary('meta/creative-truth'));
vi.mock('@/lib/writes/feed', () => isolation.boundary('writes/feed'));
vi.mock('@/lib/writes/job', () => isolation.boundary('writes/job'));
vi.mock('@/lib/playbook/store', () => isolation.boundary('playbook/store'));
vi.mock('@/lib/playbook/outcomes', () => isolation.boundary('playbook/outcomes'));
vi.mock('@/lib/write-guard', () => isolation.boundary('write-guard'));
vi.mock('@/lib/decision-memory/store', () => isolation.boundary('decision-memory/store'));
vi.mock('@/lib/writes/undo', () => isolation.boundary('writes/undo'));
vi.mock('@/lib/mcp/proposals', () => isolation.boundary('mcp/proposals', {
  CONFIRM_TEXT: 'XAC NHAN', ProposalError: class ProposalError extends Error {},
}));
vi.mock('@/lib/mcp/proposal-claims', () => isolation.boundary('mcp/proposal-claims', {
  ProposalClaims: class ProposalClaims {
    constructor() { isolation.calls.push('proposal-claims.constructor'); throw new Error('Unexpected proposal IO'); }
  },
}));
vi.mock('@/lib/keyword-discovery/sessions', () => isolation.boundary('keyword-discovery/sessions'));
vi.mock('@/lib/google-ads-client', () => isolation.boundary('google-ads-client', { GOOGLE_CUSTOMER_IDS: {} }));
vi.mock('@/lib/meta-client', () => isolation.boundary('meta-client', { FALLBACK_PIXELS: {} }));
vi.mock('@/lib/meta-accounts', () => isolation.boundary('meta-accounts'));
vi.mock('@/lib/creative-pipeline', () => isolation.boundary('creative-pipeline', { OBJECTIVE_MAP: {} }));
vi.mock('@/lib/meta/launch', () => isolation.boundary('meta/launch', { LaunchHttpError: class LaunchHttpError extends Error {} }));

import { POST } from '@/app/api/mcp/route';

// Literal oracle from PLANNER-READONLY-VERIFICATION-PLAN.md, not derived from source.
const EXPECTED = [
  'get_write_readiness', 'get_entity_state', 'list_companies',
  'get_campaign_performance', 'get_channel_briefing', 'get_campaigns_over_target',
  'get_today_inbox', 'list_cases', 'get_case', 'google_search_xray', 'google_pmax_xray',
  'meta_xray', 'meta_creative_truth', 'get_change_history', 'get_playbook',
  'propose_campaign_status', 'propose_budget_change', 'propose_negative_keywords',
  'propose_case_actions', 'propose_undo', 'apply_change',
  'meta_launch_assets', 'meta_page_posts', 'propose_new_meta_campaign',
  'discover_search_keywords', 'get_keyword_discovery_session',
];
function context(role: 'viewer' | 'admin', mode: 'read' | 'write'): McpContext {
  return {
    user: { id: 'registration-user', role, name: 'Registration fixture', email: 'registration@example.invalid', companies: ['MBC'] },
    key: { id: 'registration-key', mode, userId: 'registration-user' },
  } as unknown as McpContext;
}
function request() {
  return new Request('https://registration.example.invalid/api/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-03-26' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
}
type Tool = { name: string; annotations?: Record<string, unknown>; inputSchema: {
  type?: string; properties?: Record<string, Record<string, unknown>>; required?: string[]; additionalProperties?: boolean;
} };
function checkManifest(tools: Tool[]) {
  const names = tools.map(tool => tool.name);
  expect(EXPECTED).toHaveLength(26);
  expect(names).toHaveLength(26);
  expect(new Set(names).size).toBe(26);
  expect([...names].sort()).toEqual([...EXPECTED].sort());
  for (const [name, readOnlyHint] of [['discover_search_keywords', false], ['get_keyword_discovery_session', true]] as const) {
    const tool = tools.find(tool => tool.name === name)!;
    expect(tool.annotations).toMatchObject({ readOnlyHint, destructiveHint: false, openWorldHint: true });
    expect(tool.inputSchema.type).toBe('object');
    expect(tool.inputSchema.properties?.limit).toMatchObject({ type: 'integer', minimum: 1, maximum: 50, default: 50 });
    expect(tool.inputSchema.properties?.company).toBeDefined();
    expect(tool.inputSchema.required).toContain('company');
  }
  const discover = tools.find(tool => tool.name === 'discover_search_keywords')!.inputSchema;
  expect(discover.required).toEqual(expect.arrayContaining(['company', 'campaignId', 'targetId', 'from', 'to']));
  expect(discover.properties?.seeds).toMatchObject({ type: 'array', maxItems: 20 });
  expect(discover.properties?.campaignId).toMatchObject({ type: 'string' });
  expect(discover.properties?.targetId).toMatchObject({ type: 'string' });
  const session = tools.find(tool => tool.name === 'get_keyword_discovery_session')!.inputSchema;
  expect(session.required).toEqual(expect.arrayContaining(['company', 'id']));
  expect(session.properties?.id).toMatchObject({ type: 'string', minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9_-]+$' });
  expect(session.properties?.revision).toMatchObject({ type: 'integer', exclusiveMinimum: 0 });
  expect(session.additionalProperties).toBe(false);
}

beforeEach(() => {
  // Do not clear import-time IO evidence: an import side effect must fail this gate.
  expect(isolation.calls).toEqual([]);
  vi.clearAllMocks();
});
afterEach(() => { vi.restoreAllMocks(); });

describe('actual MCP HTTP route registration (listing only)', () => {
  it('returns the same exact manifest and discovery contracts for read/viewer and write/admin', async () => {
    // Call-through spy: records real registrations; never replaces any register function.
    const register = vi.spyOn(McpServer.prototype, 'registerTool');
    const manifests: Tool[][] = [];
    for (const ctx of [context('viewer', 'read'), context('admin', 'write')]) {
      register.mockClear();
      isolation.authenticate.mockResolvedValue({ ok: true, ctx });
      const response = await POST(request());
      expect(response.status).toBe(200);
      const rpc = await response.json();
      expect(rpc.error).toBeUndefined();
      expect(rpc.id).toBe(1);
      expect(rpc.result.nextCursor).toBeUndefined();
      const tools: Tool[] = rpc.result.tools;
      checkManifest(tools);
      expect(register).toHaveBeenCalledTimes(26);
      expect(register.mock.calls.map(args => args[0]).sort()).toEqual([...EXPECTED].sort());
      expect(isolation.calls).toEqual([]);
      manifests.push(tools);
    }
    expect(manifests[0]).toEqual(manifests[1]);
    expect(isolation.rateLimited).toHaveBeenCalledTimes(2);
    expect(isolation.touchKey).toHaveBeenCalledTimes(2);
  });

  it('returns 401 before registration, rate limiting or key metadata IO', async () => {
    const register = vi.spyOn(McpServer.prototype, 'registerTool');
    isolation.authenticate.mockResolvedValue({ ok: false, status: 401, error: 'Unauthorized' });
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('/.well-known/oauth-protected-resource');
    expect((await response.json()).error.code).toBe(-32001);
    expect(isolation.authenticate).toHaveBeenCalledWith(null);
    expect(register).not.toHaveBeenCalled();
    expect(isolation.rateLimited).not.toHaveBeenCalled();
    expect(isolation.touchKey).not.toHaveBeenCalled();
    expect(isolation.calls).toEqual([]);
  });
});
