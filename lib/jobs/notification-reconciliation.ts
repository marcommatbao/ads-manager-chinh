import { DatabaseSync } from "node:sqlite"
import path from "node:path"
import { z } from "zod"
import { deliveryHash } from "./delivery-ledger"

// References are ticket/artifact identifiers, never URLs, free text, credentials or provider payloads.
export const reconciliationSchema = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{64}$/), expectedRevision: z.number().int().min(0).max(10000),
  snapshot: z.string().regex(/^[a-f0-9]{64}$/), destinationRevision: z.string().uuid(),
  conclusion: z.enum(["human_confirmed_delivered", "human_confirmed_not_delivered"]),
  evidenceReference: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{2,119}$/),
})
export type ReconciliationInput = z.infer<typeof reconciliationSchema>
interface Row {
  id: string; scheduledAt: number; startedAt: number | null; finishedAt: number | null
  leaseUntil: number | null; status: string; evidence: string | null; attempts: number
}
interface Audit { revision: number; actor: string; recordedAt: number; conclusion: string; evidenceReference: string; snapshot: string }
const scope = deliveryHash("weekly_report:MBC,MBI")

/** Audit only. Never changes sending/dedupe rows, schedules retries, or releases leases.
 * Caller must authenticate and bind BOTH companies and the current Ads destination before opening.
 */
export class NotificationReconciliation {
  private db: DatabaseSync
  constructor(private destination: string, file = path.join(process.cwd(), "data/job-delivery.sqlite")) {
    if (!/^[a-f0-9]{64}$/.test(destination) || !path.isAbsolute(file)) throw new Error("RECONCILIATION_INVALID")
    this.db = new DatabaseSync(file)
    try {
      this.db.exec(`PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS notification_reconciliation (
          id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), actor TEXT NOT NULL,
          recordedAt INTEGER NOT NULL, conclusion TEXT NOT NULL CHECK(conclusion IN ('human_confirmed_delivered','human_confirmed_not_delivered')),
          evidenceReference TEXT NOT NULL, snapshot TEXT NOT NULL,
          PRIMARY KEY(id,revision)
        ) STRICT;
        CREATE TRIGGER IF NOT EXISTS reconciliation_no_update BEFORE UPDATE ON notification_reconciliation BEGIN SELECT RAISE(ABORT,'immutable'); END;
        CREATE TRIGGER IF NOT EXISTS reconciliation_no_delete BEFORE DELETE ON notification_reconciliation BEGIN SELECT RAISE(ABORT,'immutable'); END;`)
    } catch { this.db.close(); throw new Error("RECONCILIATION_UNAVAILABLE") }
  }
  close() { this.db.close() }
  private rows(id?: string): Row[] {
    // Explicit columns exclude destination hash, scope, lease token and all webhook material.
    return this.db.prepare(`SELECT id,scheduledAt,startedAt,finishedAt,leaseUntil,status,evidence,attempts FROM delivery
      WHERE scope=? AND destination=? ${id ? "AND id=?" : ""} ORDER BY scheduledAt DESC LIMIT 100`)
      .all(...(id ? [scope, this.destination, id] : [scope, this.destination])) as unknown as Row[]
  }
  private audit(id: string): Audit[] {
    return this.db.prepare("SELECT revision,actor,recordedAt,conclusion,evidenceReference,snapshot FROM notification_reconciliation WHERE id=? ORDER BY revision").all(id) as unknown as Audit[]
  }
  private snapshot(row: Row) { return deliveryHash(JSON.stringify(row)) }
  list(now = Date.now()) {
    return this.rows().map(row => ({ ...row,
      status: row.status === "sending" && row.leaseUntil !== null && row.leaseUntil <= now ? "uncertain" : row.status,
      snapshot: this.snapshot(row), audit: this.audit(row.id),
    }))
  }
  record(input: ReconciliationInput, actor: string, now = Date.now()) {
    if (!reconciliationSchema.safeParse(input).success || !/^[A-Za-z0-9_.:@-]{1,200}$/.test(actor) || !Number.isSafeInteger(now)) throw new Error("RECONCILIATION_INVALID")
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const row = this.rows(input.id)[0]
      if (!row) throw new Error("RECONCILIATION_NOT_FOUND")
      const audit = this.audit(row.id)
      if (input.expectedRevision !== audit.length || input.snapshot !== this.snapshot(row)) throw new Error("RECONCILIATION_CONFLICT")
      if (row.status !== "uncertain" && !(row.status === "sending" && row.leaseUntil !== null && row.leaseUntil <= now)) throw new Error("RECONCILIATION_NOT_UNCERTAIN")
      if (audit.length >= 10000) throw new Error("RECONCILIATION_CAPACITY")
      this.db.prepare("INSERT INTO notification_reconciliation VALUES(?,?,?,?,?,?,?)").run(row.id, audit.length + 1, actor, now, input.conclusion, input.evidenceReference, input.snapshot)
      this.db.exec("COMMIT")
      return { revision: audit.length + 1, outcome: "human_report_recorded", resendAllowed: false }
    } catch (e) { this.db.exec("ROLLBACK"); throw e }
  }
}
