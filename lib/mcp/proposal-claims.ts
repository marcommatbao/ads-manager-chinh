import { DatabaseSync } from "node:sqlite"
import { createHash, randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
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
  constructor(file = path.join(process.cwd(), "data", "mcp-proposal-claims.sqlite")) {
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
      else if (version.user_version !== 1 || tables.length !== 1 || tables[0].sql !== SCHEMA) throw new Error("schema")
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
