// Offline operator tool. No default path: never opens a runtime store accidentally.
import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, chmodSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
// Use the exact reviewed schema literals; never accept arbitrary SQL from arguments.
const source = readFileSync(new URL('../lib/mcp/proposal-claims.ts', import.meta.url), 'utf8')
const schema = name => {
  const value = source.match(new RegExp(`const ${name} = ` + '`([^`]+)`'))?.[1]
  if (!value || !value.startsWith('CREATE TABLE proposal_claim')) throw Error('Schema source unavailable')
  return value
}
const claims = schema('SCHEMA'), observations = schema('OBSERVATIONS_SCHEMA')
function validate(db, version) {
  const tables = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()
  const expected = version === 1 ? [claims] : [claims, observations]
  if (db.prepare('PRAGMA user_version').get().user_version !== version || tables.length !== expected.length || expected.some(sql => !tables.some(t => t.sql === sql)) ||
      db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view') OR (type='index' AND sql IS NOT NULL)").all().length ||
      db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('Unsupported/corrupt schema')
}
export async function migrate(file, backupFile, restoredFile, quiesced) {
  if (!quiesced || ![file, backupFile, restoredFile].every(v => typeof v === 'string' && path.isAbsolute(v)) || !existsSync(file) || existsSync(backupFile) || existsSync(restoredFile)) throw Error('Explicit existing source, new absolute backup/restore paths and quiescence required')
  const previousMask = process.umask(0o077)
  const db = new DatabaseSync(file)
  try {
    validate(db, 1)
    const before = JSON.stringify(db.prepare('SELECT * FROM proposal_claims ORDER BY proposal_id').all())
    await backup(db, backupFile)
    chmodSync(backupFile, 0o600)
    const saved = new DatabaseSync(backupFile, { readOnly: true })
    try { validate(saved, 1); await backup(saved, restoredFile) } finally { saved.close() }
    chmodSync(restoredFile, 0o600)
    const restored = new DatabaseSync(restoredFile, { readOnly: true })
    try {
      validate(restored, 1)
      if (JSON.stringify(restored.prepare('SELECT * FROM proposal_claims ORDER BY proposal_id').all()) !== before) throw Error('Restore mismatch')
    } finally { restored.close() }
    db.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE')
    try {
      validate(db, 1)
      if (JSON.stringify(db.prepare('SELECT * FROM proposal_claims ORDER BY proposal_id').all()) !== before) throw Error('Writers changed source')
      db.exec(observations); db.exec('PRAGMA user_version=2'); validate(db, 2)
      if (JSON.stringify(db.prepare('SELECT * FROM proposal_claims ORDER BY proposal_id').all()) !== before) throw Error('Claims changed')
      db.exec('COMMIT')
    } catch (e) { db.exec('ROLLBACK'); throw e }
  } finally { db.close(); process.umask(previousMask) }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, saved, restored, confirm] = process.argv.slice(2)
  try { await migrate(file, saved, restored, confirm === '--all-writers-stopped'); console.log('Migration complete; backup restoration validated. No claims released.') }
  catch { console.error('Migration blocked or failed. Preserve all files; inspect offline. Do not recreate the database.'); process.exitCode = 1 }
}
