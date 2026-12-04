import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import type { GoogleCampaignState } from "@/lib/campaigns/mutations";
import { createLockedJournal } from "./locked-journal";
import { createBoundedPolicyDraftRepository } from "./bounded-policy-store";

const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const ref = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]*$/);
export const shadowTargetSchema = z.strictObject({
  policyId: ref, revision: integer.positive(), policyHash: z.string().regex(/^[a-f0-9]{64}$/),
  companyId: ref, accountId: z.string().regex(/^\d{1,20}$/), campaignId: z.string().regex(/^\d{1,15}$/), proposedValue: integer.positive(),
});
export const shadowScheduleSchema = z.strictObject({
  enabled: z.boolean(), killed: z.boolean(), intervalMinutes: integer.min(15).max(1440),
  startsAtMs: integer.refine(n => n % 60000 === 0), endsAtMs: integer.refine(n => n % 60000 === 0),
  // At most three adapter invocations / six bounded SELECTs. Configuration may only tighten.
  maxReadsPerRun: integer.min(2).max(6), targets: z.array(shadowTargetSchema).max(3),
}).superRefine((s, ctx) => {
  if (s.endsAtMs <= s.startsAtMs || s.endsAtMs - s.startsAtMs > 30 * 86400000 || s.targets.length * 2 > s.maxReadsPerRun ||
      (s.enabled && (s.killed || !s.targets.length)) || new Set(s.targets.map(targetId)).size !== s.targets.length)
    ctx.addIssue({ code: "custom", message: "Invalid shadow window, targets or read budget" });
});
export const scheduledShadowCommand = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("initialize"), confirmation: z.literal("FIRST_USE_PERSISTENT_VOLUME") }),
  z.strictObject({ operation: z.literal("inspect"), configRevision: integer.positive().optional(), cursor: z.string().min(1).max(1024).optional(), limit: integer.min(1).max(100).optional(), configBeforeRevision: integer.positive().optional(), configLimit: integer.min(1).max(50).optional() }),
  z.strictObject({ operation: z.literal("configure"), expectedRevision: integer, config: shadowScheduleSchema }),
]);
type Target = z.infer<typeof shadowTargetSchema>;
const configRecord = z.strictObject({ revision: integer.positive(), atMs: integer, actorRef: ref, config: shadowScheduleSchema });
const reasons = z.enum(["AUTHORITY_UNVERIFIED", "RUNTIME_UNVERIFIED", "SOURCE_UNVERIFIED", "QUOTA_UNVERIFIED", "SOURCE_READ_FAILED", "SOURCE_READ_TIMEOUT", "CURRENT_MAPPING_MISMATCH", "CURRENT_VALUE_UNVERIFIED", "CURRENCY_MISMATCH", "OWNERSHIP_UNVERIFIED", "NO_CHANGE", "DIRECTION", "BUDGET_BOUNDS", "CHANGE_CAP"]);
const observation = z.strictObject({
  status: z.enum(["BLOCKED", "read_failed"]), executionAllowed: z.literal(false), candidate: z.literal(false),
  currentValue: integer.positive().nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  sourceAdapter: z.literal("readGoogleCampaignState"), policyCurrency: z.string().regex(/^[A-Z]{3}$/), moneyScale: integer.positive(),
  sampleCount: z.null(), dataObservedAtMs: z.null(), readStartedAtMs: integer, readCompletedAtMs: integer,
  reasons: z.array(reasons).min(4).max(20),
});
const claimSchema = z.strictObject({ key: z.string().regex(/^[a-f0-9]{64}$/), configRevision: integer.positive(), dueAtMs: integer, target: shadowTargetSchema,
  claimedAtMs: integer, observation: observation.nullable() });
const schema = z.strictObject({ schemaVersion: z.literal(1), configs: z.array(configRecord).max(1000), claims: z.array(claimSchema).max(10000), lastTickAtMs: integer.nullable() });
type Ledger = z.infer<typeof schema>;
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
function targetId(t: Target) { return JSON.stringify([t.policyId, t.revision, t.policyHash, t.companyId, t.accountId, t.campaignId]); }
function occurrence(revision: number, due: number, t: Target) { return hash(["scheduled-shadow-v1", revision, due, targetId(t), t.proposedValue]); }
function validate(raw: unknown): Ledger {
  const s = schema.parse(raw);
  if (s.configs.some((c, i) => c.revision !== i + 1 || (i > 0 && c.atMs < s.configs[i - 1].atMs)) || new Set(s.claims.map(c => c.key)).size !== s.claims.length) throw new Error("INVALID_SHADOW_LEDGER");
  for (const c of s.claims) {
    const cfg = s.configs[c.configRevision - 1];
    if (!cfg || !cfg.config.enabled || cfg.config.killed || c.key !== occurrence(c.configRevision, c.dueAtMs, c.target) ||
        !cfg.config.targets.some(t => JSON.stringify(t) === JSON.stringify(c.target)) || c.dueAtMs < Math.max(cfg.atMs, cfg.config.startsAtMs) ||
        c.dueAtMs >= cfg.config.endsAtMs || (c.dueAtMs - cfg.config.startsAtMs) % (cfg.config.intervalMinutes * 60000) !== 0 || c.claimedAtMs < c.dueAtMs ||
        (c.observation && (c.observation.readStartedAtMs < c.claimedAtMs || c.observation.readCompletedAtMs < c.observation.readStartedAtMs ||
          (c.observation.status === "read_failed" ? c.observation.currentValue !== null : c.observation.currentValue === null) ||
          !["AUTHORITY_UNVERIFIED", "RUNTIME_UNVERIFIED", "SOURCE_UNVERIFIED", "QUOTA_UNVERIFIED"].every(r => (c.observation!.reasons as string[]).includes(r))))) throw new Error("INVALID_SHADOW_LEDGER");
  }
  return s;
}

/** Server-only read adapter. No execution, approval, human impersonation or mutation dependency. */
export function createScheduledShadow(deps: {
  filePath: string; draftPath: string; now?: () => number;
  readCampaign: (company: string, campaign: string, expectedAccount: string) => Promise<GoogleCampaignState>;
  jobEnabled: () => boolean;
  authorizeAdmin: (companies: string[], subject?: string) => Promise<string>;
}) {
  const now = deps.now ?? Date.now;
  const journal = createLockedJournal({ filePath: deps.filePath }, validate);
  // This repository is used only through withScheduledPolicy; draft writes are denied.
  const drafts = createBoundedPolicyDraftRepository({ filePath: deps.draftPath, now, verifyDraftCaller: async () => { throw new Error("HUMAN_CONTEXT_REQUIRED"); } });
  async function load() { await journal.safeTarget(`${deps.filePath}.initialized`); return journal.load(); }
  const current = (s: Ledger) => s.configs.at(-1);
  function permitted(s: Ledger, rev: number, t: Target) {
    const c = current(s);
    if (!deps.jobEnabled() || !c || c.revision !== rev || !c.config.enabled || c.config.killed || now() < c.config.startsAtMs || now() >= c.config.endsAtMs ||
        !c.config.targets.some(x => JSON.stringify(x) === JSON.stringify(t))) throw new Error("SHADOW_CONFIG_REVOKED");
  }
  async function admin(raw: unknown) {
    const actor = await deps.authorizeAdmin([]), cmd = scheduledShadowCommand.parse(raw);
    if (cmd.operation === "initialize") return journal.withLock(async () => {
      await deps.authorizeAdmin([], actor);
      await journal.safeTarget(deps.filePath, true).then(s => { if (s) throw new Error("SHADOW_ALREADY_INITIALIZED"); });
      const marker = await fs.open(`${deps.filePath}.initialized`, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
      try { await marker.writeFile("scheduled-shadow-v1\n"); await marker.sync(); } finally { await marker.close(); }
      await journal.persist({ schemaVersion: 1, configs: [], claims: [], lastTickAtMs: null }, async () => { await deps.authorizeAdmin([], actor); }, true);
      return { initialized: true, executionAllowed: false };
    });
    if (cmd.operation === "inspect") {
      // Absence is not corruption. Inspect both paths under the same writer lock;
      // never initialize or recreate storage as part of a read.
      const readiness = await journal.withLock(async () => {
        const file = await journal.safeTarget(deps.filePath, true);
        const marker = await journal.safeTarget(`${deps.filePath}.initialized`, true);
        await deps.authorizeAdmin([], actor);
        return !file && !marker ? "not_provisioned" : !file ? "ledger_missing" : !marker ? "marker_missing" : "present";
      });
      if (readiness !== "present") return { readiness, executionAllowed: false };
    }
    if (cmd.operation === "configure" && cmd.config.enabled) {
      // No automatic enrollment: every explicit target must bind an active exact shadow draft.
      for (const t of cmd.config.targets) await drafts.withScheduledPolicy(t, async () => { await deps.authorizeAdmin([t.companyId], actor); });
    }
    return journal.withLock(async () => {
      const s = await load();
      const companies = [...new Set([...s.configs.flatMap(c => c.config.targets.map(t => t.companyId)), ...(cmd.operation === "configure" ? cmd.config.targets.map(t => t.companyId) : [])])];
      await deps.authorizeAdmin(companies, actor);
      if (cmd.operation === "inspect") {
        const c = current(s), limit = cmd.limit ?? 100;
        const selected = cmd.configRevision === undefined ? c : s.configs.find(x => x.revision === cmd.configRevision);
        if (cmd.configRevision !== undefined && !selected) throw new z.ZodError([{ code: "custom", path: [], message: "Unknown config revision" }]);
        const invalidCursor = () => { throw new z.ZodError([{ code: "custom", path: ["cursor"], message: "Invalid inspection cursor" }]); };
        let snapshotSize = s.claims.length, offset = 0;
        if (cmd.cursor) {
          try {
            const token = z.strictObject({ v: z.literal(1), revision: integer.nullable(), limit: integer.min(1).max(100), size: integer.max(10000), offset: integer.max(10000), anchor: z.string(), digest: z.string() }).parse(JSON.parse(Buffer.from(cmd.cursor, "base64url").toString("utf8")));
            const { digest, ...binding } = token;
            if (Buffer.from(JSON.stringify(token)).toString("base64url") !== cmd.cursor || digest !== hash(binding) || token.revision !== (cmd.configRevision ?? null) || token.limit !== limit || token.size > s.claims.length || token.anchor !== (s.claims[token.size - 1]?.key ?? "empty")) invalidCursor();
            snapshotSize = token.size; offset = token.offset;
          } catch { invalidCursor(); }
        }
        const filtered = s.claims.slice(0, snapshotSize).filter(x => cmd.configRevision === undefined || x.configRevision === cmd.configRevision).reverse();
        if (offset > filtered.length) invalidCursor();
        const history = filtered.slice(offset, offset + limit);
        const nextOffset = offset + history.length;
        const binding = { v: 1, revision: cmd.configRevision ?? null, limit, size: snapshotSize, offset: nextOffset, anchor: s.claims[snapshotSize - 1]?.key ?? "empty" };
        const nextCursor = nextOffset < filtered.length ? Buffer.from(JSON.stringify({ ...binding, digest: hash(binding) })).toString("base64url") : null;
        const inspectedAtMs = now(), completedBeforeMs = Math.floor(inspectedAtMs / 60000) * 60000;
        const evidence = selected ? (() => {
          const cfg = selected.config, supersededAtMs = s.configs[selected.revision]?.atMs ?? null;
          const step = cfg.intervalMinutes * 60000;
          const firstDueAtMs = cfg.startsAtMs + Math.max(0, Math.ceil((selected.atMs - cfg.startsAtMs) / step)) * step;
          const endExclusiveMs = Math.min(cfg.endsAtMs, supersededAtMs ?? cfg.endsAtMs, completedBeforeMs);
          const expectedKeys = new Set<string>();
          if (cfg.enabled && !cfg.killed) for (let due = firstDueAtMs; due < endExclusiveMs; due += step)
            for (const target of cfg.targets) expectedKeys.add(occurrence(selected.revision, due, target));
          const claims = s.claims.filter(x => x.configRevision === selected.revision && expectedKeys.has(x.key));
          const successfulReadObservations = claims.filter(x => x.observation?.status === "BLOCKED").length;
          const readFailed = claims.filter(x => x.observation?.status === "read_failed").length;
          const unresolvedClaims = claims.filter(x => !x.observation).length;
          return { configRevision: selected.revision, inspectedAtMs, firstDueAtMs, endExclusiveMs, completedBeforeMs, supersededAtMs,
            state: supersededAtMs !== null ? "superseded" : cfg.killed ? "killed" : !cfg.enabled ? "disabled" : inspectedAtMs >= cfg.endsAtMs ? "expired" : inspectedAtMs < cfg.startsAtMs ? "scheduled" : "active",
            expectedOccurrences: expectedKeys.size, claimedOccurrences: claims.length, successfulReadObservations, readFailed, unresolvedClaims,
            missedOccurrences: expectedKeys.size - claims.length, hasReadEvidence: successfulReadObservations + readFailed > 0,
            sampleCount: null, dataObservedAtMs: null, runtimeVerified: false, providerQualityVerified: false, coverageAccepted: false,
            scope: "selected_config_completed_due_occurrences" };
        })() : null;
        const configLimit = cmd.configLimit ?? 50;
        const configs = s.configs.filter(x => cmd.configBeforeRevision === undefined || x.revision < cmd.configBeforeRevision).slice(-configLimit).reverse();
        const nextConfigBeforeRevision = configs.length && configs.at(-1)!.revision > 1 ? configs.at(-1)!.revision : null;
        // Re-resolve identity and all historical company permissions after reading/calculating.
        await deps.authorizeAdmin(companies, actor);
        return { config: c ?? null, selectedConfig: selected ?? null, configs, totalConfigs: s.configs.length, configLimit, nextConfigBeforeRevision,
          history, totalClaims: filtered.length, historyLimit: limit, historyTruncated: nextCursor !== null, nextCursor,
          historyScope: cmd.configRevision === undefined ? "all_config_revisions" : "selected_config_revision", snapshotClaims: snapshotSize,
          evidence, missedScope: cmd.configRevision === undefined ? "current_config_revision_only" : "selected_config_revision_only",
          heartbeatAtMs: s.lastTickAtMs, missedOccurrences: evidence?.missedOccurrences ?? 0,
          uncertainOrInFlight: s.claims.filter(x => !x.observation).length, executionAllowed: false, coverageAccepted: false };
      }
      if ((current(s)?.revision ?? 0) !== cmd.expectedRevision) throw new Error("SHADOW_CONFIG_CONFLICT");
      if (s.configs.length >= 1000) throw new Error("SHADOW_CAPACITY_REACHED");
      const record = { revision: cmd.expectedRevision + 1, atMs: now(), actorRef: actor, config: cmd.config };
      await journal.persist({ ...s, configs: [...s.configs, record] }, async () => { await deps.authorizeAdmin(companies, actor); });
      return { config: record, executionAllowed: false };
    });
  }
  async function run() {
    // Job wrapper checks controls as well; recheck here and inside persistence for mid-read kills.
    if (!deps.jobEnabled()) return { summary: "Scheduled shadow job disabled", executionAllowed: false };
    const cfg = await journal.withLock(async () => {
      const s = await load();
      await journal.persist({ ...s, lastTickAtMs: now() }, async () => { if (!deps.jobEnabled()) throw new Error("SHADOW_JOB_DISABLED"); });
      return current(s);
    });
    if (!cfg || !cfg.config.enabled || cfg.config.killed) return { summary: "Scheduled shadow configuration disabled", executionAllowed: false };
    const due = Math.floor(now() / 60000) * 60000, c = cfg.config;
    if (due < Math.max(c.startsAtMs, cfg.atMs) || due >= c.endsAtMs || (due - c.startsAtMs) % (c.intervalMinutes * 60000)) return { summary: "No due occurrence; no catch-up", executionAllowed: false };
    let reads = 0, duplicates = 0, denied = 0;
    for (const t of c.targets) {
      const key = occurrence(cfg.revision, due, t);
      try {
        const claimed = await drafts.withScheduledPolicy(t, async () => journal.withLock(async () => {
          const s = await load(); permitted(s, cfg.revision, t);
          if (s.claims.some(x => x.key === key)) return false;
          if (s.claims.length >= 10000) throw new Error("SHADOW_CAPACITY_REACHED");
          // Durable pre-read claim. It is never released, retried, reclaimed or reset.
          await journal.persist({ ...s, claims: [...s.claims, { key, configRevision: cfg.revision, dueAtMs: due, target: t, claimedAtMs: now(), observation: null }] }, async () => { permitted(s, cfg.revision, t); });
          return true;
        }));
        if (!claimed) { duplicates++; continue; }
        // Check both authorities again immediately before read; claim remains consumed on failure.
        await drafts.withScheduledPolicy(t, async () => { const s = await load(); permitted(s, cfg.revision, t); });
        if ((reads + 1) * 2 > c.maxReadsPerRun) throw new Error("SHADOW_READ_CAP");
        reads++;
        const readStartedAtMs = now(), start = performance.now();
        let timer: ReturnType<typeof setTimeout> | undefined, state: GoogleCampaignState | undefined;
        let failure: z.infer<typeof reasons> | undefined, timedOut = false;
        try {
          state = await Promise.race([deps.readCampaign(t.companyId, t.campaignId, t.accountId), new Promise<never>((_, reject) => { timer = setTimeout(() => { timedOut = true; reject(new Error("timeout")); }, 5000); })]);
        } catch { failure = timedOut ? "SOURCE_READ_TIMEOUT" : "SOURCE_READ_FAILED"; }
        finally { if (timer) clearTimeout(timer); }
        if (performance.now() - start >= 5000) { failure = "SOURCE_READ_TIMEOUT"; state = undefined; }
        const readCompletedAtMs = now();
        await drafts.withScheduledPolicy(t, async policy => journal.withLock(async () => {
          const s = await load(); permitted(s, cfg.revision, t);
          const p = policy.policy;
          const blockers: z.infer<typeof reasons>[] = ["AUTHORITY_UNVERIFIED", "RUNTIME_UNVERIFIED", "SOURCE_UNVERIFIED", "QUOTA_UNVERIFIED"];
          if (state && (state.accountId !== t.accountId || String(state.campaignId) !== t.campaignId || state.resourceName !== `customers/${t.accountId}/campaigns/${t.campaignId}`)) failure = "CURRENT_MAPPING_MISMATCH";
          const value = state ? state.dailyBudget * p.moneyScale : NaN;
          if (!failure && (!Number.isSafeInteger(value) || value <= 0)) failure = "CURRENT_VALUE_UNVERIFIED";
          const currency = state && /^[A-Z]{3}$/.test(state.currency ?? "") ? state.currency! : null;
          if (failure) blockers.push(failure);
          else {
            if (currency !== p.currency) blockers.push("CURRENCY_MISMATCH");
            if (!state?.budgetOwnership?.safe) blockers.push("OWNERSHIP_UNVERIFIED");
            const delta = t.proposedValue - value;
            if (!delta) blockers.push("NO_CHANGE");
            if (delta > 0 && p.direction === "lower_only") blockers.push("DIRECTION");
            if (value < p.floor || value > p.ceiling || t.proposedValue < p.floor || t.proposedValue > p.ceiling) blockers.push("BUDGET_BOUNDS");
            if (BigInt(Math.abs(delta)) > BigInt(p.maxAbsoluteChange) || BigInt(Math.abs(delta)) * BigInt(10000) > BigInt(value) * BigInt(p.maxChangeBps)) blockers.push("CHANGE_CAP");
          }
          const result = observation.parse({ status: failure ? "read_failed" : "BLOCKED", executionAllowed: false, candidate: false,
            currentValue: failure ? null : value, currency: failure ? null : currency, sourceAdapter: "readGoogleCampaignState", policyCurrency: p.currency, moneyScale: p.moneyScale, sampleCount: null, dataObservedAtMs: null, readStartedAtMs, readCompletedAtMs, reasons: blockers });
          const claim = s.claims.find(x => x.key === key);
          if (!claim || claim.observation) throw new Error("SHADOW_CLAIM_CONFLICT");
          claim.observation = result;
          await journal.persist(s, async () => {
            permitted(s, cfg.revision, t);
            if (now() < p.validFromMs || now() >= p.expiresAtMs) throw new Error("SHADOW_POLICY_DENIED");
          });
        }));
      } catch { denied++; } // No raw provider/config errors, replay, notifications or other jobs affected.
    }
    return { summary: `Scheduled shadow: ${reads} reads, ${duplicates} duplicate claims, ${denied} denied/uncertain`, reads, duplicates, denied, executionAllowed: false };
  }
  return { admin, run };
}
