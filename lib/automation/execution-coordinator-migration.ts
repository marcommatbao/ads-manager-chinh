import { DatabaseSync } from "node:sqlite";
import { constants, copyFileSync, existsSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { schemaMatches, V1_SCHEMA, V2_ADDITIONS, HUMAN_SCHEMA, ENROLLMENT_SCHEMA, RECONCILIATION_SCHEMA } from "./execution-coordinator";

function contents(db: DatabaseSync): string {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name").all();
  return JSON.stringify(tables.map(({ name }) => {
    const stmt = db.prepare(`SELECT * FROM "${String(name).replaceAll('"', '""')}" ORDER BY rowid`);
    stmt.setReadBigInts(true);
    return [name, stmt.all()];
  }), (_key, value) => typeof value === "bigint" ? `${value}n` : value);
}

/** OFFLINE ONLY, all users stopped. Produces a new candidate, NEVER replaces source.
 * No WAL/active-journal input. Main owns publication/rollback; do not downgrade v2.
 */
export function migrateCoordinatorV1Offline(sourcePath: string): { backupPath: string; candidatePath: string } {
  if (!path.isAbsolute(sourcePath) || !existsSync(sourcePath) || ["-wal", "-shm", "-journal"].some(s => existsSync(sourcePath + s))) throw new Error("COORDINATOR_OFFLINE_MIGRATION_REQUIRED");
  const suffix = randomUUID();
  const backupPath = `${sourcePath}.v1-backup-${suffix}`;
  const candidatePath = `${sourcePath}.v2-candidate-${suffix}`;
  const restorePath = `${sourcePath}.restore-check-${suffix}`;
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  let restore: DatabaseSync | undefined, candidate: DatabaseSync | undefined;
  try {
    // Read transaction holds a shared lock: no writer can commit during backup/compare.
    source.exec("PRAGMA busy_timeout=1500; BEGIN");
    if (!schemaMatches(source, V1_SCHEMA) || Object.values(source.prepare("PRAGMA quick_check").get()!)[0] !== "ok" || source.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete") throw new Error("COORDINATOR_SCHEMA_UNVERIFIED");
    const original = contents(source);
    copyFileSync(sourcePath, backupPath, constants.COPYFILE_EXCL);
    copyFileSync(backupPath, restorePath, constants.COPYFILE_EXCL);
    restore = new DatabaseSync(restorePath, { readOnly: true });
    if (!schemaMatches(restore, V1_SCHEMA) || contents(restore) !== original || Object.values(restore.prepare("PRAGMA quick_check").get()!)[0] !== "ok") throw new Error("COORDINATOR_RESTORE_MISMATCH");
    restore.close(); restore = undefined;
    copyFileSync(backupPath, candidatePath, constants.COPYFILE_EXCL);
    candidate = new DatabaseSync(candidatePath);
    candidate.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    candidate.exec(V2_ADDITIONS + HUMAN_SCHEMA);
    // Historical resource and scale cannot be inferred. Keep all rows and quarantine
    // every historical account, across all days/outcomes. No authority backfill.
    candidate.exec("INSERT INTO resource_fences SELECT approval_id,company,provider,account_id,NULL FROM execution_claims");
    // Compare legacy rows independently of the new additive tables.
    for (const { name } of source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'").all()) {
      const read = (db: DatabaseSync) => {
        const stmt = db.prepare(`SELECT * FROM "${String(name)}" ORDER BY rowid`); stmt.setReadBigInts(true);
        return JSON.stringify(stmt.all(), (_k, v) => typeof v === "bigint" ? `${v}n` : v);
      };
      if (read(source) !== read(candidate)) throw new Error("COORDINATOR_MIGRATION_HISTORY_MISMATCH");
    }
    if (!schemaMatches(candidate, V1_SCHEMA + V2_ADDITIONS + HUMAN_SCHEMA) || candidate.prepare("PRAGMA foreign_key_check").all().length || Object.values(candidate.prepare("PRAGMA quick_check").get()!)[0] !== "ok") throw new Error("COORDINATOR_SCHEMA_UNVERIFIED");
    candidate.exec("COMMIT");
    return { backupPath, candidatePath };
  } finally {
    restore?.close(); candidate?.close(); source.close();
    if (existsSync(restorePath)) unlinkSync(restorePath);
    // Retain unique backup and any failed candidate for main inspection, never publish automatically.
  }
}

/** Explicit offline additive human-ingestion candidate. Retains every v2 row,
 * including submissions/fences. Main must stop ALL writers, inspect backup and
 * candidate, then publish; runtime never calls this function. */
export function migrateCoordinatorHumanOffline(sourcePath: string): { backupPath: string; candidatePath: string } {
  if (!path.isAbsolute(sourcePath) || !existsSync(sourcePath) || ["-wal", "-shm", "-journal"].some(s => existsSync(sourcePath + s))) throw new Error("COORDINATOR_OFFLINE_MIGRATION_REQUIRED");
  const backupPath = `${sourcePath}.human-backup-${randomUUID()}`;
  const candidatePath = `${sourcePath}.human-candidate-${randomUUID()}`;
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  let candidate: DatabaseSync | undefined;
  try {
    source.exec("BEGIN");
    if (!schemaMatches(source, V1_SCHEMA + V2_ADDITIONS) || source.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete" || Object.values(source.prepare("PRAGMA quick_check").get()!)[0] !== "ok") throw new Error("COORDINATOR_SCHEMA_UNVERIFIED");
    const original = contents(source);
    copyFileSync(sourcePath, backupPath, constants.COPYFILE_EXCL);
    const backup = new DatabaseSync(backupPath, { readOnly: true });
    try { if (contents(backup) !== original) throw new Error("COORDINATOR_RESTORE_MISMATCH"); } finally { backup.close(); }
    copyFileSync(backupPath, candidatePath, constants.COPYFILE_EXCL);
    candidate = new DatabaseSync(candidatePath);
    if (contents(candidate) !== original) throw new Error("COORDINATOR_RESTORE_MISMATCH");
    candidate.exec("BEGIN IMMEDIATE;" + HUMAN_SCHEMA);
    for (const { name } of source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'").all()) {
      const read = (db: DatabaseSync) => {
        const stmt = db.prepare(`SELECT * FROM "${String(name)}" ORDER BY rowid`); stmt.setReadBigInts(true);
        return JSON.stringify(stmt.all(), (_k,v) => typeof v === "bigint" ? `${v}n` : v);
      };
      if (read(source) !== read(candidate)) throw new Error("COORDINATOR_MIGRATION_HISTORY_MISMATCH");
    }
    if (candidate.prepare("PRAGMA foreign_key_check").all().length || Object.values(candidate.prepare("PRAGMA quick_check").get()!)[0] !== "ok") throw new Error("COORDINATOR_SCHEMA_UNVERIFIED");
    if (!schemaMatches(candidate, V1_SCHEMA + V2_ADDITIONS + HUMAN_SCHEMA)) throw new Error("COORDINATOR_SCHEMA_UNVERIFIED");
    candidate.exec("COMMIT");
    return { backupPath, candidatePath };
  } finally { candidate?.close(); source.close(); }
}

/** OFFLINE opt-in only. All writers stopped; no publication or runtime migration.
 * Exact old human/enrolled schemas only; unique backup and candidate retained. */
export function migrateCoordinatorReconciliationOffline(sourcePath: string): { backupPath: string; candidatePath: string } {
  if (!path.isAbsolute(sourcePath) || !existsSync(sourcePath) || ["-wal", "-shm", "-journal"].some(s => existsSync(sourcePath+s))) throw new Error("COORDINATOR_OFFLINE_MIGRATION_REQUIRED");
  const backupPath = `${sourcePath}.reconciliation-backup-${randomUUID()}`;
  const candidatePath = `${sourcePath}.reconciliation-candidate-${randomUUID()}`;
  const source = new DatabaseSync(sourcePath, { readOnly:true });
  let candidate: DatabaseSync | undefined;
  try {
    source.exec("PRAGMA busy_timeout=1500; BEGIN");
    const base = V1_SCHEMA + V2_ADDITIONS + HUMAN_SCHEMA;
    const ddl = schemaMatches(source, base) ? base : schemaMatches(source, base + ENROLLMENT_SCHEMA) ? base + ENROLLMENT_SCHEMA : null;
    if (!ddl || source.prepare("SELECT version FROM admission_version").get()?.version !== 2 || source.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete" || Object.values(source.prepare("PRAGMA quick_check").get()!)[0] !== "ok") throw new Error("COORDINATOR_SCHEMA_UNVERIFIED");
    const original = contents(source);
    copyFileSync(sourcePath, backupPath, constants.COPYFILE_EXCL);
    const backup = new DatabaseSync(backupPath, { readOnly:true });
    try { if (!schemaMatches(backup,ddl) || contents(backup) !== original || Object.values(backup.prepare("PRAGMA quick_check").get()!)[0] !== "ok") throw new Error("COORDINATOR_RESTORE_MISMATCH"); } finally { backup.close(); }
    copyFileSync(backupPath,candidatePath,constants.COPYFILE_EXCL);
    candidate = new DatabaseSync(candidatePath);
    if (contents(candidate) !== original) throw new Error("COORDINATOR_RESTORE_MISMATCH");
    candidate.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;" + RECONCILIATION_SCHEMA);
    // Compare ALL original tables without incorporating newly added tables.
    for (const {name} of source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'").all()) {
      const read = (db: DatabaseSync) => {
        const q=db.prepare(`SELECT * FROM "${String(name).replaceAll('"','""')}" ORDER BY rowid`); q.setReadBigInts(true);
        return JSON.stringify(q.all(),(_k,v)=>typeof v==='bigint'?`${v}n`:v);
      };
      if (read(source)!==read(candidate)) throw new Error("COORDINATOR_MIGRATION_HISTORY_MISMATCH");
    }
    if (!schemaMatches(candidate,ddl+RECONCILIATION_SCHEMA) || candidate.prepare("PRAGMA foreign_key_check").all().length || Object.values(candidate.prepare("PRAGMA quick_check").get()!)[0] !== "ok") throw new Error("COORDINATOR_SCHEMA_UNVERIFIED");
    candidate.exec("COMMIT");
    return {backupPath,candidatePath};
  } finally { candidate?.close(); source.close(); }
}
