import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { existsSync, statSync, readFileSync, openSync, writeSync, fsyncSync, closeSync } from "node:fs";
import { z } from "zod";
import { odooUrl, odooDb } from "@/lib/odoo-config";

const definitions = [
  `CREATE TABLE identity (id TEXT PRIMARY KEY, actor TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT`,
  `CREATE TABLE claims (key TEXT PRIMARY KEY, event TEXT NOT NULL CHECK(event IN ('lead','draft','paid','cancel')), record_id INTEGER, state TEXT NOT NULL CHECK(state IN ('claimed','accepted')), claimed_at INTEGER NOT NULL, accepted_at INTEGER) STRICT`,
  `CREATE TABLE audit (key TEXT NOT NULL REFERENCES claims(key), revision INTEGER NOT NULL, actor TEXT NOT NULL, recorded_at INTEGER NOT NULL, conclusion TEXT NOT NULL CHECK(conclusion IN ('delivered','not_delivered')), reason TEXT NOT NULL, evidence TEXT NOT NULL, PRIMARY KEY(key,revision)) STRICT`,
  `CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable'); END`,
  `CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable'); END`,
];
export type NotificationEvent = "lead" | "draft" | "paid" | "cancel";
export const teamsReconcileSchema = z.strictObject({
  key: z.string().length(64).regex(/^[a-f0-9]{64}$/), expectedState: z.enum(["claimed", "accepted"]),
  expectedRevision: z.number().int().min(0).max(10000), ledgerId: z.string().uuid(),
  conclusion: z.enum(["delivered", "not_delivered"]),
  // Controlled reason and artifact reference: no free-form payloads, URLs or credentials.
  reason: z.enum(["channel_checked", "workflow_checked", "provider_evidence"]),
  evidence: z.string().regex(/^[A-Za-z][A-Za-z0-9_.:-]{2,119}$/).refine(value => !/\s/.test(value)),
});
type Row = { key: string; event: NotificationEvent; state: "claimed" | "accepted"; claimed_at: number; accepted_at: number | null; revision: number; conclusion: string | null };
export const teamsClaimsFile = () => path.join(process.cwd(), "data", "teams-notification-claims.sqlite");
const unavailable = () => new Error("TEAMS_CLAIM_STORE_UNAVAILABLE");

/** Explicit first-use only. The durable exclusive marker is reserved BEFORE creating SQLite.
 * A crash at any later step blocks reinitialization; operators must restore/inspect, never retry by deleting it.
 * Neither cron nor a constructor creates a usable ledger. No send or legacy state mutation here.
 */
export function provisionTeamsClaims(file: string, actor: string) {
  if (!actor || actor.length > 200) throw unavailable();
  let fd: number | undefined;
  let db: DatabaseSync | undefined;
  try {
    if (existsSync(file)) throw unavailable();
    const id = randomUUID();
    fd = openSync(`${file}.provisioned`, "wx", 0o600);
    writeSync(fd, JSON.stringify({ version: 2, id })); fsyncSync(fd); closeSync(fd); fd = undefined;
    const directory = openSync(path.dirname(file), "r");
    try { fsyncSync(directory); } finally { closeSync(directory); }
    // Exclusive reservation of ledger path too; an unexpected existing file is never adopted.
    fd = openSync(file, "wx", 0o600); fsyncSync(fd); closeSync(fd); fd = undefined;
    db = new DatabaseSync(file);
    db.exec(`PRAGMA synchronous=FULL; BEGIN IMMEDIATE; ${definitions.join(";")}; PRAGMA user_version=2;`);
    db.prepare("INSERT INTO identity VALUES(?,?,?)").run(id, actor, Date.now());
    db.exec("COMMIT"); db.close(); db = undefined;
    const dir = openSync(path.dirname(file), "r"); try { fsyncSync(dir); } finally { closeSync(dir); }
    new TeamsNotificationClaims(file).close();
  } catch { throw unavailable(); }
  finally { if (fd !== undefined) closeSync(fd); db?.close(); }
}

export class TeamsNotificationClaims {
  private db: DatabaseSync;
  readonly ledgerId: string;
  constructor(file: string) {
    let db: DatabaseSync | undefined;
    try {
      if (!statSync(file).isFile() || !(statSync(file).mode & 0o222) || !(statSync(path.dirname(file)).mode & 0o222)) throw unavailable();
      const marker = z.strictObject({ version: z.literal(2), id: z.string().uuid() }).parse(JSON.parse(readFileSync(`${file}.provisioned`, "utf8")));
      db = new DatabaseSync(file); this.db = db;
      db.exec("PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON");
      const sql = db.prepare("SELECT sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY sql").all().map(r => r.sql);
      if (JSON.stringify(sql) !== JSON.stringify([...definitions].sort()) || db.prepare("PRAGMA user_version").get()?.user_version !== 2 ||
        db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw unavailable();
      const identity = db.prepare("SELECT id FROM identity").all();
      if (identity.length !== 1 || identity[0].id !== marker.id) throw unavailable();
      this.ledgerId = marker.id;
      // Verify actual write access without changing state.
      db.exec("BEGIN IMMEDIATE; UPDATE identity SET created_at=created_at; ROLLBACK");
    } catch { db?.close(); throw unavailable(); }
  }
  close() { this.db.close(); }
  private row(key: string) {
    return this.db.prepare(`SELECT c.*, COALESCE((SELECT MAX(revision) FROM audit WHERE key=c.key),0) revision,
      (SELECT conclusion FROM audit WHERE key=c.key ORDER BY revision DESC LIMIT 1) conclusion FROM claims c WHERE key=?`).get(key) as Row | undefined;
  }
  list(offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) throw unavailable();
    const keys = this.db.prepare("SELECT key FROM claims ORDER BY claimed_at DESC, key LIMIT 100 OFFSET ?").all(offset);
    const counts = this.db.prepare("SELECT state, count(*) count FROM claims GROUP BY state").all();
    const outcomes = this.db.prepare("SELECT conclusion, count(*) count FROM audit a WHERE revision=(SELECT MAX(revision) FROM audit WHERE key=a.key) GROUP BY conclusion").all();
    return { ledgerId: this.ledgerId, counts, outcomes, offset, limit: 100, rows: keys.map(k => ({ ...this.row(String(k.key)), audit: this.db.prepare("SELECT revision,recorded_at,conclusion,reason,evidence FROM audit WHERE key=? ORDER BY revision").all(k.key!) })) };
  }
  reconcile(input: z.infer<typeof teamsReconcileSchema>, actor: string) {
    if (!teamsReconcileSchema.safeParse(input).success || !actor || actor.length > 200) throw new Error("RECONCILIATION_INVALID");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.row(input.key);
      if (input.ledgerId !== this.ledgerId || !row || row.state !== input.expectedState || row.revision !== input.expectedRevision) throw new Error("RECONCILIATION_CONFLICT");
      if (row.revision >= 10000) throw new Error("RECONCILIATION_INVALID");
      this.db.prepare("INSERT INTO audit VALUES(?,?,?,?,?,?,?)").run(input.key, row.revision + 1, actor, Date.now(), input.conclusion, input.reason, input.evidence);
      this.db.exec("COMMIT");
      return { outcome: "human_conclusion_recorded", resendAllowed: false };
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  async send(key: string, event: NotificationEvent, sender: () => Promise<void>, recordId?: number): Promise<"accepted" | "deduplicated"> {
    if (recordId !== undefined && (!Number.isSafeInteger(recordId) || recordId <= 0)) throw unavailable();
    let changes: number | bigint;
    try { changes = this.db.prepare("INSERT INTO claims VALUES (?, ?, ?, 'claimed', ?, NULL) ON CONFLICT(key) DO NOTHING").run(key, event, recordId ?? null, Date.now()).changes; }
    catch { throw unavailable(); }
    if (!changes) {
      const row = this.row(key);
      // A human-confirmed non-delivery still NEVER releases the claim or marks legacy history sent.
      if (row?.conclusion === "delivered" || (row?.state === "accepted" && row.conclusion !== "not_delivered")) return "deduplicated";
      throw new Error("TEAMS_EVENT_ALREADY_CLAIMED_UNCERTAIN");
    }
    try { await sender(); } catch { throw new Error("TEAMS_DELIVERY_UNCERTAIN_RECONCILIATION_REQUIRED"); }
    try { this.db.prepare("UPDATE claims SET state='accepted', accepted_at=? WHERE key=?").run(Date.now(), key); }
    catch { throw new Error("TEAMS_ACCEPTANCE_RECORD_FAILED_CLAIM_RETAINED"); }
    return "accepted"; // HTTP acceptance only, never proof of a posted Teams card.
  }
}
export function teamsClaimStatus(file = teamsClaimsFile(), offset = 0) {
  if (!existsSync(file) && !existsSync(`${file}.provisioned`)) return { readiness: "not_provisioned" as const };
  if (!existsSync(file)) return { readiness: "ledger_missing" as const };
  let store: TeamsNotificationClaims | undefined;
  try { store = new TeamsNotificationClaims(file); return { readiness: "ready" as const, ...store.list(offset) }; }
  catch { return { readiness: "unavailable" as const }; }
  finally { store?.close(); }
}
export function notificationKey(event: NotificationEvent, id: number) {
  let url: URL;
  try { url = new URL(odooUrl()); } catch { throw new Error("TEAMS_CLAIM_SOURCE_INVALID"); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !odooDb() || !Number.isSafeInteger(id) || id <= 0) throw new Error("TEAMS_CLAIM_SOURCE_INVALID");
  const authority = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  const logicalEvent = event === "draft" || event === "paid" ? "order-primary" : event;
  // Stable logical installation URL/database only; no login, webhook, name or phone. Inputs never logged.
  return createHash("sha256").update(JSON.stringify([authority, odooDb(), logicalEvent, id])).digest("hex");
}
export async function sendClaimedTeamsNotification(event: NotificationEvent, id: number, sender: () => Promise<void>) {
  const key = notificationKey(event, id);
  const store = new TeamsNotificationClaims(teamsClaimsFile());
  try { return await store.send(key, event, sender, id); } finally { store.close(); }
}
