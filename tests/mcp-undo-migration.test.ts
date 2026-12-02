import { it, expect } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { DatabaseSync } from "node:sqlite"
import { ProposalClaims } from "@/lib/mcp/proposal-claims"
it("offline CLI validates backup restoration, preserves claims/quota across restart, refuses repeat and corrupt schema", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "undo-migrate-"))
  const script = path.resolve("scripts/migrate-undo-observations.mjs")
  const file = path.join(dir, "claims.sqlite"), saved = path.join(dir, "backup.sqlite"), restored = path.join(dir, "restore.sqlite")
  try {
    new ProposalClaims(file).close()
    let db = new DatabaseSync(file)
    db.prepare("INSERT INTO proposal_claims VALUES('id','key','hash','token','2026-12-01',1,'unknown',2)").run(); db.close()
    const run = (backup = saved, restore = restored) => spawnSync(process.execPath, [script, file, backup, restore, "--all-writers-stopped"], { encoding: "utf8" })
    expect(run().status).toBe(0)
    for (const f of [file, saved, restored]) {
      db = new DatabaseSync(f); expect(db.prepare("SELECT * FROM proposal_claims").get()).toMatchObject({ proposal_id: "id", status: "unknown", day: "2026-12-01", token: "token" }); expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(f === file ? 2 : 1); db.close()
    }
    const store = new ProposalClaims(file); expect(store.observationReadiness()).toBe("ready"); expect(store.observe("id", "key")?.status).toBe("unknown"); store.close()
    // A v1-only binary's exact schema contract rejects v2, never replays a row.
    db = new DatabaseSync(file); expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).toHaveLength(2); db.close()
    expect(run(path.join(dir, "other.sqlite"), path.join(dir, "other-restore.sqlite")).status).toBe(1)
    db = new DatabaseSync(restored); db.exec("CREATE TABLE custom(x)"); db.close()
    expect(spawnSync(process.execPath, [script, restored, path.join(dir, "bad-backup"), path.join(dir, "bad-restore"), "--all-writers-stopped"]).status).toBe(1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
