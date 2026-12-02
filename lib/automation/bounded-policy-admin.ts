import { constants, promises as fs } from "node:fs";
import { z } from "zod";
import { dirname, parse, resolve } from "node:path";
import type { SessionUser } from "@/lib/auth";
import { canAccessCompany } from "@/lib/permissions";
import { isCompany } from "@/lib/companies/registry";
import type { GoogleCampaignState } from "@/lib/campaigns/mutations";
import { boundedPolicySchema } from "./bounded-policy";
import { createBoundedPolicyDraftRepository } from "./bounded-policy-store";

const ref = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]*$/);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const draft = boundedPolicySchema.safeExtend({ mode: z.enum(["off", "shadow"]) });
export const boundedAdminCommand = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("initialize"), confirmation: z.literal("FIRST_USE_PERSISTENT_VOLUME") }),
  z.strictObject({ operation: z.literal("inspect") }),
  z.strictObject({ operation: z.literal("save"), policyId: ref, expectedRevision: revision, policy: draft }),
  z.strictObject({ operation: z.literal("archive"), policyId: ref, expectedRevision: revision.positive() }),
  z.strictObject({ operation: z.literal("evaluate"), policyId: ref, expectedRevision: revision.positive(),
    candidate: z.strictObject({ companyId: ref, accountId: z.string().regex(/^\d{1,20}$/), campaignId: z.string().regex(/^\d{1,15}$/), proposedValue: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }) }),
]);
class AdminError extends Error { constructor(public status: number, message: string) { super(message); } }
export function createBoundedPolicyAdmin(deps: {
  filePath: string; currentUser: () => Promise<SessionUser | null>;
  readCampaign: (company: string, campaign: string) => Promise<GoogleCampaignState>;
}) {
  async function authorize(companies: string[] = [], subject?: string) {
    const user = await deps.currentUser();
    if (!user) throw new AdminError(401, "UNAUTHORIZED");
    if (user.role !== "super_admin" || user.id.startsWith("seo_") || user.mustChangePassword || (subject && subject !== user.id)) throw new AdminError(403, "FORBIDDEN");
    if (!companies.every(c => isCompany(c) && canAccessCompany(user, c))) throw new AdminError(403, "COMPANY_SCOPE_DENIED");
    return user;
  }
  const repository = createBoundedPolicyDraftRepository({ filePath: deps.filePath,
    verifyDraftCaller: async context => {
      const c = context as { companies: string[]; subject: string };
      return { subjectRef: (await authorize(c.companies, c.subject)).id };
    } });
  const marker = `${deps.filePath}.initialized`;
  async function requireMarker() {
    const s = await fs.lstat(marker);
    if (!s.isFile() || s.isSymbolicLink() || s.nlink !== 1) throw new Error("INITIALIZATION_UNVERIFIED");
  }
  async function handle(raw: unknown) {
    const user = await authorize();
    const command = boundedAdminCommand.parse(raw);
    if (command.operation === "initialize") {
      // Marker is published BEFORE initialization. A failed/crashed first use requires
      // operator recovery; a lost journal can never be silently recreated by this API.
      try { await fs.lstat(deps.filePath); throw new AdminError(409, "INITIALIZATION_BLOCKED"); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
      await authorize([], user.id);
      let parent = dirname(resolve(deps.filePath));
      while (true) {
        const stat = await fs.lstat(parent);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("UNSAFE_DRAFT_PATH");
        if (parent === parse(parent).root) break;
        parent = dirname(parent);
      }
      const handle = await fs.open(marker, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
      try { await handle.writeFile("bounded-draft-first-use-v1\n"); await handle.sync(); } finally { await handle.close(); }
      await repository.initialize({ companies: [], subject: user.id });
      return { initialized: true, executionAllowed: false };
    }
    await requireMarker();
    if (command.operation === "inspect") {
      const records = await repository.list();
      await authorize(records.flatMap(r => r.policy.companyIds), user.id);
      return { records, executionAllowed: false };
    }
    const prior = await repository.read(command.policyId);
    const companies = [...(prior?.policy.companyIds ?? []), ...(command.operation === "save" ? command.policy.companyIds : [])];
    await authorize(companies, user.id);
    const context = { companies, subject: user.id };
    if (command.operation === "save") return { record: await repository.save({ policyId: command.policyId, expectedRevision: command.expectedRevision, policy: command.policy }, context), executionAllowed: false };
    if (!prior || prior.revision !== command.expectedRevision) throw new AdminError(409, "DRAFT_REVISION_CONFLICT");
    if (command.operation === "archive") return { record: await repository.archive({ policyId: command.policyId, expectedRevision: command.expectedRevision }, context), executionAllowed: false };
    if (prior.lifecycle !== "draft") throw new AdminError(409, "DRAFT_ARCHIVED");
    const p = prior.policy, c = command.candidate;
    await authorize([c.companyId], user.id);
    if (!p.companyIds.includes(c.companyId) || !p.accountIds.includes(c.accountId) || !p.campaignIds.includes(c.campaignId)) throw new AdminError(403, "SCOPE_MISMATCH");
    const startedAtMs = Date.now();
    // One adapter invocation; this existing reader performs two bounded SELECTs.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let state: GoogleCampaignState;
    try {
      state = await Promise.race([
        deps.readCampaign(c.companyId, c.campaignId),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AdminError(504, "SOURCE_READ_TIMEOUT")), 5000); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
    // Late provider completion has no persistence or execution continuation.
    await authorize([...companies, c.companyId], user.id);
    const current = await repository.read(command.policyId);
    if (current?.hash !== prior.hash || current.lifecycle !== "draft") throw new AdminError(409, "DRAFT_REVISION_CONFLICT");
    if (state.accountId !== c.accountId || String(state.campaignId) !== c.campaignId || state.resourceName !== `customers/${c.accountId}/campaigns/${c.campaignId}`) throw new AdminError(409, "CURRENT_MAPPING_MISMATCH");
    const currentValue = state.dailyBudget * p.moneyScale;
    if (!Number.isSafeInteger(currentValue) || currentValue <= 0) throw new AdminError(409, "CURRENT_VALUE_UNVERIFIED");
    const reasons = ["AUTHORITY_UNVERIFIED", "RUNTIME_UNVERIFIED", "SOURCE_UNVERIFIED", "QUOTA_UNVERIFIED"];
    if (p.mode === "off") reasons.push("MODE_OFF");
    const observedAtMs = Date.now();
    if (observedAtMs < p.validFromMs || observedAtMs >= p.expiresAtMs) reasons.push("OUTSIDE_VALIDITY");
    if (state.currency !== p.currency) reasons.push("CURRENCY_MISMATCH");
    if (!state.budgetOwnership?.safe) reasons.push("OWNERSHIP_UNVERIFIED");
    const delta = c.proposedValue - currentValue;
    if (!delta) reasons.push("NO_CHANGE");
    if (p.direction === "lower_only" && delta > 0) reasons.push("DIRECTION");
    if (currentValue < p.floor || currentValue > p.ceiling || c.proposedValue < p.floor || c.proposedValue > p.ceiling) reasons.push("BUDGET_BOUNDS");
    if (BigInt(Math.abs(delta)) > BigInt(p.maxAbsoluteChange) || BigInt(Math.abs(delta)) * BigInt(10000) > BigInt(currentValue) * BigInt(p.maxChangeBps)) reasons.push("CHANGE_CAP");
    return { status: "BLOCKED", executionAllowed: false, candidate: false, policyId: prior.policyId,
      revision: prior.revision, policyHash: prior.hash, startedAtMs, observedAtMs,
      currentValue, proposedValue: c.proposedValue, difference: delta, currency: state.currency ?? null,
      moneyScale: p.moneyScale, reasons, persisted: false,
      source: { adapter: "readGoogleCampaignState", sampleCount: null, dataObservedAtMs: null,
        note: "Current budget read only; sample size and analytical freshness are not independently verified. Observation is not persisted." } };
  }
  return { handle };
}
export function boundedAdminFailure(error: unknown) {
  if (error instanceof AdminError) return { status: error.status, error: error.message };
  if (error instanceof z.ZodError || error instanceof SyntaxError) return { status: 400, error: "INVALID_INPUT" };
  const code = error instanceof Error ? error.message : "";
  if (["DRAFT_REVISION_CONFLICT", "DRAFT_ARCHIVED", "DRAFT_POLICY_REVISION_MISMATCH"].includes(code)) return { status: 409, error: code };
  if ((error as NodeJS.ErrnoException).code === "EEXIST") return { status: 409, error: "INITIALIZATION_BLOCKED" };
  return { status: 503, error: "DRAFT_STORE_OR_SOURCE_UNAVAILABLE" };
}
