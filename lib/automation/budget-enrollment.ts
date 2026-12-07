import { DatabaseSync } from "node:sqlite";
import { constants, closeSync, copyFileSync, fstatSync, lstatSync, openSync, readFileSync, readSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ENROLLMENT_SCHEMA, HUMAN_SCHEMA, RECONCILIATION_SCHEMA, V1_SCHEMA, V2_ADDITIONS, initializeCoordinatorOffline, schemaMatches } from "./execution-coordinator";

const base = V1_SCHEMA + V2_ADDITIONS + HUMAN_SCHEMA;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\n$/;
const seenDomains = new Set<string>();
const fail = (): never => { throw new Error("GOOGLE_BUDGET_ENROLLMENT_UNAVAILABLE"); };
export const enrollmentPaths = (root = process.cwd()) => ({
  database: path.join(root, "data", "automation-execution.sqlite"),
  marker: path.join(root, "operations", "google-budget-domain.marker"),
});
/** Inspect every path component, including dangling links. Never follow symlinks. */
function present(file: string): boolean {
  const parts = path.resolve(file).split(path.sep).filter(Boolean);
  let current = path.parse(path.resolve(file)).root;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    try {
      const stat = lstatSync(current);
      if (stat.isSymbolicLink() || (i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())) fail();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }
  return true;
}
// SQLite may create SHM sidecars even on a read-only WAL connection. Reject
// WAL from its fixed-size header BEFORE opening SQLite; runtime never repairs it.
function rollbackLedger(file: string) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const header = Buffer.alloc(100);
    if (readSync(fd, header, 0, 100, 0) !== 100 || header.subarray(0,16).toString() !== "SQLite format 3\0" || header[18] !== 1 || header[19] !== 1) fail();
    return fstatSync(fd);
  } finally { closeSync(fd); }
}
function markerIdentity(marker: string): string {
  if (lstatSync(marker).size !== 37) return fail();
  const value = readFileSync(marker, "utf8");
  if (!uuid.test(value)) return fail();
  return value.trim();
}
function verify(db: DatabaseSync, identity: string): void {
  if (!(schemaMatches(db, base + ENROLLMENT_SCHEMA) || schemaMatches(db, base + ENROLLMENT_SCHEMA + RECONCILIATION_SCHEMA))) throw new Error("GOOGLE_BUDGET_ENROLLMENT_MIGRATION_REQUIRED");
  if ((schemaMatches(db, base + ENROLLMENT_SCHEMA + RECONCILIATION_SCHEMA) && db.prepare("SELECT version FROM reconciliation_version").get()?.version !== 1) ||
    db.prepare("SELECT version FROM admission_version").get()?.version !== 2 ||
    db.prepare("SELECT identity FROM enrollment_domain WHERE singleton=1").get()?.identity !== identity) fail();
}

/** Synchronous, fresh read-only connection per protected call; no provider/config reads.
 * Absence of BOTH files uses the reviewed legacy compatibility policy, NOT proof
 * of first use. Once either is observed this process never falls back to legacy.
 */
export function runtimeBudgetEnrollment(account: string): boolean {
  const { database, marker } = enrollmentPaths();
  let db: DatabaseSync | undefined;
  try {
    const ledgerExists = present(database), markerExists = present(marker);
    if (ledgerExists || markerExists) seenDomains.add(database);
    if (!ledgerExists && !markerExists && !seenDomains.has(database)) return false;
    if (!ledgerExists || !markerExists || !/^[1-9][0-9]{0,19}$/.test(account)) return fail();
    const identity = markerIdentity(marker);
    if (["-wal", "-shm", "-journal"].some(s => present(database + s))) return fail();
    const inode = rollbackLedger(database);
    db = new DatabaseSync(database, { readOnly: true });
    db.exec("PRAGMA query_only=ON; PRAGMA busy_timeout=1000; BEGIN");
    verify(db, identity);
    const row = db.prepare("SELECT e.company,c.company AS control_company FROM google_budget_enrollments e LEFT JOIN execution_controls c ON c.company=e.company WHERE e.account_id=?").get(account);
    if (row && (typeof row.company !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.company) || row.company !== row.control_company)) return fail();
    // Recheck pathname availability before forwarding; no cached open inode after rename.
    if (!present(database) || !present(marker) || markerIdentity(marker) !== identity) return fail();
    const current = lstatSync(database);
    if (current.dev !== inode.dev || current.ino !== inode.ino) return fail();
    return !!row;
  } catch (error) {
    seenDomains.add(database);
    if (error instanceof Error && error.message === "GOOGLE_BUDGET_ENROLLMENT_MIGRATION_REQUIRED") throw error;
    return fail();
  } finally { db?.close(); }
}

/** Generic local inspection only. Fixed server target, no provisioning, no
 * account/control reads, no provider configuration, and no writable connection.
 * Existing rollback-header/path checks reject SQLite sidecar creation paths. */
export function inspectBudgetEnrollmentReadonly() {
  const { database, marker } = enrollmentPaths();
  const result: { database: "missing" | "available" | "unavailable"; marker: "missing" | "available" | "unavailable"; schema: "not_checked" | "compatible" | "incompatible"; enrollment: "unverified" | "domain_verified" } = {
    database: "unavailable", marker: "unavailable", schema: "not_checked", enrollment: "unverified",
  };
  let db: DatabaseSync | undefined;
  try {
    result.database = present(database) ? "available" : "missing";
    result.marker = present(marker) ? "available" : "missing";
    if (result.database !== "available" || result.marker !== "available") return result;
    const identity = markerIdentity(marker);
    if (["-wal", "-shm", "-journal"].some(s => present(database + s))) throw new Error("UNSAFE_LEDGER");
    const inode = rollbackLedger(database);
    db = new DatabaseSync(database, { readOnly: true });
    db.exec("PRAGMA query_only=ON; PRAGMA busy_timeout=1000; BEGIN");
    try { verify(db, identity); }
    catch (error) {
      if (error instanceof Error && error.message === "GOOGLE_BUDGET_ENROLLMENT_MIGRATION_REQUIRED") {
        result.schema = "incompatible";
        return result;
      }
      throw error;
    }
    if (!present(database) || !present(marker) || markerIdentity(marker) !== identity) throw new Error("REPLACED");
    const current = lstatSync(database);
    if (current.dev !== inode.dev || current.ino !== inode.ino) throw new Error("REPLACED");
    result.schema = "compatible";
    result.enrollment = "domain_verified";
    return result;
  } catch {
    return { ...result, database: "unavailable" as const, schema: "not_checked" as const, enrollment: "unverified" as const };
  } finally { db?.close(); }
}

function snapshot(db: DatabaseSync): string {
  return JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name").all().map(({ name }) => {
    const q = db.prepare(`SELECT * FROM "${String(name).replaceAll('"', '""')}" ORDER BY rowid`);
    q.setReadBigInts(true); return [name, q.all()];
  }), (_k, v) => typeof v === "bigint" ? `${v}n` : v);
}

/** Explicit OFFLINE operator command implementation. No publication, HTTP or
 * unenroll. All users must be stopped. Backup and restored copy are compared.
 * Source must be absent (reviewed first provisioning) or exact human/v3 schema.
 * Existing controls are required for each EXACT normalized account/company pair.
 */
export function prepareBudgetEnrollmentOffline(root: string, accounts: { accountId: string; company: string }[], operator: string) {
  if (!path.isAbsolute(root) || !/^[^\x00-\x1f\x7f]{1,200}$/.test(operator) || !accounts.length || accounts.some(a => !/^[1-9][0-9]{0,19}$/.test(a.accountId) || !/^[a-zA-Z0-9_-]{1,100}$/.test(a.company))) fail();
  const { database, marker } = enrollmentPaths(root);
  const id = randomUUID(), candidatePath = `${database}.enrollment-candidate-${id}`, backupPath = `${database}.enrollment-backup-${id}`;
  const markerCandidatePath = `${marker}.candidate-${id}`, restorePath = `${database}.restore-check-${id}`;
  let source: DatabaseSync | undefined, candidate: DatabaseSync | undefined;
  try {
    const hasSource = present(database), hasMarker = present(marker);
    if (["-wal", "-shm", "-journal"].some(s => present(database + s))) fail();
    let identity: string = id;
    if (hasSource) {
      rollbackLedger(database);
      source = new DatabaseSync(database, { readOnly: true });
      source.exec("PRAGMA busy_timeout=1000; BEGIN");
      const enrolledSchema = schemaMatches(source, base + ENROLLMENT_SCHEMA) || schemaMatches(source, base + ENROLLMENT_SCHEMA + RECONCILIATION_SCHEMA);
      if ((!enrolledSchema && !schemaMatches(source, base) && !schemaMatches(source, base + RECONCILIATION_SCHEMA)) || source.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete" || Object.values(source.prepare("PRAGMA quick_check").get()!)[0] !== "ok") fail();
      if (enrolledSchema) { if (!hasMarker) fail(); identity = markerIdentity(marker); verify(source, identity); }
      else if (hasMarker) fail();
      const original = snapshot(source);
      copyFileSync(database, backupPath, constants.COPYFILE_EXCL);
      copyFileSync(backupPath, restorePath, constants.COPYFILE_EXCL);
      const restored = new DatabaseSync(restorePath, { readOnly: true });
      try { if (snapshot(restored) !== original || Object.values(restored.prepare("PRAGMA quick_check").get()!)[0] !== "ok") fail(); } finally { restored.close(); }
      copyFileSync(backupPath, candidatePath, constants.COPYFILE_EXCL);
      candidate = new DatabaseSync(candidatePath);
      if (snapshot(candidate) !== original) fail();
      candidate.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      if (!enrolledSchema) candidate.exec(ENROLLMENT_SCHEMA);
    } else {
      if (hasMarker) fail();
      initializeCoordinatorOffline(candidatePath);
      candidate = new DatabaseSync(candidatePath);
      candidate.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;" + ENROLLMENT_SCHEMA);
      // Exact offline operator pairs establish disabled controls on first setup.
      for (const company of new Set(accounts.map(a => a.company))) candidate.prepare("INSERT INTO execution_controls VALUES (?,0,0)").run(company);
    }
    if (!candidate.prepare("SELECT 1 FROM enrollment_domain").get()) candidate.prepare("INSERT INTO enrollment_domain VALUES (1,?)").run(identity);
    for (const a of accounts) {
      if (!candidate.prepare("SELECT 1 FROM execution_controls WHERE company=?").get(a.company)) throw new Error("ENROLLMENT_CONTROL_REQUIRED");
      const existing = candidate.prepare("SELECT company FROM google_budget_enrollments WHERE account_id=?").get(a.accountId);
      if (existing && existing.company !== a.company) throw new Error("ENROLLMENT_COMPANY_CONFLICT");
      if (!existing) candidate.prepare("INSERT INTO google_budget_enrollments VALUES (?,?,?,?)").run(a.accountId, a.company, operator, Date.now());
    }
    verify(candidate, identity);
    if (candidate.prepare("PRAGMA foreign_key_check").all().length || Object.values(candidate.prepare("PRAGMA quick_check").get()!)[0] !== "ok") fail();
    candidate.exec("COMMIT");
    writeFileSync(markerCandidatePath, identity + "\n", { flag: "wx", mode: 0o600 });
    return { status: "needs_main_action" as const, backupPath: hasSource ? backupPath : null, candidatePath, markerCandidatePath };
  } finally {
    candidate?.close(); source?.close();
    try { unlinkSync(restorePath); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
}
