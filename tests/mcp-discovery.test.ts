import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildMcpServer } from '@/lib/mcp/server';
import { createSession, verifySession } from '@/lib/keyword-discovery/sessions';
import { DiscoveryError } from '@/lib/keyword-discovery/schema';
import type { McpContext } from '@/lib/mcp/auth';

vi.mock('@/lib/keyword-discovery/sessions', () => ({ createSession: vi.fn(), verifySession: vi.fn() }));
// Keep this harness focused on discovery while exercising the real server registration.
vi.mock('@/lib/mcp/tools/read', () => ({ registerReadTools: vi.fn() }));
vi.mock('@/lib/mcp/tools/write', () => ({ registerWriteTools: vi.fn() }));
vi.mock('@/lib/mcp/tools/launch', () => ({ registerLaunchTools: vi.fn() }));

const input = { company: 'MBC', campaignId: '123', targetId: '456', from: '2026-01-01', to: '2026-01-02', seeds: ['keyword'] };
const ctx = {
  user: { id: 'test-user', role: 'admin', name: 'Test', email: 'test@example.invalid', companies: ['MBC'] },
  key: { id: 'test-key', mode: 'read', userId: 'test-user' },
} as unknown as McpContext;
const source = { quality: 'partial', readAt: '2026-01-02T00:00:00Z', reasons: ['UNAVAILABLE'] };
function fixture() {
  return {
    id: 'session-1', revision: 1, expiresAt: '2099-01-01T00:00:00Z', stale: false,
    binding: 'NEVER_EXPOSE_BINDING', actor: 'NEVER_EXPOSE_ACTOR', selectedIds: ['never-expose-selection'],
    snapshot: {
      input, readAt: source.readAt, partial: true,
      context: { company: 'MBC', customerId: '1234567890', campaignId: '123', campaignName: 'Search', campaignStatus: 'ENABLED', targetId: '456', targetName: 'Group', targetStatus: 'ENABLED', currency: null, timezone: null, network: null, locations: [], excludedLocations: [], languages: [] },
      sources: Object.fromEntries(['inventory', 'observed', 'negatives', 'targeting', 'planner'].map(k => [k, source])),
      candidates: Array.from({ length: 75 }, (_, i) => ({ id: String(i), text: `keyword ${i}`, match: 'EXACT', sources: ['observed_query'], state: 'review_required', observed: { clicks: null, conversions: null, cost: null }, historical: null, reasons: [] })),
      seedCounts: { requested: 1, processed: 1 }, limitations: [], capabilities: { readOnly: true, apply: false },
    },
  };
}
async function harness(context = ctx) {
  const server = buildMcpServer(context);
  const client = new Client({ name: 'discovery-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  return { client, close: async () => { await client.close(); await server.close(); } };
}
function payload(result: Awaited<ReturnType<Client['callTool']>>) {
  const content = result.content as { type: string; text: string }[];
  return JSON.parse(content[0].text);
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createSession).mockResolvedValue(fixture() as never);
  vi.mocked(verifySession).mockResolvedValue({ session: fixture(), binding: 'NEVER_EXPOSE_BINDING' } as never);
});
describe('discovery MCP bridge over SDK', () => {
  it('lists actual tools with schema constraints and accurate local-write annotations', async () => {
    const h = await harness();
    try {
      const { tools } = await h.client.listTools();
      expect(tools.map(t => t.name)).toEqual(['discover_search_keywords', 'get_keyword_discovery_session']);
      expect(tools[0].annotations?.readOnlyHint).toBe(false);
      expect(tools[1].annotations?.readOnlyHint).toBe(true);
      expect(JSON.stringify(tools[0].inputSchema)).toContain('50');
      expect(JSON.stringify(tools[0].inputSchema)).toContain('seeds');
      const properties = tools[0].inputSchema.properties as Record<string, { description?: string }>;
      expect(properties.targetId.description).toContain('Google Search ad group ID under campaignId');
      expect(properties.seeds.description).toContain('automatically expand');
      expect(properties.limit.description).toContain('integer 1–50, default 50');
      expect(properties.limit.description).toContain('not a processing cap');
    } finally { await h.close(); }
  });
  it('allows read-key analysis only, bounds provenance and preserves unavailable metrics without mutating session', async () => {
    const original = fixture();
    vi.mocked(createSession).mockResolvedValue(original as never);
    const before = JSON.stringify(original);
    const h = await harness();
    try {
      const result = await h.client.callTool({ name: 'discover_search_keywords', arguments: input });
      expect(result.isError).not.toBe(true);
      const out = payload(result);
      expect(createSession).toHaveBeenCalledWith(input, ctx.user.id);
      expect(out.candidates).toHaveLength(50);
      expect(out.counts).toMatchObject({ total: 75, returned: 50 });
      expect(out.truncated).toBe(true);
      expect(out.counts.seeds).toMatchObject({ requested: 1, totalPlanned: 1, processed: 1, userProvided: null, autoAdded: null });
      expect(out.counts.seeds.definitions.requested).toContain('not the user input count');
      expect(out.candidates[0]).toMatchObject({ sources: ['observed_query'], observed: { clicks: null, conversions: null, cost: null }, historical: null });
      expect(out.sources.planner).toEqual(source);
      expect(out.capabilities).toEqual({ readOnly: true, apply: false });
      expect(JSON.stringify(out)).not.toMatch(/NEVER_EXPOSE|selectedIds/);
      expect(JSON.stringify(original)).toBe(before);
    } finally { await h.close(); }
  });
  it.each([
    { limit: 51 }, { seeds: Array(21).fill('seed') }, { seeds: ['x'.repeat(81)] },
    { from: '2026-02-30' }, { to: '2026-05-01' }, { from: '2026-01-03' }, { to: '2999-01-01' },
  ])('rejects original schema violations %j before session IO', async patch => {
    const h = await harness();
    try {
      const result = await h.client.callTool({ name: 'discover_search_keywords', arguments: { ...input, ...patch } });
      expect(result.isError).toBe(true);
      expect(createSession).not.toHaveBeenCalled();
    } finally { await h.close(); }
  });
  it('denies foreign company before create or verification/provider IO', async () => {
    const h = await harness({ ...ctx, user: { ...ctx.user, role: 'viewer', companies: ['MBC'] } } as McpContext);
    try {
      for (const name of ['discover_search_keywords', 'get_keyword_discovery_session']) {
        const result = await h.client.callTool({ name, arguments: name.startsWith('discover') ? { ...input, company: 'MBI' } : { company: 'MBI', id: 'session-1' } });
        expect(result.isError).toBe(true);
      }
      expect(createSession).not.toHaveBeenCalled();
      expect(verifySession).not.toHaveBeenCalled();
    } finally { await h.close(); }
  });
  it.each([new Error('credential SECRET upstream payload'), new DiscoveryError('SECRET_UNKNOWN_CODE', 500), new DiscoveryError('BINDING_CHANGED', 409), new DiscoveryError('SESSION_NOT_FOUND', 404)])('fails closed and scrubs session/provider errors', async error => {
    vi.mocked(verifySession).mockRejectedValue(error);
    const h = await harness();
    try {
      const result = await h.client.callTool({ name: 'get_keyword_discovery_session', arguments: { company: 'MBC', id: 'session-1', revision: 2 } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain('SECRET');
      expect(payload(result).error).toBe(error instanceof DiscoveryError && ['BINDING_CHANGED', 'SESSION_NOT_FOUND'].includes(error.code) ? error.code : 'providerReadError');
      expect(verifySession).toHaveBeenCalledWith('MBC', 'session-1', 2);
    } finally { await h.close(); }
  });
  it('scrubs creation provider failures without exposing raw exceptions', async () => {
    vi.mocked(createSession).mockRejectedValue(new Error('SECRET provider response'));
    const h = await harness();
    try {
      const result = await h.client.callTool({ name: 'discover_search_keywords', arguments: input });
      expect(result.isError).toBe(true);
      expect(payload(result)).toEqual({ error: 'providerReadError' });
      expect(JSON.stringify(result)).not.toContain('SECRET');
    } finally { await h.close(); }
  });
  it('preserves safe rate-limit code and archived evidence without granting apply', async () => {
    const h = await harness();
    try {
      vi.mocked(createSession).mockRejectedValueOnce(new DiscoveryError('RATE_LIMITED', 429));
      const limited = await h.client.callTool({ name: 'discover_search_keywords', arguments: input });
      expect(limited.isError).toBe(true); expect(payload(limited).error).toBe('RATE_LIMITED');
      vi.mocked(verifySession).mockResolvedValueOnce({ session: { ...fixture(), archived: true, stale: true }, binding: 'NEVER_EXPOSE_BINDING' } as never);
      const archived = payload(await h.client.callTool({ name: 'get_keyword_discovery_session', arguments: { company: 'MBC', id: 'session-1' } }));
      expect(archived).toMatchObject({ archived: true, stale: true, capabilities: { readOnly: true, apply: false } });
      expect(JSON.stringify(archived)).not.toContain('NEVER_EXPOSE');
    } finally { await h.close(); }
  });
  it('exposes origin counts and total even when Planner processes zero', async () => {
    const session = fixture();
    Object.assign(session.snapshot.seedCounts, { requested: 18, processed: 0, userProvided: 2, autoAdded: 16 });
    vi.mocked(createSession).mockResolvedValueOnce(session as never);
    const h = await harness();
    try {
      const out = payload(await h.client.callTool({ name: 'discover_search_keywords', arguments: input }));
      expect(out.counts.seeds).toMatchObject({ requested: 18, totalPlanned: 18, processed: 0, userProvided: 2, autoAdded: 16 });
    } finally { await h.close(); }
  });
  it('reads a bounded revision without creating a session', async () => {
    const h = await harness();
    try {
      const out = payload(await h.client.callTool({ name: 'get_keyword_discovery_session', arguments: { company: 'MBC', id: 'session-1', revision: 1, limit: 2 } }));
      expect(out.candidates).toHaveLength(2);
      expect(out.sessionId).toBe('session-1');
      expect(createSession).not.toHaveBeenCalled();
    } finally { await h.close(); }
  });
});
