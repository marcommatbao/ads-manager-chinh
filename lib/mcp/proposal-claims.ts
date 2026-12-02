import { DatabaseSync } from "node:sqlite"
import { createHash, randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { assessUndoObservation, type UndoObservationOutcome } from "./undo-reconciliation"
import { getProposalForApply, ProposalError, validateProposal, type Proposal } from "./proposals"

export type ClaimStatus = "submitted" | "verified" | "unknown"
export interface ClaimReceipt { proposalId: string; keyId: string; payloadHash: string; token: string }
export interface ClaimObservation { proposalId: string; keyId: string; payloadHash: string; status: ClaimStatus; submittedAt: number; settledAt: number | null }
export interface ApplyClaimInput {
  /** Snapshot already checked by the handler (including provider fingerprint). */
  proposal: Proposal
  keyId: string
  userId: string
  /** Read CURRENT local gates synchronously inside the SQLite transaction. No network/async work. */
  readGates: () => { allowed: boolean; maxWritesPerDay: number; legacyWritesToday: number }
}
const SCHEMA = `CREATE TABLE proposal_claims (
  proposal_id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL, payload_hash TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL, submitted_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('submitted','verified','unknown')),
  settled_at INTEGER,
  CHECK((status='submitted' AND settled_at IS NULL) OR (status!='submitted' AND settled_at>=submitted_at))
) STRICT`

const OBSERVATIONS_SCHEMA = `CREATE TABLE proposal_claim_observations (
  proposal_id TEXT NOT NULL REFERENCES proposal_claims(proposal_id),
  revision INTEGER NOT NULL CHECK(revision>0),
  key_id TEXT NOT NULL, payload_hash TEXT NOT NULL, actor_id TEXT NOT NULL,
  read_started_at INTEGER NOT NULL, recorded_at INTEGER NOT NULL CHECK(recorded_at>=read_started_at),
  outcome TEXT NOT NULL CHECK(outcome IN ('desired_state_observed','different_state_observed','scope_unverified','read_failed')),
  PRIMARY KEY(proposal_id,revision)
) STRICT`
export interface UndoClaimObservation {
  proposalId: string; revision: number; actorId: string; readStartedAt: number; recordedAt: number
  outcome: UndoObservationOutcome
  executionProven: false; retryAllowed: false
}

function canonical(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value)
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`
  }
  throw new ProposalError("Proposal contains non-JSON data")
}
/** Binds the full immutable proposal, including optional revision metadata, summary and provider fingerprint. */
export function proposalPayloadHash(p: Proposal): string {
  validateProposal(p)
  const immutable = Object.fromEntries(Object.entries(p).filter(([key]) => key !== "usedAt" && key !== "result"))
  return createHash("sha256").update(canonical(immutable)).digest("hex")
}
const clock = (now: number) => {
  if (!Number.isSafeInteger(now) || now < 0 || now > 8_640_000_000_000_000 - 7 * 3600_000) throw new ProposalError("Invalid claim clock")
}

/** Local reservation authority. No expiry/release/delete/retry API. All replicas MUST share this file. */
export class ProposalClaims {
  private db: DatabaseSync
  constructor(file = path.join(process.cwd(), "data", "mcp-proposal-claims.sqlite"), options: { migrateObservations?: boolean } = {}) {
    if (!path.isAbsolute(file)) throw new ProposalError("Claim store path must be absolute")
    let db: DatabaseSync | undefined
    try {
      mkdirSync(path.dirname(file), { recursive: true })
      db = new DatabaseSync(file)
      this.db = db
      db.exec("PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE")
      const tables = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string; sql: string }[]
      const version = db.prepare("PRAGMA user_version").get() as { user_version: number }
      if (!tables.length && version.user_version === 0) { db.exec(SCHEMA); db.exec("PRAGMA user_version=1") }
      else {
        const schemas = version.user_version === 1 ? [SCHEMA] : version.user_version === 2 ? [SCHEMA, OBSERVATIONS_SCHEMA] : []
        if (!schemas.length || tables.length !== schemas.length || schemas.some(sql => !tables.some(t => t.sql === sql))) throw new Error("schema")
      }
      // Explicit operator opt-in only. Never reset claims, IDs, unknown outcomes or quota.
      if (options.migrateObservations && version.user_version !== 2) {
        db.exec(OBSERVATIONS_SCHEMA); db.exec("PRAGMA user_version=2")
      }
      if (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('trigger','view') OR (type='index' AND sql IS NOT NULL)").all().length) throw new Error("schema")
      const check = db.prepare("PRAGMA quick_check").all() as { quick_check: string }[]
      if (check.length !== 1 || check[0].quick_check !== "ok") throw new Error("integrity")
      db.exec("COMMIT")
    } catch {
      try { db?.close() } catch {}
      throw new ProposalError("Proposal claim store unavailable")
    }
  }
  close() { this.db.close() }
  observationReadiness(): "ready" | "migration_required" {
    const row = this.db.prepare("PRAGMA user_version").get() as { user_version: number }
    if (row.user_version === 1) return "migration_required"
    const tables = this.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()
    if (this.db.prepare("SELECT name FROM sqlite_master WHERE type IN ('trigger','view') OR (type='index' AND sql IS NOT NULL)").all().length || row.user_version !== 2 || tables.length !== 2 || !tables.some(t => t.sql === SCHEMA) || !tables.some(t => t.sql === OBSERVATIONS_SCHEMA)) throw new ProposalError("Claim schema changed")
    return "ready"
  }
  undoRevision(proposal: Proposal): number {
    if (this.observationReadiness() !== "ready") throw new ProposalError("Migration required")
    const claim = this.observe(proposal.id, proposal.keyId)
    if (!claim || claim.payloadHash !== proposalPayloadHash(proposal) || !["unknown", "submitted"].includes(claim.status)) throw new ProposalError("Reconciliation claim mismatch")
    return (this.db.prepare("SELECT coalesce(max(revision),0) AS revision FROM proposal_claim_observations WHERE proposal_id=?").get(proposal.id) as { revision: number }).revision
  }
  /** Durable claim immediately before external mutation. No provider calls inside this method. */
  claim(input: ApplyClaimInput, suppliedNow?: number): ClaimReceipt {
    let now = suppliedNow ?? Date.now()
    clock(now)
    const hash = proposalPayloadHash(input.proposal)
    const validateCurrent = () => {
      const current = getProposalForApply(input.proposal.id, input.keyId, now)
      if (current.userId !== input.userId || input.proposal.keyId !== input.keyId || proposalPayloadHash(current) !== hash) {
        throw new ProposalError("Proposal owner, revision or payload changed — propose again")
      }
    }
    let receipt: ClaimReceipt
    this.db.exec("BEGIN IMMEDIATE")
    try {
      now = suppliedNow ?? Date.now() // Recheck time after any SQLite lock wait.
      clock(now)
      validateCurrent()
      const gates = input.readGates()
      if (!gates.allowed || !Number.isSafeInteger(gates.maxWritesPerDay) || gates.maxWritesPerDay < 0 ||
          !Number.isSafeInteger(gates.legacyWritesToday) || gates.legacyWritesToday < 0) throw new ProposalError("Write gates reject claim")
      const day = new Date(now + 7 * 3600_000).toISOString().slice(0, 10)
      if (this.db.prepare("SELECT 1 FROM proposal_claims WHERE proposal_id=?").get(input.proposal.id)) throw new ProposalError("Proposal already claimed; never replay")
      const row = this.db.prepare("SELECT count(*) AS n FROM proposal_claims WHERE key_id=? AND day=?").get(input.keyId, day) as { n: number }
      // Conservative: audit can overlap claims; never subtract unverifiable historic writes.
      if (row.n + gates.legacyWritesToday >= gates.maxWritesPerDay) throw new ProposalError("Daily write limit reached")
      receipt = { proposalId: input.proposal.id, keyId: input.keyId, payloadHash: hash, token: randomUUID() }
      this.db.prepare("INSERT INTO proposal_claims VALUES(?,?,?,?,?,?,'submitted',NULL)").run(receipt.proposalId, receipt.keyId, hash, receipt.token, day, now)
      this.db.exec("COMMIT")
    } catch (error) { try { this.db.exec("ROLLBACK") } catch {} throw error }
    // Narrow, but cannot eliminate, the cross-store race. A failure after COMMIT consumes the claim.
    try { now = suppliedNow ?? Date.now(); validateCurrent() }
    catch (error) { try { this.settle(receipt, "unknown", now) } catch {} throw error }
    return receipt
  }
  /** Only the apply handler may settle. A successful provider return alone is NOT verified evidence. */
  settle(receipt: ClaimReceipt, status: "verified" | "unknown", now = Date.now()): void {
    clock(now)
    if (status !== "verified" && status !== "unknown") throw new ProposalError("Invalid claim outcome")
    const result = this.db.prepare(`UPDATE proposal_claims SET status=?,settled_at=?
      WHERE proposal_id=? AND key_id=? AND payload_hash=? AND token=? AND status='submitted' AND submitted_at<=?`)
      .run(status, now, receipt.proposalId, receipt.keyId, receipt.payloadHash, receipt.token, now)
    if (result.changes !== 1) throw new ProposalError("Claim cannot be settled or replayed")
  }
  /** Scoped audit page; no claim token, raw state or provider error is returned. */
  undoObservations(proposal: Proposal, afterRevision = 0): UndoClaimObservation[] {
    const claim = this.observe(proposal.id, proposal.keyId)
    if (!claim || claim.payloadHash !== proposalPayloadHash(proposal) || !Number.isSafeInteger(afterRevision) || afterRevision < 0) throw new ProposalError("Reconciliation claim mismatch")
    const rows = this.db.prepare(`SELECT proposal_id AS proposalId,revision,actor_id AS actorId,
      read_started_at AS readStartedAt,recorded_at AS recordedAt,outcome
      FROM proposal_claim_observations WHERE proposal_id=? AND key_id=? AND payload_hash=? AND revision>?
      ORDER BY revision LIMIT 100`).all(proposal.id, proposal.keyId, claim.payloadHash, afterRevision)
    return rows.map(row => ({ ...row, executionProven: false, retryAllowed: false })) as UndoClaimObservation[]
  }

  /** Internal seam only; caller MUST authorize current human session/role/company before provider read.
   * No endpoint currently exposes this method. Revision fences competing reads; claims never change.
   */
  recordUndoObservation(input: { proposal: Proposal; actorId: string; expectedRevision: number;
    readStartedAt: number; observed?: unknown; readFailed?: boolean }, now = Date.now()): UndoClaimObservation {
    this.observationReadiness()
    clock(now); clock(input.readStartedAt)
    if (!input.actorId || input.actorId.length > 256 || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.readStartedAt > now) throw new ProposalError("Invalid reconciliation observation")
    const p = input.proposal, hash = proposalPayloadHash(p)
    const outcome = assessUndoObservation(p, input.observed, input.readFailed)
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const claim = this.observe(p.id, p.keyId)
      if (!claim || claim.payloadHash !== hash || !["unknown", "submitted"].includes(claim.status) || input.readStartedAt < claim.submittedAt) throw new ProposalError("Reconciliation claim mismatch")
      const row = this.db.prepare("SELECT coalesce(max(revision),0) AS revision FROM proposal_claim_observations WHERE proposal_id=?").get(p.id) as { revision: number }
      if (row.revision !== input.expectedRevision) throw new ProposalError("Reconciliation revision conflict")
      const revision = row.revision + 1
      this.db.prepare("INSERT INTO proposal_claim_observations VALUES(?,?,?,?,?,?,?,?)").run(p.id, revision, p.keyId, hash, input.actorId, input.readStartedAt, now, outcome)
      this.db.exec("COMMIT")
      return { proposalId: p.id, revision, actorId: input.actorId, readStartedAt: input.readStartedAt, recordedAt: now, outcome, executionProven: false, retryAllowed: false }
    } catch (error) { try { this.db.exec("ROLLBACK") } catch {} throw error }
  }

  /** Read-only reconciliation. Submitted after crash means unresolved, never permission to retry. No token exposed. */
  observe(proposalId: string, keyId: string): ClaimObservation | null {
    const row = this.db.prepare(`SELECT proposal_id AS proposalId,key_id AS keyId,payload_hash AS payloadHash,
      status,submitted_at AS submittedAt,settled_at AS settledAt FROM proposal_claims WHERE proposal_id=? AND key_id=?`).get(proposalId, keyId)
    return row ? row as unknown as ClaimObservation : null
  }
}

/** Handler integration seam: acquire after all preflight reads and immediately before applyProposal. */
export function claimProposalForApply(store: ProposalClaims, input: ApplyClaimInput): ClaimReceipt {
  return store.claim(input)
}
