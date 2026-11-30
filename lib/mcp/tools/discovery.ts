import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpContext } from '../auth';
import { requireCo, ToolError } from './kit';
import { authorizeDiscovery } from '@/lib/keyword-discovery/access';
import { discoverySchema, DiscoveryError } from '@/lib/keyword-discovery/schema';
import { createSession, verifySession } from '@/lib/keyword-discovery/sessions';
import type { DiscoverySession } from '@/types/keyword-discovery';

const limitSchema = z.number().int().min(1).max(50).default(50).describe('Candidate output limit: integer 1–50, default 50. Truncates returned output only; not a processing cap.');
// safeExtend preserves the original date-range refinement as well as every field constraint.
const discoverInput = discoverySchema.safeExtend({ limit: limitSchema });
const sessionInput = z.object({
  company: discoverySchema.shape.company,
  id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  revision: z.number().int().positive().optional(),
  limit: limitSchema,
}).strict();
const safeCodes = new Set([
  'INVALID_COMPANY', 'FORBIDDEN', 'CONNECTOR_UNAVAILABLE', 'BINDING_CHANGED',
  'SESSION_NOT_FOUND', 'SESSION_EXPIRED', 'REVISION_NOT_FOUND', 'REVISION_CONFLICT', 'INVALID_INPUT',
  'RATE_LIMITED', 'STORE_BUSY', 'STORE_UNAVAILABLE', 'STORE_CAPACITY', 'SESSION_ARCHIVED',
  'TARGET_NOT_FOUND', 'SEARCH_ONLY',
]);
const bounded = (v: string) => v.slice(0, 500);
const strings = (v: string[]) => v.slice(0, 50).map(bounded);

/** Explicit public projection: never serialize a store record or internal binding. */
function view(session: DiscoverySession, limit: number) {
  const s = session.snapshot;
  const c = s.context;
  return {
    sessionId: session.id, revision: session.revision, expiresAt: session.expiresAt,
    stale: session.stale || Date.parse(session.expiresAt) <= Date.now(),
    archived: session.archived === true,
    readAt: s.readAt, partial: s.partial,
    context: {
      company: c.company, customerId: c.customerId, campaignId: c.campaignId,
      campaignName: bounded(c.campaignName), campaignStatus: c.campaignStatus,
      targetId: c.targetId, targetName: bounded(c.targetName), targetStatus: c.targetStatus,
      currency: c.currency, timezone: c.timezone, network: c.network,
      locations: strings(c.locations), excludedLocations: strings(c.excludedLocations), languages: strings(c.languages),
      from: s.input.from, to: s.input.to,
    },
    sources: Object.fromEntries(['inventory', 'observed', 'negatives', 'targeting', 'planner'].map(key => {
      const source = s.sources[key as keyof typeof s.sources];
      return [key, { quality: source.quality, readAt: source.readAt, reasons: strings(source.reasons) }];
    })),
    candidates: s.candidates.slice(0, limit).map(c => ({
      id: c.id, text: bounded(c.text), match: c.match, sources: c.sources.slice(0, 4), state: c.state,
      observed: c.observed === null ? null : { clicks: c.observed.clicks, conversions: c.observed.conversions, cost: c.observed.cost },
      historical: c.historical === null ? null : {
        avgMonthlySearches: c.historical.avgMonthlySearches, competition: c.historical.competition,
        bidLow: c.historical.bidLow, bidHigh: c.historical.bidHigh, closeVariants: strings(c.historical.closeVariants),
      }, reasons: strings(c.reasons),
    })),
    counts: { total: s.candidates.length, returned: Math.min(limit, s.candidates.length), seeds: {
      requested: s.seedCounts.requested, processed: s.seedCounts.processed, totalPlanned: s.seedCounts.requested,
      userProvided: s.seedCounts.userProvided ?? null, autoAdded: s.seedCounts.autoAdded ?? null,
      definitions: {
        requested: 'Legacy name for totalPlanned; not the user input count.',
        totalPlanned: 'Total deduplicated seeds planned after inventory auto expansion, including when Planner is blocked.',
        userProvided: 'Deduplicated user input seeds; null when unknown in legacy sessions.',
        autoAdded: 'Seeds added from inventory; null when unknown in legacy sessions.',
        processed: 'Seeds submitted in a successful Planner response; zero when context blocks Planner or the request fails.',
      },
    } },
    truncated: s.candidates.length > limit, limitations: strings(s.limitations),
    capabilities: { readOnly: true, apply: false },
  };
}

function wrap(fn: (args: unknown) => Promise<unknown>) {
  return async (args: unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await fn(args)) }] };
    } catch (error) {
      const code = error instanceof ToolError ? 'FORBIDDEN'
        : error instanceof z.ZodError ? 'INVALID_INPUT'
        : error instanceof DiscoveryError && safeCodes.has(error.code) ? error.code : 'providerReadError';
      return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ error: code }) }] };
    }
  };
}

export function registerDiscoveryTools(server: McpServer, ctx: McpContext) {
  server.registerTool('discover_search_keywords', {
    description: 'Read Search keyword evidence and persist a local analysis session. No Ads changes, selection, execution or approval. Read-mode keys may create analysis when their existing user role permits it. Maximum 50 candidates.',
    inputSchema: discoverInput,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, wrap(async raw => {
    const { limit, ...input } = discoverInput.parse(raw);
    const company = requireCo(ctx, input.company);
    authorizeDiscovery(ctx.user, company);
    return view(await createSession(discoverySchema.parse(input), ctx.user.id), limit);
  }));
  server.registerTool('get_keyword_discovery_session', {
    description: 'Read a local Search keyword discovery session after current company, account and provider access verification. No Ads changes or approval; maximum 50 candidates.',
    inputSchema: sessionInput,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  }, wrap(async raw => {
    const input = sessionInput.parse(raw);
    const company = requireCo(ctx, input.company);
    authorizeDiscovery(ctx.user, company);
    const { session } = await verifySession(company, input.id, input.revision);
    return view(session, input.limit);
  }));
}
