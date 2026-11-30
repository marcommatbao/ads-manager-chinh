import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { DiscoverySnapshot, DiscoverySession } from '@/types/keyword-discovery';
import { DiscoveryError } from './schema';
import { defaultDiscoveryPolicy, discoveryPolicySchema, type DiscoveryPolicy } from './policy';

// Bounded policy defaults, deliberately not a secret/env setting. No automatic eviction.
export const discoveryPolicy = { cacheMs: 15 * 60_000, staleMs: 24 * 60 * 60_000, maxSessions: 200, maxRevisions: 100, maxBytes: 32 * 1024 * 1024 } as const;
const text = z.string().max(10000);
const source = z.object({ quality: z.enum(['complete', 'partial', 'unavailable']), readAt: z.string().datetime({ offset: true }), reasons: z.array(text).max(100) }).strict();
const metric = z.number().finite().nullable();
// Validate all persisted normalized fields, including unknown fields: corruption never becomes empty history.
export const snapshotSchema = z.object({
  input: z.object({ company: text, campaignId: text, targetId: text, from: text, to: text, seeds: z.array(text).max(20) }).strict(),
  context: z.object({ company: text, customerId: z.string().regex(/^\d{10}$/), campaignId: text, campaignName: text, campaignStatus: text, targetId: text, targetName: text, targetStatus: text, currency: text.nullable(), timezone: text.nullable(), locations: z.array(text), excludedLocations: z.array(text), languages: z.array(text), network: z.enum(['GOOGLE_SEARCH', 'GOOGLE_SEARCH_AND_PARTNERS']).nullable() }).strict(),
  readAt: z.string().datetime({ offset: true }), partial: z.boolean(), sources: z.object({ inventory: source, observed: source, negatives: source, targeting: source, planner: source }).strict(),
  candidates: z.array(z.object({ id: text, text, match: z.literal('EXACT'), sources: z.array(z.enum(['user_seed', 'existing_keyword', 'observed_query', 'planner_idea'])), state: z.enum(['already_present', 'paused_present', 'negative_conflict', 'review_required', 'observed_opportunity', 'exploration']), observed: z.object({ clicks: metric, conversions: metric, cost: metric }).strict().nullable(), historical: z.object({ avgMonthlySearches: metric, competition: text.nullable(), bidLow: metric, bidHigh: metric, closeVariants: z.array(text) }).strict().nullable(), reasons: z.array(text) }).strict()).max(5000),
  limitations: z.array(text), capabilities: z.object({ readOnly: z.literal(true), apply: z.literal(false) }).strict(), seedCounts: z.object({ requested: z.number().int().nonnegative(), processed: z.number().int().nonnegative(), userProvided: z.number().int().nonnegative().optional(), autoAdded: z.number().int().nonnegative().optional() }).strict(),
}).strict();
const revisionSchema = z.object({ revision: z.number().int().positive(), savedAt: z.string().datetime(), actor: text, selectedIds: z.array(text).max(5000) }).strict();
const storedSchema = z.object({ id: z.string().uuid(), company: text, binding: z.string().regex(/^[a-f0-9]{64}$/), cacheKey: text, createdAt: z.string().datetime(), expiresAt: z.string().datetime().optional(), archived: z.object({ at: z.string().datetime(), actor: text, revision: z.number().int().positive() }).strict().optional(), snapshot: snapshotSchema, revisions: z.array(revisionSchema).min(1).max(discoveryPolicy.maxRevisions) }).strict();
const stateSchema = z.object({ schemaVersion: z.literal(1), sessions: z.array(storedSchema), policy: discoveryPolicySchema.optional(), policyAudit: z.array(z.object({ at: z.string().datetime(), actor: text, before: discoveryPolicySchema, after: discoveryPolicySchema }).strict()).optional() }).strict().superRefine((state, ctx) => {
  if (state.sessions.filter(s => !s.archived).length > discoveryPolicy.maxSessions) ctx.addIssue({ code: 'custom', message: 'Active session capacity exceeded' });
  const ids = new Set<string>();
  for (const s of state.sessions) {
    const candidates = new Set(s.snapshot.candidates.map(c => c.id));
    if ((s.archived && s.archived.revision !== s.revisions.length) || ids.has(s.id) || candidates.size !== s.snapshot.candidates.length || s.company !== s.snapshot.input.company || s.company !== s.snapshot.context.company || s.snapshot.input.campaignId !== s.snapshot.context.campaignId || s.snapshot.input.targetId !== s.snapshot.context.targetId || s.revisions.some((r, i) => r.revision !== i + 1 || new Set(r.selectedIds).size !== r.selectedIds.length || r.selectedIds.some(id => !candidates.has(id)))) ctx.addIssue({ code: 'custom', message: 'Invalid discovery state' });
    ids.add(s.id);
  }
});
type State = z.infer<typeof stateSchema>;
export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export class DiscoveryStore {
  constructor(private readonly file = path.join(process.cwd(), 'data/keyword-discovery/sessions.json'), private readonly now = () => Date.now()) {}
  private async read(): Promise<State> {
    try {
      const stat = await fs.stat(this.file);
      if (stat.size > discoveryPolicy.maxBytes) throw new Error('size');
      return stateSchema.parse(JSON.parse(await fs.readFile(this.file, 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { schemaVersion: 1, sessions: [] };
      throw new DiscoveryError('STORE_UNAVAILABLE', 503);
    }
  }
  private async mutate<T>(fn: (state: State) => T): Promise<T> {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const lock = `${this.file}.lock`;
    // Atomic mkdir is cross-process on the same filesystem. Never steal a potentially live lock.
    let acquired = false;
    for (let i = 0; i < 100; i++) {
      try { await fs.mkdir(lock, { mode: 0o700 }); acquired = true; break; }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw new DiscoveryError('STORE_UNAVAILABLE', 503); await new Promise(r => setTimeout(r, 20)); }
    }
    if (!acquired) throw new DiscoveryError('STORE_BUSY', 503);
    const temp = `${this.file}.${randomUUID()}.tmp`;
    try {
      const state = await this.read(); const result = fn(state);
      const body = JSON.stringify(stateSchema.parse(state));
      if (Buffer.byteLength(body) > discoveryPolicy.maxBytes) throw new DiscoveryError('STORE_CAPACITY', 409);
      const handle = await fs.open(temp, 'wx', 0o600);
      try { await handle.writeFile(body); await handle.sync(); } finally { await handle.close(); }
      await fs.rename(temp, this.file);
      const directory = await fs.open(path.dirname(this.file), 'r');
      try { await directory.sync(); } finally { await directory.close(); }
      return result;
    } finally { await fs.rm(temp, { force: true }); await fs.rmdir(lock); }
  }
  private lookup(state: State, company: string, id: string, binding: string) {
    // Caller authenticates tenant BEFORE invoking store; scoped lookup never probes other tenants.
    const s = state.sessions.find(s => s.company === company && s.id === id);
    if (!s) throw new DiscoveryError('SESSION_NOT_FOUND', 404);
    if (s.binding !== binding) throw new DiscoveryError('BINDING_CHANGED', 409);
    return s;
  }
  private view(s: State['sessions'][number], revision = s.revisions.length, policy = defaultDiscoveryPolicy): DiscoverySession {
    const r = s.revisions[revision - 1];
    if (!r) throw new DiscoveryError('REVISION_NOT_FOUND', 404);
    const expires = Math.min(Date.parse(s.expiresAt ?? new Date(Date.parse(s.snapshot.readAt) + discoveryPolicy.cacheMs).toISOString()), Date.parse(s.snapshot.readAt) + policy.cacheMs);
    return { archived: !!s.archived, archivedAt: s.archived?.at, executionEligible: !s.archived && this.now() < expires, archiveDue: this.now() >= Date.parse(s.createdAt) + policy.retentionMs, id: s.id, revision: r.revision, createdAt: s.createdAt, savedAt: r.savedAt, selectedIds: r.selectedIds, snapshot: s.snapshot, stale: !!s.archived || this.now() >= expires, expiresAt: new Date(s.archived ? Math.min(expires, Date.parse(s.archived.at)) : expires).toISOString() };
  }
  async create(snapshot: DiscoverySnapshot, binding: string, actor: string, cacheKey: string, sourceExpiresAt?: string) {
    return this.mutate(state => {
      if (state.sessions.filter(s => !s.archived).length >= discoveryPolicy.maxSessions) throw new DiscoveryError('STORE_CAPACITY', 409);
      const now = new Date(this.now()).toISOString();
      const s = { id: randomUUID(), company: snapshot.input.company, binding, cacheKey, createdAt: now, expiresAt: new Date(Math.min(Date.parse(snapshot.readAt) + (state.policy ?? defaultDiscoveryPolicy).cacheMs, sourceExpiresAt ? Date.parse(sourceExpiresAt) : Infinity)).toISOString(), snapshot: snapshotSchema.parse(snapshot), revisions: [{ revision: 1, savedAt: now, actor, selectedIds: [] as string[] }] };
      state.sessions.push(s); return this.view(s, undefined, state.policy);
    });
  }
  async get(company: string, id: string, binding: string, revision?: number) {
    const state = await this.read(); return this.view(this.lookup(state, company, id, binding), revision, state.policy);
  }
  async list(company: string, binding: string, includeArchived = false) {
    const state = await this.read();
    return state.sessions.filter(s => s.company === company && s.binding === binding && (includeArchived || !s.archived)).reverse().map(s => {
      const view = this.view(s, undefined, state.policy);
      return { id: s.id, revision: s.revisions.length, campaignId: s.snapshot.input.campaignId, targetId: s.snapshot.input.targetId, createdAt: s.createdAt, readAt: s.snapshot.readAt, from: s.snapshot.input.from, to: s.snapshot.input.to, stale: view.stale, archived: view.archived, archiveDue: view.archiveDue };
    });
  }
  async policy() { return (await this.read()).policy ?? { ...defaultDiscoveryPolicy }; }
  async updatePolicy(expectedRevision: number, values: Omit<DiscoveryPolicy, 'revision'>, actor: string) {
    return this.mutate(state => {
      const before = state.policy ?? defaultDiscoveryPolicy;
      if (before.revision !== expectedRevision) throw new DiscoveryError('REVISION_CONFLICT', 409);
      const parsed = discoveryPolicySchema.safeParse({ ...values, revision: expectedRevision + 1 });
      if (!parsed.success) throw new DiscoveryError('INVALID_INPUT', 400);
      const after = parsed.data;
      // Pin existing expiries before any increase; a policy edit never extends old evidence.
      for (const s of state.sessions) s.expiresAt = new Date(Math.min(Date.parse(s.expiresAt ?? new Date(Date.parse(s.snapshot.readAt) + discoveryPolicy.cacheMs).toISOString()), Date.parse(s.snapshot.readAt) + before.cacheMs, Date.parse(s.snapshot.readAt) + after.cacheMs)).toISOString();
      state.policy = after;
      (state.policyAudit ??= []).push({ at: new Date(this.now()).toISOString(), actor, before, after });
      return after;
    });
  }
  async archive(company: string, id: string, binding: string, expectedRevision: number, actor: string) {
    return this.mutate(state => {
      const s = this.lookup(state, company, id, binding);
      if (s.archived) throw new DiscoveryError('SESSION_ARCHIVED', 409);
      if (s.revisions.length !== expectedRevision) throw new DiscoveryError('REVISION_CONFLICT', 409);
      s.archived = { at: new Date(this.now()).toISOString(), actor, revision: expectedRevision };
      return this.view(s, undefined, state.policy);
    });
  }
  async select(company: string, id: string, binding: string, expectedRevision: number, selectedIds: string[], actor: string) {
    return this.mutate(state => {
      const s = this.lookup(state, company, id, binding);
      if (s.archived) throw new DiscoveryError('SESSION_ARCHIVED', 409);
      if (s.revisions.length !== expectedRevision) throw new DiscoveryError('REVISION_CONFLICT', 409);
      if (s.revisions.length >= discoveryPolicy.maxRevisions) throw new DiscoveryError('REVISION_CAPACITY', 409);
      if (new Set(selectedIds).size !== selectedIds.length || selectedIds.some(id => !s.snapshot.candidates.some(c => c.id === id))) throw new DiscoveryError('INVALID_SELECTION', 400);
      s.revisions.push({ revision: expectedRevision + 1, savedAt: new Date(this.now()).toISOString(), actor, selectedIds });
      return this.view(s, undefined, state.policy);
    });
  }
  async cached(company: string, binding: string, key: string, allowStale = false) {
    const state = await this.read();
    const s = state.sessions.filter(s => !s.archived && s.company === company && s.binding === binding && s.cacheKey === key).at(-1);
    if (!s) return null;
    const view = this.view(s, undefined, state.policy);
    if (allowStale ? this.now() - Date.parse(s.snapshot.readAt) >= Math.min(discoveryPolicy.staleMs, (state.policy ?? defaultDiscoveryPolicy).retentionMs) : view.stale) return null;
    return view;
  }
}
export const discoveryStore = new DiscoveryStore();
