import { describe, expect, it } from "vitest";
import { boundedPolicySchema, evaluateBoundedPolicy, type BoundedPolicy, type BoundedProposal, type BoundedTrustedSnapshot } from "../lib/automation/bounded-policy";

const now = 1_800_000_000_000;
const policy: BoundedPolicy = {
  schemaVersion: 1, revision: "r1", mode: "shadow", ownerRef: "owner-fixture", approverRef: "approver-fixture",
  companyIds: ["company-fixture"], accountIds: ["account-fixture"], campaignIds: ["campaign-fixture"],
  action: "google_daily_budget", currency: "USD", moneyScale: 100,
  validFromMs: now - 1000, expiresAtMs: now + 1000, direction: "lower_only",
  maxChangeBps: 500, maxAbsoluteChange: 50, floor: 100, ceiling: 2000,
  maxDailyAbsoluteDelta: 100, maxDailyAttempts: 2, cooldownMs: 100,
  maxDataAgeMs: 500, sourceIds: ["source-fixture"], minSamples: 10,
};
const proposal: BoundedProposal = {
  companyId: "company-fixture", accountId: "account-fixture", campaignId: "campaign-fixture",
  action: "google_daily_budget", currency: "USD", moneyScale: 100, currentValue: 1000, proposedValue: 950,
};
const trusted: BoundedTrustedSnapshot = {
  callerVerifiedServerAuthority: true, runtimeAttested: true, killSwitchActive: false, revoked: false,
  activeRevision: "r1", nowMs: now, authorityValidUntilMs: now + 1000,
  companyId: proposal.companyId, accountId: proposal.accountId, campaignId: proposal.campaignId,
  currency: "USD", moneyScale: 100, currentValue: 1000, ownershipVerified: true, currencyScaleVerified: true,
  explicitlyShared: false, referenceCount: 1, linkedCampaignIds: [proposal.campaignId],
  sourceId: "source-fixture", sourceVerified: true, observedAtMs: now - 500, sampleCount: 10,
  quotaVerified: true, quotaRevision: "r1", quotaDayStartMs: Math.floor(now / 86400000) * 86400000,
  consumedAbsoluteDelta: 50, consumedAttempts: 1, lastAttemptAtMs: now - 100,
};
const evaluate = (p: unknown = policy, q: unknown = proposal, t: unknown = trusted) => evaluateBoundedPolicy(p, q, t);
const deny = (p: unknown, q: unknown, t: unknown, reason: string) => {
  const result = evaluateBoundedPolicy(p, q, t);
  expect(result).toMatchObject({ candidate: false, eligibleForShadow: false, executionAllowed: false });
  expect(result.reasons).toContain(reason);
};

describe("bounded draft policy contract", () => {
  it.each(["shadow", "canary"])("%s candidate at inclusive caps never permits execution", mode => {
    expect(evaluate({ ...policy, mode })).toEqual({ candidate: true, eligibleForShadow: true, executionAllowed: false, reasons: [] });
  });
  it("defaults only mode to off; missing configuration never becomes business defaults", () => {
    const { mode: omitted, ...draft } = policy;
    void omitted;
    expect(boundedPolicySchema.parse(draft).mode).toBe("off");
    deny(draft, proposal, trusted, "MODE_OFF");
    for (const p of [undefined, {}, { mode: "shadow" }]) deny(p, proposal, trusted, "INVALID_POLICY");
  });
  it.each(["maxChangeBps", "maxAbsoluteChange", "floor", "ceiling", "maxDailyAbsoluteDelta", "maxDailyAttempts", "cooldownMs", "maxDataAgeMs", "minSamples"])("rejects missing/negative/NaN/fractional %s", field => {
    for (const value of [undefined, -1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1]) deny({ ...policy, [field]: value }, proposal, trusted, "INVALID_POLICY");
  });
  it.each([
    { companyIds: [] }, { accountIds: ["*"] }, { campaignIds: [" "] }, { sourceIds: ["source-fixture", "source-fixture"] },
    { floor: 3000 }, { maxChangeBps: 10001 }, { maxAbsoluteChange: 101 }, { expiresAtMs: now - 1000 },
    { moneyScale: 3 }, { currency: "usd" }, { action: "meta_budget" }, { approved: true }, { runtimeAttested: true },
  ])("rejects invalid/forged policy %j", patch => deny({ ...policy, ...patch }, proposal, trusted, "INVALID_POLICY"));
  it.each([
    [{ callerVerifiedServerAuthority: false }, "AUTHORITY_UNVERIFIED"],
    [{ runtimeAttested: false }, "RUNTIME_UNVERIFIED"], [{ killSwitchActive: true }, "KILLED"], [{ revoked: true }, "REVOKED"],
    [{ activeRevision: "r2" }, "REVISION_MISMATCH"], [{ nowMs: now + 1000 }, "OUTSIDE_VALIDITY"],
    [{ nowMs: now - 1001 }, "OUTSIDE_VALIDITY"], [{ authorityValidUntilMs: now }, "OUTSIDE_VALIDITY"],
    [{ explicitlyShared: true }, "OWNERSHIP_UNVERIFIED"], [{ ownershipVerified: false }, "OWNERSHIP_UNVERIFIED"],
    [{ referenceCount: 2 }, "OWNERSHIP_UNVERIFIED"], [{ linkedCampaignIds: ["foreign"] }, "OWNERSHIP_UNVERIFIED"],
    [{ currencyScaleVerified: false }, "CURRENCY_MISMATCH"], [{ currency: "EUR" }, "CURRENCY_MISMATCH"],
    [{ moneyScale: 1000000 }, "CURRENCY_MISMATCH"], [{ currentValue: 999 }, "CURRENT_VALUE_MISMATCH"],
    [{ sourceVerified: false }, "SOURCE_UNVERIFIED"], [{ sourceId: "foreign" }, "SOURCE_UNVERIFIED"],
    [{ observedAtMs: now - 501 }, "DATA_STALE"], [{ observedAtMs: now + 1 }, "DATA_STALE"],
    [{ sampleCount: 9 }, "SAMPLE_MINIMUM"], [{ quotaVerified: false }, "QUOTA_UNVERIFIED"],
    [{ quotaRevision: "r2" }, "QUOTA_UNVERIFIED"], [{ quotaDayStartMs: trusted.quotaDayStartMs - 86400000 }, "QUOTA_UNVERIFIED"],
    [{ lastAttemptAtMs: null }, "QUOTA_UNVERIFIED"], [{ lastAttemptAtMs: now - 99 }, "COOLDOWN"],
    [{ lastAttemptAtMs: now + 1 }, "COOLDOWN"], [{ consumedAbsoluteDelta: 51 }, "DAILY_CAP"],
    [{ consumedAttempts: 2 }, "ATTEMPT_CAP"],
  ] as const)("blocks trusted snapshot failure %j", (patch, reason) => deny(policy, proposal, { ...trusted, ...patch }, reason));
  it("blocks unknown and partial trusted state rather than zero-filling", () => {
    for (const field of Object.keys(trusted)) deny(policy, proposal, { ...trusted, [field]: undefined }, "INVALID_TRUSTED_SNAPSHOT");
    for (const field of ["consumedAbsoluteDelta", "consumedAttempts", "explicitlyShared", "referenceCount"]) deny(policy, proposal, { ...trusted, [field]: null }, "INVALID_TRUSTED_SNAPSHOT");
  });
  it.each(["companyId", "accountId", "campaignId"])("requires exact %s membership and independent binding", field => {
    deny(policy, { ...proposal, [field]: "foreign" }, trusted, "SCOPE_MISMATCH");
    deny(policy, proposal, { ...trusted, [field]: "foreign" }, "SCOPE_MISMATCH");
  });
  it("checks direction, no-op, percentage, absolute and floor/ceiling independently", () => {
    deny(policy, { ...proposal, proposedValue: 1050 }, trusted, "DIRECTION");
    expect(evaluate({ ...policy, direction: "either" }, { ...proposal, proposedValue: 1050 }).candidate).toBe(true);
    deny(policy, { ...proposal, proposedValue: 1000 }, trusted, "NO_CHANGE");
    deny({ ...policy, maxChangeBps: 499 }, proposal, trusted, "CHANGE_CAP");
    deny({ ...policy, maxAbsoluteChange: 49 }, proposal, trusted, "CHANGE_CAP");
    deny({ ...policy, floor: 951 }, proposal, trusted, "BUDGET_BOUNDS");
    deny({ ...policy, ceiling: 999 }, proposal, trusted, "BUDGET_BOUNDS");
    deny(policy, { ...proposal, currentValue: 0 }, trusted, "INVALID_PROPOSAL");
  });
  it("does not offset consumed absolute deltas, accept signed consumption, or infer an approval grant", () => {
    deny(policy, proposal, { ...trusted, consumedAbsoluteDelta: -50 }, "INVALID_TRUSTED_SNAPSHOT");
    deny({ ...policy, ownerRef: "approved", approverRef: "XAC-NHAN" }, proposal, { ...trusted, callerVerifiedServerAuthority: false }, "AUTHORITY_UNVERIFIED");
    deny(policy, { ...proposal, approved: true }, trusted, "INVALID_PROPOSAL");
  });
  it("uses exact wide-integer percentage arithmetic and is deterministic without mutating inputs", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const p = { ...policy, ceiling: max, maxAbsoluteChange: max, maxDailyAbsoluteDelta: max, maxChangeBps: 1 };
    const q = { ...proposal, currentValue: max, proposedValue: max - 900719925475 };
    const t = { ...trusted, currentValue: max, consumedAbsoluteDelta: 0, consumedAttempts: 0, lastAttemptAtMs: null };
    deny(p, q, t, "CHANGE_CAP");
    const before = JSON.stringify([policy, proposal, trusted]);
    expect(evaluate()).toEqual(evaluate());
    expect(JSON.stringify([policy, proposal, trusted])).toBe(before);
  });
});
