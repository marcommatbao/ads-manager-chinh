import type { GoogleCampaignState } from "@/lib/campaigns/mutations"
import { ProposalError, type Proposal } from "./proposals"

export type UndoObservationOutcome = "desired_state_observed" | "different_state_observed" | "scope_unverified" | "read_failed"

/** Validate normalized ownership independently: a persisted `safe` flag alone is not evidence. */
function scoped(value: unknown): value is GoogleCampaignState {
  if (!value || typeof value !== "object") return false
  const s = value as GoogleCampaignState
  const o = s.budgetOwnership
  return typeof s.accountId === "string" && /^\d+$/.test(s.accountId) &&
    Number.isSafeInteger(s.campaignId) && s.campaignId > 0 &&
    s.resourceName === `customers/${s.accountId}/campaigns/${s.campaignId}` &&
    typeof s.budgetResourceName === "string" && new RegExp(`^customers/${s.accountId}/campaignBudgets/\\d+$`).test(s.budgetResourceName) &&
    typeof s.currency === "string" && /^[A-Z]{3}$/.test(s.currency) &&
    Number.isSafeInteger(s.dailyBudget) && s.dailyBudget > 0 &&
    ["ENABLED", "PAUSED"].includes(s.status) && o?.safe === true && o.explicitlyShared === false &&
    o.referenceCount === 1 && Array.isArray(o.linkedCampaigns) && o.linkedCampaigns.length === 1 && o.linkedCampaigns[0] === s.resourceName
}
function fingerprint(s: GoogleCampaignState): string {
  return JSON.stringify([s.accountId, s.currency, s.resourceName, s.budgetResourceName, s.dailyBudget, s.budgetOwnership])
}

/** Only the immutable Google dm daily-budget inverse format is supported. No historical result is trusted. */
export function approvedUndoExpected(p: Proposal): GoogleCampaignState {
  const s = p.summary, expected = s.ownershipAfter, before = s.ownershipBefore
  if (p.kind !== "undo" || typeof p.payload.changeId !== "string" || !/^dm:.+/.test(p.payload.changeId) ||
      p.target !== `undo:${p.payload.changeId}` || typeof p.company !== "string" || !p.company.trim() || s.company !== p.company ||
      s.field !== "daily_budget" || !scoped(expected) || !scoped(before) ||
      s.entityId !== String(expected.campaignId) || s.restore !== expected.dailyBudget || s.current !== before.dailyBudget ||
      s.account_id !== expected.accountId || s.currency !== expected.currency ||
      before.status !== expected.status || fingerprint({ ...expected, dailyBudget: before.dailyBudget }) !== fingerprint(before) ||
      p.fingerprint !== fingerprint(before)) throw new ProposalError("Unsupported or unbound undo reconciliation")
  return expected
}

/** Equality proves current state only, never which writer caused it. No mutation/receipt/status promotion. */
export function assessUndoObservation(p: Proposal, observed: unknown, readFailed = false): UndoObservationOutcome {
  const expected = approvedUndoExpected(p)
  if (readFailed) return "read_failed"
  if (!scoped(observed) || observed.accountId !== expected.accountId || observed.currency !== expected.currency ||
      observed.campaignId !== expected.campaignId || observed.resourceName !== expected.resourceName ||
      observed.budgetResourceName !== expected.budgetResourceName) return "scope_unverified"
  return fingerprint(observed) === fingerprint(expected) && observed.status === expected.status
    ? "desired_state_observed" : "different_state_observed"
}
