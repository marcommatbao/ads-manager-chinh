import { getCurrentUser } from "@/lib/auth"
import { canAccessCompany } from "@/lib/permissions"
import { GOOGLE_CUSTOMER_IDS } from "@/lib/google-ads-client"
import { readGoogleCampaignState } from "@/lib/campaigns/mutations"
import { getProposalForInspection } from "./proposals"
import { listKeys } from "./store"
import { approvedUndoExpected } from "./undo-reconciliation"
import { ProposalClaims, proposalPayloadHash } from "./proposal-claims"
import { existsSync } from "node:fs"
import path from "node:path"
export class ObservationError extends Error {
  constructor(public code: string, public status: number) { super(code) }
}
export async function requireObservationAdmin() {
  const u = await getCurrentUser()
  if (!u) throw new ObservationError("UNAUTHORIZED", 401)
  if (u.role !== "super_admin" || u.mustChangePassword) throw new ObservationError("FORBIDDEN", 403)
  return u
}
async function binding(id: string) {
  const user = await requireObservationAdmin()
  const p = getProposalForInspection(id)
  // Conservative owner policy: even super admins inspect only their own key/proposal.
  if (!p || p.userId !== user.id || !canAccessCompany(user, p.company)) throw new ObservationError("FORBIDDEN", 403)
  const key = listKeys().find(k => k.id === p.keyId)
  if (!key || key.userId !== user.id || key.revokedAt || key.mode !== "write") throw new ObservationError("FORBIDDEN", 403)
  const expected = approvedUndoExpected(p)
  if (GOOGLE_CUSTOMER_IDS[p.company]?.replace(/-/g, "") !== expected.accountId) throw new ObservationError("SCOPE_CHANGED", 409)
  return { user, p, expected, hash: proposalPayloadHash(p) }
}
export async function undoObservation(id: string, revision?: number) {
  const initial = await binding(id)
  const file = path.join(process.cwd(), "data", "mcp-proposal-claims.sqlite")
  if (!existsSync(file)) throw new ObservationError("STORE_UNAVAILABLE", 503)
  const store = new ProposalClaims(file)
  try {
    if (store.observationReadiness() !== "ready") return { readiness: "migration_required", executionProven: false, retryAllowed: false }
    const current = store.undoRevision(initial.p)
    if (revision === undefined) return { readiness: "ready", proposalId: id, revision: current,
      observations: store.undoObservations(initial.p, Math.max(0, current - 100)).map(({ revision, outcome, recordedAt }) => ({ revision, outcome, recordedAt })), executionProven: false, retryAllowed: false }
    if (current !== revision) throw new ObservationError("REVISION_CONFLICT", 409)
    const started = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    let observed: unknown, failed = false
    try {
      observed = await Promise.race([
        readGoogleCampaignState(initial.p.company, String(initial.expected.campaignId)),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("deadline")), 3000) }),
      ])
    } catch { failed = true } finally { clearTimeout(timer) }
    // The single read can finish late, but it has no continuation that can append.
    if (Date.now() - started >= 3000) { failed = true; observed = undefined }
    const fresh = await binding(id)
    if (fresh.user.id !== initial.user.id || fresh.hash !== initial.hash || store.undoRevision(fresh.p) !== revision) throw new ObservationError("REVISION_CONFLICT", 409)
    const result = store.recordUndoObservation({ proposal: fresh.p, actorId: fresh.user.id,
      expectedRevision: revision, readStartedAt: started, observed, readFailed: failed })
    return { readiness: "ready", proposalId: id, revision: result.revision, outcome: result.outcome,
      recordedAt: result.recordedAt, executionProven: false, retryAllowed: false }
  } finally { store.close() }
}
