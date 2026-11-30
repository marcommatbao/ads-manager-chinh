import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"

export type DeliveryStatus = "pending" | "sending" | "retry" | "delivered" | "uncertain" | "failed"
export interface DeliveryRecord {
  id: string; scope: string; destination: string; scheduledAt: number; startedAt: number | null
  finishedAt: number | null; deliveredAt: number | null; leaseUntil: number | null
  attempts: number; status: DeliveryStatus; nextAttemptAt: number | null; evidence: string | null
}
export const deliveryHash = (value: string) => createHash("sha256").update(value).digest("hex")
const hash = (v: string) => /^[a-f0-9]{64}$/.test(v)
export type SendOutcome = "delivered" | "rejected_retryable" | "rejected_permanent" | "uncertain"

/** Same durable SQLite mechanism as execution-coordinator. Shared local mounted disk required.
 * No message bodies, URLs, provider responses, actor identifiers or arbitrary error text here.
 * Expired send leases are uncertain, never automatically reclaimed for another send.
 */
export class DeliveryLedger {
  private db: DatabaseSync
  constructor(file = path.join(process.cwd(), "data", "job-delivery.sqlite")) {
    if (!path.isAbsolute(file)) throw new Error("DELIVERY_PATH_INVALID")
    mkdirSync(path.dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    try {
      this.db.exec(`PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS delivery (
          id TEXT PRIMARY KEY, scope TEXT NOT NULL, destination TEXT NOT NULL,
          scheduledAt INTEGER NOT NULL, startedAt INTEGER, finishedAt INTEGER, deliveredAt INTEGER,
          leaseUntil INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL CHECK(status IN ('pending','sending','retry','delivered','uncertain','failed')),
          nextAttemptAt INTEGER, evidence TEXT, token TEXT
        ) STRICT;`)
    } catch { this.db.close(); throw new Error("DELIVERY_STORE_UNAVAILABLE") }
  }
  close() { this.db.close() }
  enqueue(input: { key: string; scope: string; destination: string; scheduledAt: number }): string {
    if (![input.key, input.scope, input.destination].every(hash) || !Number.isSafeInteger(input.scheduledAt)) throw new Error("DELIVERY_INPUT_INVALID")
    const id = deliveryHash(`${input.scope}:${input.destination}:${input.key}`)
    // Tombstones are retained; a hard cap fails closed rather than dropping dedupe evidence.
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const existing = this.db.prepare("SELECT id FROM delivery WHERE id=?").get(id)
      if (!existing) {
        const count = this.db.prepare("SELECT count(*) AS n FROM delivery").get() as { n: number }
        if (count.n >= 10000) throw new Error("DELIVERY_CAPACITY_REACHED")
        this.db.prepare("INSERT INTO delivery(id,scope,destination,scheduledAt,status) VALUES(?,?,?,?,'pending')").run(id, input.scope, input.destination, input.scheduledAt)
      }
      this.db.exec("COMMIT")
      return id
    } catch (e) { this.db.exec("ROLLBACK"); throw e }
  }
  recover(now: number) {
    if (!Number.isSafeInteger(now)) throw new Error("DELIVERY_CLOCK_INVALID")
    this.db.prepare("UPDATE delivery SET status='uncertain', evidence='lease_expired', finishedAt=?, nextAttemptAt=NULL WHERE status='sending' AND leaseUntil<=?").run(now, now)
  }
  get(id: string, scope: string): DeliveryRecord | null {
    return (this.db.prepare("SELECT id,scope,destination,scheduledAt,startedAt,finishedAt,deliveredAt,leaseUntil,attempts,status,nextAttemptAt,evidence FROM delivery WHERE id=? AND scope=?").get(id, scope) as unknown as DeliveryRecord | undefined) ?? null
  }
  claim(id: string, scope: string, now: number, cooldownMs = 0): string | null {
    this.recover(now)
    const token = randomUUID()
    const r = this.db.prepare(`UPDATE delivery SET status='sending', token=?, attempts=attempts+1,
      startedAt=?, leaseUntil=?, nextAttemptAt=NULL, evidence=NULL
      WHERE id=? AND scope=? AND attempts<3 AND scheduledAt<=? AND
      (status='pending' OR (status='retry' AND nextAttemptAt<=?))
      AND NOT EXISTS (SELECT 1 FROM delivery recent WHERE recent.scope=? AND recent.startedAt>?)`).run(token, now, now + 60000, id, scope, now, now, scope, now - cooldownMs)
    return r.changes === 1 ? token : null
  }
  finish(id: string, token: string, outcome: SendOutcome, now: number) {
    if (!Number.isSafeInteger(now)) throw new Error("DELIVERY_CLOCK_INVALID")
    if (!["delivered", "rejected_retryable", "rejected_permanent", "uncertain"].includes(outcome)) outcome = "uncertain"
    const row = this.db.prepare("SELECT attempts FROM delivery WHERE id=? AND token=? AND status='sending' AND leaseUntil>?").get(id, token, now) as { attempts: number } | undefined
    if (!row) {
      this.recover(now)
      // A late sender result cannot reopen a lease, but its sanitized evidence
      // must survive for an operator reconciling an uncertain attempt.
      this.db.prepare("UPDATE delivery SET evidence=? WHERE id=? AND token=? AND status='uncertain' AND evidence='lease_expired'")
        .run(`lease_expired_late_${outcome}`, id, token)
      return
    }
    const retry = outcome === "rejected_retryable" && row.attempts < 3
    const status: DeliveryStatus = outcome === "delivered" ? "delivered" : outcome === "uncertain" ? "uncertain" : retry ? "retry" : "failed"
    // Bounded deterministic jitter avoids synchronized retries and is reproducible in tests.
    const jitter = parseInt(id.slice(0, 4), 16) % 15000
    this.db.prepare(`UPDATE delivery SET status=?,finishedAt=?,deliveredAt=?,nextAttemptAt=?,evidence=?,leaseUntil=NULL
      WHERE id=? AND token=? AND status='sending'`).run(status, now, status === "delivered" ? now : null,
      retry ? now + 60000 * 2 ** (row.attempts - 1) + jitter : null, outcome, id, token)
  }
}

/** Sender must abort its own network request. Any thrown/unknown outcome is ambiguous. */
export async function deliverClaimed(ledger: DeliveryLedger, id: string, scope: string,
  sender: () => Promise<SendOutcome>, clock = Date.now, cooldownMs = 0): Promise<DeliveryRecord | null> {
  const token = ledger.claim(id, scope, clock(), cooldownMs)
  if (!token) return ledger.get(id, scope)
  let outcome: SendOutcome
  try { outcome = await sender() } catch { outcome = "uncertain" }
  ledger.finish(id, token, outcome, clock())
  return ledger.get(id, scope)
}
