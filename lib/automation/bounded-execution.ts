import { randomUUID } from "node:crypto";
import { ExecutionCoordinator, type CoordinationRequest } from "./execution-coordinator";

if (typeof window !== "undefined") throw new Error("SERVER_ONLY_EXECUTOR");

/** Trusted server collector, never client current-state or a caller's `safe` flag.
 * Establish company/account ownership independently, using fresh provider reads.
 * Google ownership must enumerate references and explicitlyShared, not infer them.
 */
export interface CollectedBudget {
  company: string;
  provider: "google" | "meta";
  accountId: string;
  campaignId: string;
  budgetResource: string | null;
  currency: string;
  moneyScale: number;
  budgetMinor: number;
  explicitlyShared: boolean | null;
  linkedCampaignIds: readonly string[];
}

/** Adapter implementation contract: each invocation performs at most ONE transport
 * attempt, with SDK/proxy/transport retries disabled and independently qualified.
 * This declaration is a dependency obligation, NOT a request authorization flag.
 * This module does not qualify any real SDK. Submit must not write local outcomes.
 * Reads are independent fresh bounded reads, not cached submit responses.
 */
export interface SingleAttemptBudgetAdapter {
  readonly transportContract: "single-attempt-no-retry-v1";
  read(request: Readonly<CoordinationRequest>, signal: AbortSignal): Promise<CollectedBudget>;
  submit(request: Readonly<CoordinationRequest>, signal: AbortSignal): Promise<unknown>;
}

/** Exact positive integer conversion, never floating point rounding. */
export function convertBudgetUnits(value: number, fromScale: number, toScale: number): number {
  const scales = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000, 1000000000];
  if (!Number.isSafeInteger(value) || value <= 0 || !scales.includes(fromScale) || !scales.includes(toScale)) throw new Error("EXECUTOR_MONEY_INVALID");
  const numerator = BigInt(value) * BigInt(toScale);
  if (numerator % BigInt(fromScale)) throw new Error("EXECUTOR_MONEY_INEXACT");
  const result = numerator / BigInt(fromScale);
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("EXECUTOR_MONEY_INVALID");
  return Number(result);
}

function checkBinding(r: CoordinationRequest, s: CollectedBudget): void {
  if (s.company !== r.company || s.provider !== r.provider || s.accountId !== r.accountId ||
      s.campaignId !== r.campaignId || s.budgetResource !== r.budgetResource || s.currency !== r.currency ||
      s.moneyScale !== r.moneyScale || !Number.isSafeInteger(s.budgetMinor) || s.budgetMinor <= 0 ||
      s.explicitlyShared !== false || s.linkedCampaignIds.length !== 1 || s.linkedCampaignIds[0] !== r.campaignId ||
      (r.provider === "google" && (!/^\d+$/.test(r.accountId) || !r.budgetResource?.startsWith(`customers/${r.accountId}/campaignBudgets/`)))) {
    throw new Error("EXECUTOR_BINDING_MISMATCH");
  }
}

class Deadline extends Error {}
async function bounded<T>(ms: number, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { reject(new Deadline()); controller.abort(); }, ms); });
    return await Promise.race([operation(controller.signal), deadline]);
  } finally { clearTimeout(timer); }
}

export interface BoundedExecutionResult {
  status: "already_claimed" | "needs_reconciliation";
  submission?: "returned" | "unknown" | "timeout";
  readback?: "desired" | "different" | "unavailable";
  audit?: "recorded" | "uncertain";
}

/** Internal server composition only. The request MUST already be registered by a
 * trusted authenticated authorization path in this exact coordinator database.
 * No approval ingestion, boolean authorization, provider receipt verification or
 * production entry point exists here. Never retry an uncertain result.
 */
export async function executeBoundedBudget(
  coordinator: ExecutionCoordinator,
  registeredRequest: CoordinationRequest,
  adapter: SingleAttemptBudgetAdapter,
  timeoutMs: number,
  beforeAdmission?: () => void,
): Promise<BoundedExecutionResult> {
  if (adapter.transportContract !== "single-attempt-no-retry-v1" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error("EXECUTOR_CONTRACT_INVALID");
  // Snapshot before awaiting; collaborators cannot mutate the dispatch identity.
  const r = Object.freeze({ ...registeredRequest, limits: Object.freeze({ ...registeredRequest.limits }) });
  const state = await bounded(timeoutMs, signal => adapter.read(r, signal));
  checkBinding(r, state);
  if (state.budgetMinor !== r.beforeBudgetMinor) throw new Error("EXECUTOR_MONEY_FINGERPRINT_CHANGED");
  beforeAdmission?.();
  // Actual coordinator checks identity, authority, policy/source, epoch and money.
  if (coordinator.reserveAndClaim(r).status === "already_claimed") return { status: "already_claimed" };
  // Synchronous local dispatch boundary: no await/callback between admission and
  // invocation. A later revoke cannot cancel admitted/in-flight provider work.
  coordinator.admitSubmission(r,beforeAdmission);
  let submission: "returned" | "unknown" | "timeout";
  try { await bounded(timeoutMs, signal => adapter.submit(r, signal)); submission = "returned"; }
  catch (error) { submission = error instanceof Deadline ? "timeout" : "unknown"; }
  let readback: "desired" | "different" | "unavailable" = "unavailable";
  try {
    const observed = await bounded(timeoutMs, signal => adapter.read(r, signal));
    checkBinding(r, observed);
    readback = observed.budgetMinor === r.proposedBudgetMinor ? "desired" : "different";
  } catch { /* No equality-based attribution; malformed/unavailable readback is unknown. */ }
  try {
    coordinator.recordOutcome({ eventId: randomUUID(), approvalId: r.approvalId, kind: submission === "timeout" ? "timeout" : "unknown" });
    return { status: "needs_reconciliation", submission, readback, audit: "recorded" };
  } catch {
    // Admission and permanent fence remain durable even if outcome append fails.
    return { status: "needs_reconciliation", submission, readback, audit: "uncertain" };
  }
}
