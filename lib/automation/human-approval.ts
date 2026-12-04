import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { performance } from "node:perf_hooks";
import { collectHumanBudget, type BudgetEvidence } from "./google-budget-evidence";
export { collectHumanBudget } from "./google-budget-evidence";
export type { BudgetEvidence } from "./google-budget-evidence";
import type { SessionUser } from "../auth";
import { canAccessCompany } from "../permissions";
import { readAutomationPolicy } from "./policy";
import { isCompany } from "../companies/registry";
import { ExecutionCoordinator, type CoordinationRequest } from "./execution-coordinator";
import { executeBoundedBudget, type SingleAttemptBudgetAdapter } from "./bounded-execution";

// Admin contract: prepare explicit narrow budget intent -> display ENTIRE returned
// immutable request -> approve {id,expectedHash}. This grants no analytics consent.
// Never display execution enabled: common writer coverage, shared runtime ledger,
// and real single-attempt transport remain unqualified. Exact-money reads grant
// no analytical quality or execution qualification.
const ref = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const integer = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const limits = z.strictObject({ maxMutationsPerDay: integer.max(10000), maxMutationsPerRun: integer.max(1000), cooldownHours: z.number().min(0).max(8760), maxAbsoluteBudgetDeltaPerDayMinor: integer, maxAbsoluteBudgetDeltaPerRunMinor: integer });
const command = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("prepare"), company: ref, accountId: z.string().regex(/^\d{1,20}$/), campaignId: z.string().regex(/^\d{1,20}$/), proposedBudgetMinor: integer, currency: z.string().regex(/^[A-Z]{3}$/), moneyScale: z.literal(1000000), expiresAt: z.iso.datetime(), limits }),
  ...(["approve", "revoke", "readiness"] as const).map(operation => z.strictObject({ operation: z.literal(operation), company: ref, id: z.string().uuid(), expectedHash: z.string().regex(/^[a-f0-9]{64}$/) })),
  z.strictObject({ operation: z.literal("kill"), company: ref, expectedEpoch: z.number().int().nonnegative().nullable() }),
]);
export class HumanApprovalError extends Error { constructor(public status: number, message: string) { super(message); } }
const deny = (code: string, status = 409): never => { throw new HumanApprovalError(status, code); };
export function authorizeHuman(user: SessionUser | null, company?: string, subject?: string): SessionUser {
  if (!user) return deny("UNAUTHORIZED",401);
  if (user.role !== "super_admin" || user.mustChangePassword || user.id.startsWith("seo_") || (subject && subject !== user.id)) return deny("FORBIDDEN",403);
  if (company && (!isCompany(company) || !canAccessCompany(user,company) || !(user.companies.includes("ALL") || user.companies.includes(company)))) return deny("COMPANY_SCOPE_DENIED",403);
  return user;
}
export function openHumanCoordinator() { return new ExecutionCoordinator(); }
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function createHumanApprovalService(deps: {
  coordinator: ExecutionCoordinator; currentUser: () => Promise<SessionUser | null>;
  // MUST synchronously re-resolve the authenticated cookie against fresh member
  // storage inside BEGIN IMMEDIATE, including session version. Never cached role.
  lockedUser: () => SessionUser | null;
  /** Server hash of signed cookie; never persist bearer/session material. */
  sessionProofHash: string;
  collect: typeof collectHumanBudget;
}) {
  const c = deps.coordinator;
  async function collect(target: {company:string;accountId:string;campaignId:string}) {
    const deadline = performance.now()+5000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let s: BudgetEvidence;
    try {
      s = await Promise.race([deps.collect(target), new Promise<never>((_resolve,reject) => { timer=setTimeout(() => reject(new HumanApprovalError(504,"SOURCE_READ_TIMEOUT")),5000); })]);
    } catch (error) {
      if (error instanceof Error && error.message === "SOURCE_READ_TIMEOUT") return deny("SOURCE_READ_TIMEOUT",504);
      throw error;
    } finally { clearTimeout(timer); }
    if (performance.now() >= deadline) return deny("SOURCE_READ_TIMEOUT",504);
    const b = s.budget, now = Date.now();
    if (b.company !== target.company || b.accountId !== target.accountId || b.campaignId !== target.campaignId || b.provider !== "google" || !b.budgetResource || !new RegExp(`^customers/${target.accountId}/campaignBudgets/[0-9]+$`).test(b.budgetResource) || b.explicitlyShared !== false || b.linkedCampaignIds.length !== 1 || b.linkedCampaignIds[0] !== target.campaignId || !Number.isSafeInteger(b.budgetMinor) || b.budgetMinor <= 0 || b.moneyScale !== 1000000 || !Intl.supportedValuesOf("currency").includes(b.currency) || !s.provenance || s.provenance.length > 200 || !Number.isFinite(Date.parse(s.observedAt)) || Date.parse(s.observedAt) > now || now-Date.parse(s.observedAt)>30000 || !Number.isFinite(Date.parse(s.expiresAt)) || Date.parse(s.expiresAt)<=now || Date.parse(s.expiresAt)>Date.parse(s.observedAt)+30000) return deny("SOURCE_UNVERIFIED");
    return { ...s, fingerprint: digest([b.company,b.provider,b.accountId,b.campaignId,b.budgetResource,b.currency,b.moneyScale,b.budgetMinor,b.explicitlyShared,b.linkedCampaignIds,s.provenance]) };
  }
  return { async handle(raw: unknown) {
    const deadline = performance.now()+5000;
    const x = command.parse(raw), user = authorizeHuman(await deps.currentUser(),x.company);
    const locked = () => {
      if (performance.now() >= deadline) return deny("SOURCE_READ_TIMEOUT",504);
      const actor = authorizeHuman(deps.lockedUser(),x.company,user.id).id;
      if (performance.now() >= deadline) return deny("SOURCE_READ_TIMEOUT",504);
      return actor;
    };
    if (x.operation === "kill") return c.humanTransaction(locked,actor => {
      const epoch = c.setExecutionControl(x.company,x.expectedEpoch,false); c.humanEvent(x.company,actor,"kill",null,deps.sessionProofHash);
      return {epoch,executionAllowed:false};
    });
    if (x.operation === "prepare") {
      const expiry = Date.parse(x.expiresAt), now = Date.now();
      if (expiry<=now || expiry>now+3600000 || x.limits.maxMutationsPerRun>x.limits.maxMutationsPerDay || x.limits.maxAbsoluteBudgetDeltaPerRunMinor>x.limits.maxAbsoluteBudgetDeltaPerDayMinor) return deny("INVALID_INTENT",400);
      const source = await collect(x);
      if (x.currency !== source.budget.currency || x.moneyScale !== source.budget.moneyScale) return deny("MONEY_UNIT_MISMATCH",400);
      authorizeHuman(await deps.currentUser(),x.company,user.id);
      return c.humanTransaction(locked,actor => {
        if (Date.parse(source.expiresAt)<=Date.now()) return deny("SOURCE_NOT_CURRENT");
        const control = c.control(x.company);
        if (!control || !control.enabled) return deny("EXECUTION_DISABLED");
        const delta = Math.abs(x.proposedBudgetMinor-source.budget.budgetMinor);
        if (!delta || delta>x.limits.maxAbsoluteBudgetDeltaPerRunMinor) return deny("INVALID_INTENT",400);
        // Company policy comes from trusted server storage, never from an intent.
        const revision = readAutomationPolicy().version;
        c.registerCurrentPolicy(x.company,revision);
        const id = randomUUID();
        const r: CoordinationRequest = { approvalId:id,decisionId:randomUUID(),approvalSnapshotHash:"pending",company:x.company,provider:"google",accountId:x.accountId,campaignId:x.campaignId,runId:randomUUID(),budgetResource:source.budget.budgetResource,budgetKind:"campaign_daily_budget",currency:source.budget.currency,moneyScale:source.budget.moneyScale,beforeBudgetMinor:source.budget.budgetMinor,proposedBudgetMinor:x.proposedBudgetMinor,authorityEpoch:control.epoch,sourceScope:`${source.provenance}:${randomUUID()}`,sourceHash:source.fingerprint,sourceReadAt:source.observedAt,expiresAt:x.expiresAt,policyIdentity:revision,limits:x.limits };
        r.approvalSnapshotHash=digest(r);
        c.storeHumanIntent(r,r.approvalSnapshotHash,actor,source.expiresAt,deps.sessionProofHash);
        return {id,hash:r.approvalSnapshotHash,request:r,executionAllowed:false};
      });
    }
    const stored = c.humanIntent(x.id), r = stored.request;
    if (r.company!==x.company) return deny("COMPANY_SCOPE_DENIED",403);
    if (stored.hash!==x.expectedHash) return deny("INTENT_HASH_CONFLICT");
    if (x.operation === "approve") {
      const source = await collect(r);
      authorizeHuman(await deps.currentUser(),x.company,user.id);
      if (source.fingerprint!==r.sourceHash) return deny("SOURCE_CHANGED");
      return c.humanTransaction(locked,actor => {
        if (Date.parse(source.expiresAt)<=Date.now() || Date.parse(stored.sourceExpiry)<=Date.now()) return deny("SOURCE_NOT_CURRENT");
        // Synchronize current server policy, not the stored approval revision.
        // The coordinator rejects stale bindings and never reactivates history.
        c.registerCurrentPolicy(r.company,readAutomationPolicy().version);
        c.registerSource(r,stored.sourceExpiry);
        const status=c.registerAuthorization(r,actor);
        c.humanEvent(r.company,actor,"approve",x.id,deps.sessionProofHash);
        return {id:x.id,hash:stored.hash,status,executionAllowed:false,integrationStatus:"integration_blocked"};
      });
    }
    return c.humanTransaction(locked,actor => {
      if (x.operation === "revoke") { c.revokeExecution(x.id); c.humanEvent(r.company,actor,"revoke",x.id,deps.sessionProofHash); return {id:x.id,status:"revoked",executionAllowed:false}; }
      c.registeredHumanRequest(x.id);
      return {id:x.id,hash:stored.hash,status:"integration_blocked",executionAllowed:false,blockers:["common_writer_scope_unqualified","shared_runtime_unqualified","single_attempt_sdk_unqualified"]};
    });
  } };
}
/** INTERNAL TEST/qualified server composition only. No route invokes submit.
 * Resolve request exclusively from immutable registered coordinator identity. */
export async function executeRegisteredHumanBudget(c: ExecutionCoordinator, id: string, adapter: SingleAttemptBudgetAdapter, timeoutMs: number) {
  return executeBoundedBudget(c,c.registeredHumanRequest(id),adapter,timeoutMs);
}
