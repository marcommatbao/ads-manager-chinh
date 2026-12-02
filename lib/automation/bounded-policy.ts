import { z } from "zod";

const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positive = integer.positive();
const id = z.string().min(1).regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]*$/);
const ids = z.array(id).nonempty().refine(v => new Set(v).size === v.length);
const time = integer;

/** Draft configuration only. References and mode never constitute authorization. */
export const boundedPolicySchema = z.strictObject({
  schemaVersion: z.literal(1),
  revision: id,
  mode: z.enum(["off", "shadow", "canary"]).default("off"),
  ownerRef: id,
  approverRef: id,
  companyIds: ids,
  accountIds: ids,
  campaignIds: ids,
  action: z.literal("google_daily_budget"),
  currency: z.string().regex(/^[A-Z]{3}$/),
  moneyScale: z.union([z.literal(1), z.literal(10), z.literal(100), z.literal(1000), z.literal(10000), z.literal(100000), z.literal(1000000)]),
  validFromMs: time,
  expiresAtMs: time,
  direction: z.enum(["lower_only", "either"]),
  // Integer basis points avoid floating point percentage arithmetic.
  maxChangeBps: integer.max(10000),
  maxAbsoluteChange: integer,
  floor: positive,
  ceiling: positive,
  maxDailyAbsoluteDelta: integer,
  maxDailyAttempts: positive,
  cooldownMs: integer,
  maxDataAgeMs: positive,
  sourceIds: ids,
  minSamples: positive,
}).superRefine((p, ctx) => {
  if (p.validFromMs >= p.expiresAtMs || p.floor > p.ceiling || p.maxAbsoluteChange > p.maxDailyAbsoluteDelta) {
    ctx.addIssue({ code: "custom", message: "Inconsistent validity, money bounds or caps" });
  }
});
export type BoundedPolicy = z.infer<typeof boundedPolicySchema>;

export const boundedProposalSchema = z.strictObject({
  companyId: id, accountId: id, campaignId: id,
  action: z.literal("google_daily_budget"),
  currency: z.string().regex(/^[A-Z]{3}$/), moneyScale: positive,
  currentValue: positive, proposedValue: positive,
});
export type BoundedProposal = z.infer<typeof boundedProposalSchema>;

/** SERVER-ONLY input. Never deserialize this snapshot from a proposal/request body.
 * Flags are evidence supplied by a verified caller, not evidence this module can prove.
 * currentValue/entity/source/quota must be read independently of proposal claims.
 */
export const boundedTrustedSnapshotSchema = z.strictObject({
  callerVerifiedServerAuthority: z.boolean(),
  runtimeAttested: z.boolean(), killSwitchActive: z.boolean(), revoked: z.boolean(),
  activeRevision: id, nowMs: time,
  authorityValidUntilMs: time,
  companyId: id, accountId: id, campaignId: id,
  currency: z.string().regex(/^[A-Z]{3}$/), moneyScale: positive,
  currentValue: positive,
  ownershipVerified: z.boolean(), currencyScaleVerified: z.boolean(),
  explicitlyShared: z.boolean(), referenceCount: positive,
  linkedCampaignIds: ids,
  sourceId: id, sourceVerified: z.boolean(), observedAtMs: time, sampleCount: integer,
  quotaVerified: z.boolean(), quotaRevision: id,
  // UTC calendar-day counters include reserved/submitted/unknown attempts and
  // sum ABSOLUTE deltas. Opposing changes never release or offset consumption.
  quotaDayStartMs: time, consumedAbsoluteDelta: integer, consumedAttempts: integer,
  lastAttemptAtMs: time.nullable(),
});
export type BoundedTrustedSnapshot = z.infer<typeof boundedTrustedSnapshotSchema>;
export type BoundedPolicyReason = "INVALID_POLICY" | "INVALID_PROPOSAL" | "INVALID_TRUSTED_SNAPSHOT" |
  "MODE_OFF" | "AUTHORITY_UNVERIFIED" | "RUNTIME_UNVERIFIED" | "KILLED" | "REVOKED" |
  "REVISION_MISMATCH" | "OUTSIDE_VALIDITY" | "SCOPE_MISMATCH" | "CURRENCY_MISMATCH" |
  "OWNERSHIP_UNVERIFIED" | "CURRENT_VALUE_MISMATCH" | "SOURCE_UNVERIFIED" |
  "DATA_STALE" | "SAMPLE_MINIMUM" | "QUOTA_UNVERIFIED" | "COOLDOWN" |
  "DIRECTION" | "NO_CHANGE" | "BUDGET_BOUNDS" | "CHANGE_CAP" | "DAILY_CAP" | "ATTEMPT_CAP";
export interface BoundedPolicyEvaluation {
  eligibleForShadow: boolean;
  candidate: boolean;
  executionAllowed: false;
  reasons: BoundedPolicyReason[];
}

/** Pure deterministic draft assessment; no grants, reservations, I/O or execution. */
export function evaluateBoundedPolicy(policy: unknown, proposal: unknown, trustedSnapshot: unknown): BoundedPolicyEvaluation {
  const reasons: BoundedPolicyReason[] = [];
  const result = (): BoundedPolicyEvaluation => ({ eligibleForShadow: reasons.length === 0, candidate: reasons.length === 0, executionAllowed: false, reasons });
  const parsedPolicy = boundedPolicySchema.safeParse(policy);
  const parsedProposal = boundedProposalSchema.safeParse(proposal);
  const parsedSnapshot = boundedTrustedSnapshotSchema.safeParse(trustedSnapshot);
  if (!parsedPolicy.success) reasons.push("INVALID_POLICY");
  if (!parsedProposal.success) reasons.push("INVALID_PROPOSAL");
  if (!parsedSnapshot.success) reasons.push("INVALID_TRUSTED_SNAPSHOT");
  if (!parsedPolicy.success || !parsedProposal.success || !parsedSnapshot.success) return result();
  const p = parsedPolicy.data, q = parsedProposal.data, t = parsedSnapshot.data;
  if (p.mode === "off") reasons.push("MODE_OFF");
  if (!t.callerVerifiedServerAuthority) reasons.push("AUTHORITY_UNVERIFIED");
  if (!t.runtimeAttested) reasons.push("RUNTIME_UNVERIFIED");
  if (t.killSwitchActive) reasons.push("KILLED");
  if (t.revoked) reasons.push("REVOKED");
  if (p.revision !== t.activeRevision) reasons.push("REVISION_MISMATCH");
  if (t.nowMs < p.validFromMs || t.nowMs >= p.expiresAtMs || t.nowMs >= t.authorityValidUntilMs) reasons.push("OUTSIDE_VALIDITY");
  if (!p.companyIds.includes(q.companyId) || !p.accountIds.includes(q.accountId) || !p.campaignIds.includes(q.campaignId) ||
      q.companyId !== t.companyId || q.accountId !== t.accountId || q.campaignId !== t.campaignId) reasons.push("SCOPE_MISMATCH");
  if (!t.currencyScaleVerified || q.currency !== p.currency || t.currency !== p.currency || q.moneyScale !== p.moneyScale || t.moneyScale !== p.moneyScale) reasons.push("CURRENCY_MISMATCH");
  if (!t.ownershipVerified || t.explicitlyShared || t.referenceCount !== 1 || t.linkedCampaignIds.length !== 1 || t.linkedCampaignIds[0] !== q.campaignId) reasons.push("OWNERSHIP_UNVERIFIED");
  if (q.currentValue !== t.currentValue) reasons.push("CURRENT_VALUE_MISMATCH");
  if (!t.sourceVerified || !p.sourceIds.includes(t.sourceId)) reasons.push("SOURCE_UNVERIFIED");
  if (t.observedAtMs > t.nowMs || t.nowMs - t.observedAtMs > p.maxDataAgeMs) reasons.push("DATA_STALE");
  if (t.sampleCount < p.minSamples) reasons.push("SAMPLE_MINIMUM");
  const dayStart = Math.floor(t.nowMs / 86400000) * 86400000;
  if (!t.quotaVerified || t.quotaRevision !== p.revision || t.quotaDayStartMs !== dayStart ||
      (t.consumedAttempts > 0 && t.lastAttemptAtMs === null) ||
      (t.consumedAbsoluteDelta > 0 && t.consumedAttempts === 0)) reasons.push("QUOTA_UNVERIFIED");
  if (t.lastAttemptAtMs !== null && (t.lastAttemptAtMs > t.nowMs || t.nowMs - t.lastAttemptAtMs < p.cooldownMs)) reasons.push("COOLDOWN");
  if (p.direction === "lower_only" && q.proposedValue > q.currentValue) reasons.push("DIRECTION");
  const delta = BigInt(Math.abs(q.proposedValue - q.currentValue));
  if (delta === BigInt(0)) reasons.push("NO_CHANGE");
  if (q.currentValue < p.floor || q.currentValue > p.ceiling || q.proposedValue < p.floor || q.proposedValue > p.ceiling) reasons.push("BUDGET_BOUNDS");
  if (delta > BigInt(p.maxAbsoluteChange) || delta * BigInt(10000) > BigInt(q.currentValue) * BigInt(p.maxChangeBps)) reasons.push("CHANGE_CAP");
  if (BigInt(t.consumedAbsoluteDelta) + delta > BigInt(p.maxDailyAbsoluteDelta)) reasons.push("DAILY_CAP");
  if (t.consumedAttempts >= p.maxDailyAttempts) reasons.push("ATTEMPT_CAP");
  return result();
}
