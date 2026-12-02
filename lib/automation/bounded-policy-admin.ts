import { constants, promises as fs } from "node:fs";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { dirname, parse, resolve } from "node:path";
import type { SessionUser } from "@/lib/auth";
import { canAccessCompany } from "@/lib/permissions";
import { isCompany } from "@/lib/companies/registry";
import type { GoogleCampaignState } from "@/lib/campaigns/mutations";
import { boundedPolicySchema } from "./bounded-policy";
import { createBoundedPolicyDraftRepository, type ShadowObservationInput } from "./bounded-policy-store";

const ref = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]*$/);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const draft = boundedPolicySchema.safeExtend({ mode: z.enum(["off", "shadow"]) });
export const boundedAdminCommand = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("initialize"), confirmation: z.literal("FIRST_USE_PERSISTENT_VOLUME") }),
  z.strictObject({ operation: z.literal("inspect") }),
  z.strictObject({ operation: z.literal("history"), policyId: ref, offset: revision.default(0), limit: z.number().int().min(1).max(50).default(20) }),
  z.strictObject({ operation: z.literal("save"), policyId: ref, expectedRevision: revision, policy: draft }),
  z.strictObject({ operation: z.literal("archive"), policyId: ref, expectedRevision: revision.positive() }),
  z.strictObject({ operation: z.literal("evaluate"), nonce: z.string().uuid(), policyId: ref, expectedRevision: revision.positive(),
    candidate: z.strictObject({ companyId: ref, accountId: z.string().regex(/^\d{1,20}$/), campaignId: z.string().regex(/^\d{1,15}$/), proposedValue: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }) }),
]);
const inFlight = new Map<string, Promise<unknown>>();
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
    verifyDraftCaller: async (context, operation, policyId) => {
      await requireMarker();
      const c = context as { companies: string[]; subject: string };
      const latest = policyId && operation !== "initialize" ? await repository.read(policyId) : null;
      return { subjectRef: (await authorize([...c.companies, ...(latest?.policy.companyIds ?? [])], c.subject)).id };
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
    if (command.operation === "history") {
      if (!prior) throw new AdminError(409, "DRAFT_REVISION_CONFLICT");
      const history = await repository.shadow({ policyId: command.policyId, offset: command.offset, limit: command.limit }, context);
      await authorize([...companies, ...history.records.map(r => r.companyId)], user.id);
      return { ...history, executionAllowed: false };
    }
    if (!prior || prior.revision !== command.expectedRevision) throw new AdminError(409, "DRAFT_REVISION_CONFLICT");
    if (command.operation === "archive") return { record: await repository.archive({ policyId: command.policyId, expectedRevision: command.expectedRevision }, context), executionAllowed: false };
    if (prior.lifecycle !== "draft") throw new AdminError(409, "DRAFT_ARCHIVED");
    const p = prior.policy, c = command.candidate;
    await authorize([c.companyId], user.id);
    if (!p.companyIds.includes(c.companyId) || !p.accountIds.includes(c.accountId) || !p.campaignIds.includes(c.campaignId)) throw new AdminError(403, "SCOPE_MISMATCH");
    const known = await repository.shadow({ policyId: prior.policyId, policyHash: prior.hash, nonce: command.nonce,
      binding: [c.companyId, c.accountId, c.campaignId, c.proposedValue] }, context);
    const response = (observation: Awaited<ReturnType<typeof repository.appendObservation>>, duplicate = false) => ({
      ...observation, status: observation.status === "blocked" ? "BLOCKED" : "read_failed",
      observedAtMs: observation.readCompletedAtMs, difference: observation.currentValue === null ? null : observation.proposedValue - observation.currentValue,
      persisted: true, candidate: false, duplicate,
      source: { adapter: "readGoogleCampaignState", sampleCount: null, dataObservedAtMs: null },
    });
    if (known.duplicate) return response(known.duplicate, true);
    const startedAtMs = Date.now(), monotonicStart = performance.now();
    // One adapter invocation; this existing reader performs two bounded SELECTs.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let state: GoogleCampaignState | undefined;
    let readError: "SOURCE_READ_TIMEOUT" | "SOURCE_READ_FAILED" | undefined;
    try {
      state = await Promise.race([
        deps.readCampaign(c.companyId, c.campaignId),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AdminError(504, "SOURCE_READ_TIMEOUT")), 5000); }),
      ]);
    } catch (e) { readError = e instanceof AdminError && e.status === 504 ? "SOURCE_READ_TIMEOUT" : "SOURCE_READ_FAILED"; }
    finally { if (timer) clearTimeout(timer); }
    if (performance.now() - monotonicStart >= 5000) { state = undefined; readError = "SOURCE_READ_TIMEOUT"; }
    const observedAtMs = Date.now();
    // Late provider completion has no persistence or execution continuation.
    await authorize([...companies, c.companyId], user.id);
    const current = await repository.read(command.policyId);
    if (current?.hash !== prior.hash || current.lifecycle !== "draft") throw new AdminError(409, "DRAFT_REVISION_CONFLICT");
    const base = { policyId: prior.policyId, revision: prior.revision, policyHash: prior.hash, nonce: command.nonce,
      companyId: c.companyId, accountId: c.accountId, campaignId: c.campaignId, proposedValue: c.proposedValue,
      moneyScale: p.moneyScale, policyCurrency: p.currency, sourceAdapter: "readGoogleCampaignState" as const, startedAtMs, readCompletedAtMs: observedAtMs, dataObservedAtMs: null };
    const blockers: ShadowObservationInput["reasons"] = ["AUTHORITY_UNVERIFIED", "RUNTIME_UNVERIFIED", "SOURCE_UNVERIFIED", "QUOTA_UNVERIFIED"];
    if (state && (state.accountId !== c.accountId || String(state.campaignId) !== c.campaignId || state.resourceName !== `customers/${c.accountId}/campaigns/${c.campaignId}`)) {
      return response(await repository.appendObservation({ ...base, status: "read_failed", currentValue: null, currency: null, reasons: [...blockers, "CURRENT_MAPPING_MISMATCH"] }, context));
    }
    const currentValue = state ? state.dailyBudget * p.moneyScale : NaN;
    if (readError || !state || !Number.isSafeInteger(currentValue) || currentValue <= 0) {
      return response(await repository.appendObservation({ ...base, status: "read_failed", currentValue: null, currency: null,
        reasons: [...blockers, readError ?? "CURRENT_VALUE_UNVERIFIED"] }, context));
    }
    const currency = typeof state.currency === "string" && /^[A-Z]{3}$/.test(state.currency) ? state.currency : null;
    const reasons: ShadowObservationInput["reasons"] = [...blockers];
    if (p.mode === "off") reasons.push("MODE_OFF");
    if (observedAtMs < p.validFromMs || observedAtMs >= p.expiresAtMs) reasons.push("OUTSIDE_VALIDITY");
    if (currency !== p.currency) reasons.push("CURRENCY_MISMATCH");
    if (!state.budgetOwnership?.safe) reasons.push("OWNERSHIP_UNVERIFIED");
    const delta = c.proposedValue - currentValue;
    if (!delta) reasons.push("NO_CHANGE");
    if (p.direction === "lower_only" && delta > 0) reasons.push("DIRECTION");
    if (currentValue < p.floor || currentValue > p.ceiling || c.proposedValue < p.floor || c.proposedValue > p.ceiling) reasons.push("BUDGET_BOUNDS");
    if (BigInt(Math.abs(delta)) > BigInt(p.maxAbsoluteChange) || BigInt(Math.abs(delta)) * BigInt(10000) > BigInt(currentValue) * BigInt(p.maxChangeBps)) reasons.push("CHANGE_CAP");
    return response(await repository.appendObservation({ ...base, status: "blocked", currentValue,
      currency, reasons }, context));
  }
  return { async handle(raw: unknown) {
    const command = boundedAdminCommand.parse(raw);
    if (command.operation !== "evaluate") return handle(command);
    const user = await authorize();
    const key = JSON.stringify([resolve(deps.filePath), user.id, command]);
    const existing = inFlight.get(key);
    if (existing) return existing;
    const pending = handle(command);
    inFlight.set(key, pending);
    try { return await pending; } finally { inFlight.delete(key); }
  } };
}
export function boundedAdminFailure(error: unknown) {
  if (error instanceof AdminError) return { status: error.status, error: error.message };
  if (error instanceof z.ZodError || error instanceof SyntaxError) return { status: 400, error: "INVALID_INPUT" };
  const code = error instanceof Error ? error.message : "";
  if (["DRAFT_REVISION_CONFLICT", "DRAFT_ARCHIVED", "DRAFT_POLICY_REVISION_MISMATCH", "SHADOW_NONCE_CONFLICT", "SHADOW_MIGRATION_REQUIRED", "SHADOW_CAPACITY_REACHED"].includes(code)) return { status: 409, error: code };
  if ((error as NodeJS.ErrnoException).code === "EEXIST") return { status: 409, error: "INITIALIZATION_BLOCKED" };
  return { status: 503, error: "DRAFT_STORE_OR_SOURCE_UNAVAILABLE" };
}
