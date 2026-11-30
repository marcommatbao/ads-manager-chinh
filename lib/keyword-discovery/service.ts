import type { DiscoveryInput, DiscoverySnapshot } from '@/types/keyword-discovery';
import { readContext } from './context';
import { collect } from './collect';
import { planner } from './planner';
import { planCandidates } from './plan';
import { identity } from './schema';
import type { ReadProvider } from './provider';
import { admitRead } from './admission';
export async function discover(input: DiscoveryInput, p: ReadProvider): Promise<DiscoverySnapshot> {
  const release = admitRead(p.customerId);
  try {
    const { context, targeting } = await readContext(p, input);
    const data = await collect(p, input);
    const seeds = [...new Map(input.seeds.map(s => [identity(s), s])).values()];
    const userProvided = seeds.length;
    // At most 20 total; never silently discard user seeds. Auto-seed counts are explicit.
    for (const k of data.inventory) if (!k.negative && !seeds.some(s => identity(s) === identity(k.text)) && seeds.length < 20) seeds.push(k.text);
    const ideas = await planner(p, context, seeds, targeting);
    const sources = { ...data.sources, targeting, planner: ideas.source };
    const candidates = planCandidates(input.seeds, data.inventory, data.observed, ideas.rows, input.targetId, data.sources.inventory.quality === 'complete', data.negatives);
    return { input, context, readAt: new Date().toISOString(), partial: Object.values(sources).some(s => s.quality !== 'complete'), sources, candidates, limitations: ['READ_ONLY', 'SHARED_ACCOUNT_NEGATIVES_UNVERIFIED', 'PHRASE_BROAD_NEGATIVES_REQUIRE_MANUAL_REVIEW', 'GENERIC_CONVERSIONS_NOT_PAID_ORDERS', 'NO_UNIQUE_DEMAND_TOTAL', 'PROVIDER_RUNTIME_UNVERIFIED', 'PROCESS_LOCAL_QUOTA_ONLY'], capabilities: { readOnly: true, apply: false }, seedCounts: { requested: seeds.length, processed: ideas.processed, userProvided, autoAdded: seeds.length - userProvided } };
  } finally { release(); }
}
