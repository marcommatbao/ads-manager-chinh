import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { boundedPolicySchema } from "./bounded-policy";

const ref = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]*$/);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
// Override the evaluator's default: persisted drafts must specify their mode.
const draftSchema = boundedPolicySchema.safeExtend({ mode: z.enum(["off", "shadow"]) });
const actorSchema = z.strictObject({ subjectRef: ref });
const entrySchema = z.strictObject({
  policyId: ref, revision: revision.positive(), lifecycle: z.enum(["draft", "revoked"]),
  operation: z.enum(["create", "update", "archive"]), policy: draftSchema,
  actor: actorSchema, atMs: revision, previousHash: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});
const storeSchema = z.strictObject({ schemaVersion: z.literal(1), audit: z.array(entrySchema) });
export type BoundedDraftRecord = z.infer<typeof entrySchema>;
type Store = z.infer<typeof storeSchema>;
export type DraftOperation = "initialize" | "create" | "update" | "archive";
export interface DraftRepositoryOptions {
  filePath: string;
  /** Trusted server adapter must authenticate and authorize the context independently.
   * This is audit attribution for DRAFT operations only, never approval authority. */
  verifyDraftCaller: (context: unknown, operation: DraftOperation, policyId: string | null) => Promise<{ subjectRef: string }>;
  now?: () => number;
  /** Bounded local-filesystem lock wait; never reclaims an existing lock. */
  lockWaitMs?: number;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
function digest(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex");
}
function validate(value: unknown): Store {
  const store = storeSchema.parse(value);
  const current = new Map<string, BoundedDraftRecord>();
  let previousHash: string | null = null;
  let lastTime = 0;
  for (const entry of store.audit) {
    const { hash, ...body } = entry;
    const prior = current.get(entry.policyId);
    if (hash !== digest(body) || entry.previousHash !== previousHash || entry.atMs < lastTime ||
        entry.revision !== (prior?.revision ?? 0) + 1 || entry.policy.revision !== String(entry.revision) ||
        (prior ? prior.lifecycle !== "draft" || entry.operation === "create" : entry.operation !== "create") ||
        entry.lifecycle !== (entry.operation === "archive" ? "revoked" : "draft") ||
        (entry.operation === "archive" && canonical({ ...entry.policy, revision: prior?.policy.revision }) !== canonical(prior?.policy))) {
      throw new Error("INVALID_DRAFT_JOURNAL");
    }
    current.set(entry.policyId, entry);
    previousHash = hash;
    lastTime = entry.atMs;
  }
  return store;
}

/** Offline draft repository. Cooperative OS-process locking on a local filesystem.
 * Parent directories must already exist and be controlled by the operator. */
export function createBoundedPolicyDraftRepository(options: DraftRepositoryOptions) {
  const filePath = resolve(options.filePath);
  const lockPath = `${filePath}.lock`;
  const now = options.now ?? Date.now;
  const lockWaitMs = z.number().int().min(0).max(30_000).parse(options.lockWaitMs ?? 2000);
  async function safeParents() {
    let path = dirname(filePath);
    while (true) {
      const stat = await fs.lstat(path);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("UNSAFE_DRAFT_PATH");
      if (path === parse(path).root) break;
      path = dirname(path);
    }
  }
  async function safeTarget(path: string, missing = false) {
    try {
      const stat = await fs.lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error("UNSAFE_DRAFT_PATH");
      return stat;
    } catch (error) {
      if (missing && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async function withLock<T>(fn: () => Promise<T>): Promise<T> {
    await safeParents();
    const started = performance.now();
    let handle;
    while (!handle) {
      try { handle = await fs.open(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        await safeTarget(lockPath, true);
        if (performance.now() - started >= lockWaitMs) throw new Error("DRAFT_LOCK_UNAVAILABLE");
        await new Promise(r => setTimeout(r, Math.min(20, lockWaitMs - (performance.now() - started))));
      }
    }
    const owned = await handle.stat();
    try { return await fn(); }
    finally {
      try {
        await safeParents();
        const current = await safeTarget(lockPath, true);
        if (current?.dev !== owned.dev || current.ino !== owned.ino) throw new Error("DRAFT_LOCK_OWNERSHIP_LOST");
        await fs.unlink(lockPath);
      } finally { await handle.close(); }
    }
  }
  async function load(): Promise<Store> {
    await safeParents();
    await safeTarget(filePath);
    const handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1) throw new Error("UNSAFE_DRAFT_PATH");
      return validate(JSON.parse(await fs.readFile(handle, "utf8")));
    } finally { await handle.close(); }
  }
  async function persist(store: Store, recheck: () => Promise<void>, initialize = false): Promise<void> {
    validate(store);
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    const handle = await fs.open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    try {
      await handle.writeFile(JSON.stringify(store), "utf8");
      await handle.sync();
      await recheck(); // Current server authority, after waiting and immediately before publication.
      await safeParents();
      await safeTarget(filePath, initialize);
      if (initialize) await fs.link(temporary, filePath); // Atomic no-clobber publication (EEXIST fails closed).
      else await fs.rename(temporary, filePath);
    } finally {
      await handle.close();
      await fs.unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
  }
  async function actor(context: unknown, operation: DraftOperation, policyId: string | null) {
    return actorSchema.parse(await options.verifyDraftCaller(context, operation, policyId));
  }
  async function recheck(context: unknown, operation: DraftOperation, policyId: string | null, expected: { subjectRef: string }) {
    if ((await actor(context, operation, policyId)).subjectRef !== expected.subjectRef) throw new Error("DRAFT_CALLER_CHANGED");
  }
  return {
    async initialize(context: unknown): Promise<void> {
      await withLock(async () => {
        const verifiedActor = await actor(context, "initialize", null);
        try { await fs.lstat(filePath); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          await persist({ schemaVersion: 1, audit: [] }, () => recheck(context, "initialize", null, verifiedActor), true);
          return;
        }
        await load(); // Existing data is never reset, including malformed files.
      });
    },
    async read(policyId: string): Promise<BoundedDraftRecord | null> {
      ref.parse(policyId);
      return (await load()).audit.findLast(e => e.policyId === policyId) ?? null;
    },
    async list(): Promise<BoundedDraftRecord[]> {
      const store = await load();
      return [...new Map(store.audit.map(e => [e.policyId, e])).values()];
    },
    async audit(): Promise<BoundedDraftRecord[]> { return (await load()).audit; },
    async save(input: { policyId: string; expectedRevision: number; policy: unknown }, context: unknown): Promise<BoundedDraftRecord> {
      const command = z.strictObject({ policyId: ref, expectedRevision: revision, policy: draftSchema }).parse(input);
      return withLock(async () => {
        const store = await load();
        const prior = store.audit.findLast(e => e.policyId === command.policyId);
        if ((prior?.revision ?? 0) !== command.expectedRevision) throw new Error("DRAFT_REVISION_CONFLICT");
        if (prior?.lifecycle === "revoked") throw new Error("DRAFT_ARCHIVED");
        const operation = prior ? "update" : "create";
        const verifiedActor = await actor(context, operation, command.policyId);
        const nextRevision = revision.positive().parse(command.expectedRevision + 1);
        if (command.policy.revision !== String(nextRevision)) throw new Error("DRAFT_POLICY_REVISION_MISMATCH");
        const body = { policyId: command.policyId, revision: nextRevision, lifecycle: "draft" as const,
          operation, policy: command.policy, actor: verifiedActor, atMs: now(), previousHash: store.audit.at(-1)?.hash ?? null };
        const entry = entrySchema.parse({ ...body, hash: digest(body) });
        await persist({ ...store, audit: [...store.audit, entry] }, () => recheck(context, operation, command.policyId, verifiedActor));
        return entry;
      });
    },
    async archive(input: { policyId: string; expectedRevision: number }, context: unknown): Promise<BoundedDraftRecord> {
      const command = z.strictObject({ policyId: ref, expectedRevision: revision.positive() }).parse(input);
      return withLock(async () => {
        const store = await load();
        const prior = store.audit.findLast(e => e.policyId === command.policyId);
        if (!prior || prior.revision !== command.expectedRevision) throw new Error("DRAFT_REVISION_CONFLICT");
        if (prior.lifecycle !== "draft") throw new Error("DRAFT_ARCHIVED");
        const verifiedActor = await actor(context, "archive", command.policyId);
        const nextRevision = revision.positive().parse(prior.revision + 1);
        const body = { policyId: command.policyId, revision: nextRevision, lifecycle: "revoked" as const,
          operation: "archive" as const, policy: { ...prior.policy, revision: String(nextRevision) }, actor: verifiedActor,
          atMs: now(), previousHash: store.audit.at(-1)?.hash ?? null };
        const entry = entrySchema.parse({ ...body, hash: digest(body) });
        await persist({ ...store, audit: [...store.audit, entry] }, () => recheck(context, "archive", command.policyId, verifiedActor));
        return entry;
      });
    },
  };
}
