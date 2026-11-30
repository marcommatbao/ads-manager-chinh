import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { randomUUID } from "node:crypto"

/** Explicit provider-read allowlist; local persistence and existing notices are still side effects. */
export const SOURCE_JOBS = ["measure_monitor", "write_outcomes", "weekly_report"] as const
export type SourceJob = typeof SOURCE_JOBS[number]
export const isSourceJob = (job: string): job is SourceJob => SOURCE_JOBS.some(id => id === job)
export const SOURCE_LEASE_MS = 300_000
const PROCESS_INSTANCE = randomUUID()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const validTime = (now: number) => Number.isSafeInteger(now) && now >= 0 && now <= Number.MAX_SAFE_INTEGER - SOURCE_LEASE_MS
const SCHEMA = `CREATE TABLE source_lease (
  job TEXT PRIMARY KEY CHECK(job IN ('measure_monitor','write_outcomes','weekly_report')),
  token TEXT NOT NULL, owner TEXT NOT NULL, pid INTEGER NOT NULL CHECK(pid>0),
  started INTEGER NOT NULL CHECK(started>=0), deadline INTEGER NOT NULL CHECK(deadline>started),
  status TEXT NOT NULL CHECK(status IN ('running','uncertain','success','failure')),
  finished INTEGER, evidence TEXT NOT NULL CHECK(evidence IN ('claimed','lease_expired','handler_success','handler_failure','late_success','late_failure')),
  CHECK((status='running' AND finished IS NULL AND evidence='claimed') OR
    (status='uncertain' AND finished IS NULL AND evidence IN ('lease_expired','late_success','late_failure')) OR
    (status='success' AND finished>=started AND evidence='handler_success') OR
    (status='failure' AND finished>=started AND evidence='handler_failure'))
) STRICT`
const OCCURRENCES = `CREATE TABLE source_occurrence (
  job TEXT NOT NULL CHECK(job IN ('measure_monitor','write_outcomes','weekly_report')),
  due INTEGER NOT NULL CHECK(due>=0 AND due%60000=0), token TEXT NOT NULL,
  outcome TEXT CHECK(outcome IN ('success','failure')), finished INTEGER,
  PRIMARY KEY(job,due),
  CHECK((outcome IS NULL AND finished IS NULL) OR (outcome IS NOT NULL AND finished IS NOT NULL AND finished>=due))
) STRICT`
export interface SourceLeaseStatus {
  job: SourceJob; status: "running" | "uncertain" | "success" | "failure"
  started: number; deadline: number; finished: number | null; scheduledAt: number | null
  evidence: "claimed" | "lease_expired" | "handler_success" | "handler_failure" | "late_success" | "late_failure"
}

/** One authority per job, across both entry points. Never holds a transaction during handler I/O.
 * Expiration is evidence of uncertainty, NOT proof the former process has stopped.
 */
export class SourceLease {
  private db: DatabaseSync
  constructor(file = path.join(process.cwd(), "data", "job-source-lease.sqlite")) {
    if (!path.isAbsolute(file)) throw new Error("SOURCE_LEASE_INPUT_INVALID")
    let db: DatabaseSync | undefined
    try {
      mkdirSync(path.dirname(file), { recursive: true })
      db = new DatabaseSync(file)
      this.db = db
      db.exec("PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL; BEGIN IMMEDIATE")
      const tables = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string; sql: string }[]
      const version = db.prepare("PRAGMA user_version").get() as { user_version: number }
      if (tables.length === 0 && version.user_version === 0) {
        db.exec(SCHEMA); db.exec(OCCURRENCES); db.exec("PRAGMA user_version=2")
      } else {
        const original = tables.find(t => t.name === "source_lease")
        if (original?.sql !== SCHEMA) throw new Error("schema")
        if (version.user_version === 1 && tables.length === 1) {
          db.exec(OCCURRENCES); db.exec("PRAGMA user_version=2")
        } else if (version.user_version !== 2 || tables.length !== 2 || tables.find(t => t.name === "source_occurrence")?.sql !== OCCURRENCES) throw new Error("schema")
      }
      const extras = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('trigger','view') OR (type='index' AND sql IS NOT NULL)").all()
      if (extras.length) throw new Error("schema")
      const integrity = db.prepare("PRAGMA quick_check").all() as { quick_check: string }[]
      if (integrity.length !== 1 || integrity[0].quick_check !== "ok") throw new Error("integrity")
      const rows = db.prepare("SELECT token,owner FROM source_lease").all() as { token: string; owner: string }[]
      if (rows.some(r => !UUID.test(r.token) || !UUID.test(r.owner))) throw new Error("row")
      const occurrences = db.prepare("SELECT token FROM source_occurrence").all() as { token: string }[]
      if (occurrences.some(row => !UUID.test(row.token))) throw new Error("row")
      db.exec("COMMIT")
    } catch {
      try { db?.close() } catch { /* no raw SQLite error escapes */ }
      throw new Error("SOURCE_LEASE_STORE_UNAVAILABLE")
    }
  }
  close() { this.db.close() }
  private transaction<T>(fn: () => T): T {
    try {
      this.db.exec("BEGIN IMMEDIATE")
      try { const result = fn(); this.db.exec("COMMIT"); return result }
      catch { try { this.db.exec("ROLLBACK") } catch {} throw new Error("SOURCE_LEASE_STORE_UNAVAILABLE") }
    } catch { throw new Error("SOURCE_LEASE_STORE_UNAVAILABLE") }
  }
  private validate(job: string, now: number) {
    if (!isSourceJob(job) || !validTime(now)) throw new Error("SOURCE_LEASE_INPUT_INVALID")
  }
  claim(job: SourceJob, now = Date.now(), due?: number): string | null {
    this.validate(job, now)
    if (due !== undefined && (!Number.isSafeInteger(due) || due < 0 || due > now || due % 60000 !== 0)) throw new Error("SOURCE_LEASE_INPUT_INVALID")
    return this.transaction(() => {
      if (due !== undefined && this.occurrence(job, due)) return null
      this.expire(job, now)
      const existing = this.db.prepare("SELECT status,token FROM source_lease WHERE job=?").get(job) as { status: string; token: string } | undefined
      // A pre-occurrence run has no trustworthy schedule identity. Do not invent one
      // or repeat its possible side effects after upgrading the database.
      if (due !== undefined && existing && !this.db.prepare("SELECT 1 FROM source_occurrence WHERE job=? AND token=?").get(job, existing.token)) return null
      if (existing && (existing.status === "running" || existing.status === "uncertain")) return null
      if (due !== undefined && (this.db.prepare("SELECT count(*) AS n FROM source_occurrence").get() as { n: number }).n >= 100000) throw new Error("capacity")
      const token = randomUUID()
      this.db.prepare(`INSERT INTO source_lease(job,token,owner,pid,started,deadline,status,finished,evidence)
        VALUES(?,?,?,?,?,?,'running',NULL,'claimed') ON CONFLICT(job) DO UPDATE SET
        token=excluded.token,owner=excluded.owner,pid=excluded.pid,started=excluded.started,deadline=excluded.deadline,
        status='running',finished=NULL,evidence='claimed'`).run(job, token, PROCESS_INSTANCE, process.pid, now, now + SOURCE_LEASE_MS)
      if (due !== undefined) this.db.prepare("INSERT INTO source_occurrence(job,due,token) VALUES(?,?,?)").run(job, due, token)
      return token
    })
  }
  private expire(job: SourceJob, now: number) {
    this.db.prepare("UPDATE source_lease SET status='uncertain',evidence='lease_expired' WHERE job=? AND status='running' AND deadline<=?").run(job, now)
  }
  /** Token fences late/duplicate finishes; expiry cannot be converted into success. */
  finish(job: SourceJob, token: string, outcome: "success" | "failure", now = Date.now()): boolean {
    this.validate(job, now)
    if (!UUID.test(token) || !["success", "failure"].includes(outcome)) throw new Error("SOURCE_LEASE_INPUT_INVALID")
    return this.transaction(() => {
      this.expire(job, now)
      const result = this.db.prepare(`UPDATE source_lease SET status=?,finished=?,evidence=?
        WHERE job=? AND token=? AND status='running' AND started<=? AND deadline>?`)
        .run(outcome, now, `handler_${outcome}`, job, token, now, now)
      if (result.changes === 1) {
        this.db.prepare("UPDATE source_occurrence SET outcome=?,finished=? WHERE job=? AND token=? AND outcome IS NULL").run(outcome, now, job, token)
        return true
      }
      this.db.prepare("UPDATE source_lease SET evidence=? WHERE job=? AND token=? AND status='uncertain'").run(`late_${outcome}`, job, token)
      return false
    })
  }
  occurrence(job: SourceJob, due: number): { outcome: string | null; finished: number | null } | null {
    this.validate(job, due)
    return (this.db.prepare("SELECT outcome,finished FROM source_occurrence WHERE job=? AND due=?").get(job, due) as { outcome: string | null; finished: number | null } | undefined) ?? null
  }
  /** Read-only projection: expiry is derived without changing the database. No token/owner/PID exposed. */
  status(job: SourceJob, now = Date.now()): SourceLeaseStatus | null {
    this.validate(job, now)
    try {
      const row = this.db.prepare("SELECT job,status,started,deadline,finished,evidence,(SELECT due FROM source_occurrence WHERE source_occurrence.job=source_lease.job AND source_occurrence.token=source_lease.token) AS scheduledAt FROM source_lease WHERE job=?").get(job) as unknown as SourceLeaseStatus | undefined
      if (!row) return null
      return row.status === "running" && row.deadline <= now ? { ...row, status: "uncertain", evidence: "lease_expired" } : row
    } catch { throw new Error("SOURCE_LEASE_STORE_UNAVAILABLE") }
  }
}

// Each operation opens/closes its connection; no network or awaited file I/O holds a DB transaction.
export function claimSourceJob(job: SourceJob, due?: number): string | null {
  const lease = new SourceLease()
  try { return lease.claim(job, Date.now(), due) } finally { lease.close() }
}
export function finishSourceJob(job: SourceJob, token: string, outcome: "success" | "failure"): void {
  const lease = new SourceLease()
  try { if (!lease.finish(job, token, outcome)) throw new Error("SOURCE_LEASE_FINISH_REJECTED") }
  finally { lease.close() }
}
