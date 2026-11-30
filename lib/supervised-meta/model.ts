import { createHash } from 'node:crypto';
import { z } from 'zod';
export class MetaPauseError extends Error { constructor(public code: string, public status = 409) { super(code); } }
export function fail(code: string, status = 409): never { throw new MetaPauseError(code, status); }
// Canonical recursively sorted encoding; object insertion order cannot change approval identity.
export function canonical(v: unknown): string { if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`; if (v && typeof v === 'object') return `{${Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`; return JSON.stringify(v); }
export const hash = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
export const numericId = z.string().regex(/^\d{5,25}$/);
export const targetSchema = z.object({ company: z.string().min(1).max(64), account: numericId, campaign: numericId, adset: numericId }).strict();
export type Target = z.infer<typeof targetSchema>;
export const sourceSchema = z.object({ campaigns: z.array(numericId).min(2).max(3).refine(a => new Set(a).size === a.length), from: z.iso.date(), to: z.iso.date() }).strict().refine(s => s.from <= s.to && Date.parse(s.to) - Date.parse(s.from) <= 90 * 86400000);
export type Source = z.infer<typeof sourceSchema>;
export const policySchema = z.object({ revision: z.number().int().positive(), enabled: z.boolean(), killSwitch: z.boolean(), targets: z.array(targetSchema).max(20), dailyLimit: z.number().int().min(1).max(20), cooldownMs: z.number().int().min(60000).max(86400000) }).strict();
export type Policy = z.infer<typeof policySchema>;
export const defaultPolicy: Policy = { revision: 1, enabled: false, killSwitch: true, targets: [], dailyLimit: 1, cooldownMs: 3600000 };
export type Current = { target: Target; binding: string; readAt: number; complete: boolean; campaignStatus: string; accountStatus: string; status: string; effectiveStatus: string; version: string; configurationHash: string; activeSiblings: string[] };
export const fingerprint = (c: Current) => hash({ ...c, readAt: 0 });
export const planSchema = z.object({ id: z.string().uuid(), session: z.string().uuid(), revision: z.number().int().positive(), actor: z.string().min(1), target: targetSchema, source: sourceSchema, binding: z.string().min(1), fingerprint: z.string(), policyRevision: z.number().int().positive(), createdAt: z.number(), expiresAt: z.number(), diff: z.object({ action: z.literal('pause_one_adset'), before: z.literal('ACTIVE'), after: z.literal('PAUSED') }).strict() }).strict();
export type Plan = z.infer<typeof planSchema>;
export type Receipt = { target: Target; beforeVersion: string; afterVersion: string; operation: string };
export interface PauseAdapter {
  read(target: Target): Promise<Current>;
  eligible(target: Target, source: Source): Promise<void>;
  validate(target: Target, direction: 'pause' | 'undo'): Promise<void>;
  // Conditional submission must protect the expected version, parent membership and last-active rule.
  // A provider lacking those guarantees cannot implement this contract safely.
  submit(target: Target, direction: 'pause' | 'undo', expected: Current, operation: string): Promise<Receipt>;
  receipt(target: Target, operation: string): Promise<Receipt | null>;
}
export type Evidence = { target: Target; binding: string; policyRevision: number; expiresAt: number; staging: string; sharedAuthority: string; conditionalAdapter: string };
export type Gate = (target: Target, binding: string, revision: number) => Promise<Evidence | null>;
export function checkCurrent(c: Current, t: Target, now: number, status: 'ACTIVE' | 'PAUSED') {
  if (hash(c.target) !== hash(t) || !c.binding || !c.complete || !c.version || !c.configurationHash) fail('CURRENT_INCOMPLETE');
  if (!Number.isFinite(c.readAt) || now - c.readAt > 30000 || c.readAt > now + 1000) fail('CURRENT_STALE');
  if (c.accountStatus !== 'ACTIVE' || c.campaignStatus !== 'ACTIVE' || c.status !== status || c.effectiveStatus !== status) fail('STATUS_CHANGED');
  if (status === 'ACTIVE' && !c.activeSiblings.some(id => id !== t.adset && numericId.safeParse(id).success)) fail('LAST_ACTIVE_ADSET');
}
