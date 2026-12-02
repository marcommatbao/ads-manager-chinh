import { expect, it } from "vitest"
import { assessUndoObservation } from "../lib/mcp/undo-reconciliation"
import type { Proposal } from "../lib/mcp/proposals"
const state = { campaignId: 123, name: "fixture", status: "ENABLED", resourceName: "customers/456/campaigns/123",
  budgetResourceName: "customers/456/campaignBudgets/789", accountId: "456", currency: "VND", dailyBudget: 285000,
  budgetOwnership: { explicitlyShared: false, referenceCount: 1, linkedCampaigns: ["customers/456/campaigns/123"], safe: true } }
const expected = { ...state, dailyBudget: 300000 }
const p: Proposal = { id: "prop_fixture", keyId: "key", userId: "user", kind: "undo", company: "MBC", target: "undo:dm:original",
  payload: { changeId: "dm:original" }, fingerprint: JSON.stringify([state.accountId, state.currency, state.resourceName, state.budgetResourceName, state.dailyBudget, state.budgetOwnership]),
  summary: { company: "MBC", entityId: "123", field: "daily_budget", current: 285000, restore: 300000, account_id: "456", currency: "VND", ownershipBefore: state, ownershipAfter: expected },
  createdAt: "2026-12-01T00:00:00.000Z", expiresAt: "2026-12-01T00:15:00.000Z" }
it("observes equality without attribution and distinguishes drift/read failure", () => {
  expect(assessUndoObservation(p, expected)).toBe("desired_state_observed")
  expect(assessUndoObservation(p, state)).toBe("different_state_observed")
  expect(assessUndoObservation(p, { ...expected, status: "PAUSED" })).toBe("different_state_observed")
  expect(assessUndoObservation(p, undefined, true)).toBe("read_failed")
})
it("fails closed on account/resource/currency/ownership ambiguity, even with safe=true", () => {
  for (const change of [{ accountId: "999" }, { campaignId: 456 }, { currency: "USD" }, { budgetResourceName: "customers/456/campaignBudgets/999" },
    { budgetOwnership: { ...state.budgetOwnership, explicitlyShared: true } }, { budgetOwnership: { ...state.budgetOwnership, referenceCount: 2 } },
    { budgetOwnership: { ...state.budgetOwnership, linkedCampaigns: [] } }, { dailyBudget: NaN }, { status: "UNKNOWN" }]) {
    expect(assessUndoObservation(p, { ...expected, ...change })).toBe("scope_unverified")
  }
})
it("accepts a consistently bound installation company without a hardcoded tenant list", () => {
  const proposal = { ...p, company: "CUSTOM", summary: { ...p.summary, company: "CUSTOM" } };
  expect(assessUndoObservation(proposal, expected)).toBe("desired_state_observed");
});
it("rejects unsupported inverse, inconsistent approved restore and forged persisted safe flag", () => {
  for (const changed of [{ ...p, kind: "budget" }, { ...p, target: "undo:guard:original" }, { ...p, company: "MBI" },
    { ...p, fingerprint: "forged" }, { ...p, summary: { ...p.summary, restore: 123 } },
    { ...p, summary: { ...p.summary, ownershipAfter: { ...expected, budgetOwnership: { ...state.budgetOwnership, explicitlyShared: true } } } }]) {
    expect(() => assessUndoObservation(changed, expected)).toThrow()
  }
})
