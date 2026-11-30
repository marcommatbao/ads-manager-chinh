import { afterEach, beforeEach, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { planCatchUp, markCatchUpDone, readCatchUpDone } from "../lib/jobs/catchup"
import { SourceLease, SOURCE_JOBS } from "../lib/jobs/source-lease"
let dir: string
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "source-catchup-")); vi.spyOn(process, "cwd").mockReturnValue(dir) })
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }) })
const now = new Date("2026-11-23T03:00:00Z"), due = Date.parse("2026-11-23T02:00:00Z")
const jobs = SOURCE_JOBS.map(id => ({ id, riskLevel: "low" as const, schedulingStatus: "auto" as const,
  cronExpr: "0 2 * * *", endpoint: `/api/cron/${id}`, maxDurationSec: 300 }))
const input = () => ({ jobs, states: new Map(jobs.map(j => [j.id, { enabled: true, lastRunAt: now.toISOString() }])), done: {}, now })
it("plans missing protected occurrences without trusting legacy history or dispatch receipts", () => {
  expect(planCatchUp(input())).toHaveLength(3)
  markCatchUpDone([{ id: "weekly_report", due: new Date(due).toISOString() }])
  expect(readCatchUpDone().weekly_report).toBeUndefined()
  expect(planCatchUp(input())).toHaveLength(3)
})
it("suppresses claimed and completed occurrences across reopened connections, including failed outcomes", () => {
  const db = new SourceLease()
  const token = db.claim("weekly_report", due + 1000, due)!
  expect(db.occurrence("weekly_report", due)).toEqual({ outcome: null, finished: null })
  expect(planCatchUp(input()).map(j => j.id)).not.toContain("weekly_report")
  expect(db.finish("weekly_report", token, "failure", due + 2000)).toBe(true)
  db.close()
  const next = new SourceLease()
  try { expect(next.claim("weekly_report", due + 3000, due)).toBeNull(); expect(next.occurrence("weekly_report", due)?.outcome).toBe("failure") }
  finally { next.close() }
})
it("never claims an uncertain previous writer for a newer scheduled occurrence", () => {
  const db = new SourceLease()
  try {
    const token = db.claim("weekly_report", due + 1000, due)!
    expect(db.finish("weekly_report", token, "success", due + 400000)).toBe(false)
    expect(db.occurrence("weekly_report", due)?.outcome).toBeNull()
    expect(db.claim("weekly_report", due + 86400000, due + 86400000)).toBeNull()
  } finally { db.close() }
})
