import { createHash } from 'node:crypto';
import { z } from 'zod';
import { DiscoveryError, identity, numericId } from '@/lib/keyword-discovery/schema';
export const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const fail = (code: string, status = 409): never => { throw new DiscoveryError(code, status); };
export const targetSchema = z.object({ company: z.string().min(1).max(64), account: z.string().regex(/^\d{10}$/), campaign: numericId, adGroup: numericId }).strict();
export type Target = z.infer<typeof targetSchema>;
export const sameTarget = (a: Target, b: Target) => hash(a) === hash(b);
export const keywordSchema = z.object({ text: z.string().min(1).max(80).refine(v => v === v.trim() && !/[\u0000-\u001f\u007f\[\]]/.test(v)), match: z.literal('EXACT'), negative: z.literal(false), status: z.literal('ENABLED') }).strict();
export type Addition = z.infer<typeof keywordSchema>;
export const policySchema = z.object({ revision: z.number().int().positive(), enabled: z.boolean(), killSwitch: z.boolean(), targets: z.array(targetSchema).max(20), dailyLimit: z.number().int().min(1).max(20), cooldownMs: z.number().int().min(60_000).max(86400_000) }).strict();
export type Policy = z.infer<typeof policySchema>;
export const defaultPolicy: Policy = { revision: 1, enabled: false, killSwitch: true, targets: [], dailyLimit: 1, cooldownMs: 3600_000 };
export const planSchema = z.object({ id: z.string().uuid(), sessionId: z.string().uuid(), revision: z.number().int().positive(), target: targetSchema, binding: z.string().regex(/^[a-f0-9]{64}$/), policyRevision: z.number().int().positive(), contextHash: z.string(), createdBy: z.string().min(1), createdAt: z.number().int(), expiresAt: z.number().int(), additions: z.array(keywordSchema).min(1).max(20) }).strict();
export type Plan = z.infer<typeof planSchema>;
export type Resource = { text: string; match: 'EXACT' | 'PHRASE' | 'BROAD'; negative: boolean; status: 'ENABLED' | 'PAUSED' | 'REMOVED'; resourceName: string; target: Target };
export type Current = { target: Target; binding: string; readAt: number; campaignStatus: 'ENABLED' | 'PAUSED'; adGroupStatus: 'ENABLED' | 'PAUSED'; search: boolean; contextHash: string; contextComplete: boolean; inventoryComplete: boolean; negativesComplete: boolean; inventory: Resource[]; negatives: { text: string; match: 'EXACT' | 'PHRASE' | 'BROAD' }[] };
/** Action-specific SDK/connector boundary. No raw operations, metric IDs, or generic mutate capability. */
export interface KeywordAdapter {
  readCurrent(target: Target): Promise<Current>;
  validateExact(target: Target, additions: readonly Addition[]): Promise<void>;
  createExact(target: Target, additions: readonly Addition[]): Promise<{ resources: string[] }>;
  readResources(target: Target, names: readonly string[]): Promise<Resource[]>;
  removeCreated(target: Target, resources: readonly Resource[]): Promise<void>;
}
/** Must be supplied by an operations-owned attestor, never an API boolean or environment variable. */
export type RuntimeEvidence = { target: Target; binding: string; policyRevision: number; expiresAt: number; stagingAccountEvidence: string; sharedAuthorityEvidence: string; adapterContractEvidence: string };
export type RuntimeGate = (target: Target, binding: string, policyRevision: number) => Promise<RuntimeEvidence | null>;
export function checkCurrent(c: Current, target: Target, binding: string, now: number) {
  if (!sameTarget(c.target, target) || c.binding !== binding) fail('BINDING_CHANGED');
  if (!c.search || c.campaignStatus !== 'ENABLED' || c.adGroupStatus !== 'ENABLED') fail('TARGET_NOT_ENABLED');
  if (!Number.isFinite(c.readAt) || now - c.readAt > 30_000 || c.readAt > now + 1000) fail('CONTEXT_STALE');
  if (!c.contextHash || !c.contextComplete || !c.inventoryComplete || !c.negativesComplete) fail('CURRENT_EVIDENCE_INCOMPLETE');
}
export function checkDiff(c: Current, additions: readonly Addition[]) {
  const keys = additions.map(k => identity(k.text));
  if (new Set(keys).size !== keys.length) fail('DUPLICATE_SELECTION');
  for (const k of additions) {
    if (c.inventory.some(r => sameTarget(r.target, c.target) && identity(r.text) === identity(k.text) && r.match === 'EXACT' && !r.negative)) fail('KEYWORD_PRESENT');
    // Conservative: an overlapping phrase/broad negative is never silently approved.
    const words = identity(k.text).split(' ');
    if (c.negatives.some(n => n.match === 'EXACT' ? identity(n.text) === identity(k.text) : n.match === 'PHRASE' ? ` ${identity(k.text)} `.includes(` ${identity(n.text)} `) : identity(n.text).split(' ').every(w => words.includes(w)))) fail('NEGATIVE_CONFLICT');
  }
}
export function verifyReceipt(plan: Plan, names: readonly string[]) {
  const prefix = `customers/${plan.target.account}/adGroupCriteria/${plan.target.adGroup}~`;
  if (names.length !== plan.additions.length || new Set(names).size !== names.length || names.some(n => !n.startsWith(prefix) || !/^\d+$/.test(n.slice(prefix.length)))) fail('READBACK_MISMATCH');
}
export function verifyResources(plan: Plan, names: readonly string[], rows: Resource[]) {
  verifyReceipt(plan, names);
  if (rows.length !== names.length || new Set(rows.map(r => r.resourceName)).size !== names.length) fail('READBACK_MISMATCH');
  for (let i = 0; i < names.length; i++) {
    const row = rows.find(r => r.resourceName === names[i]); const intended = plan.additions[i];
    if (!row || !sameTarget(row.target, plan.target) || row.text !== intended.text || row.match !== intended.match || row.status !== intended.status || row.negative !== false) fail('READBACK_MISMATCH');
  }
}
