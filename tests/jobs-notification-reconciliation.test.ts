import { afterEach, beforeEach, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { DeliveryLedger, deliveryHash } from "../lib/jobs/delivery-ledger"
import { NotificationReconciliation, reconciliationSchema } from "../lib/jobs/notification-reconciliation"
let dir: string, file: string
const scope = deliveryHash("weekly_report:MBC,MBI"), destination = deliveryHash("test destination")
const revision = "11111111-1111-4111-8111-111111111111"
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "reconciliation-")); file = path.join(dir, "delivery.sqlite") })
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })
function uncertain() {
  const ledger = new DeliveryLedger(file)
  const id = ledger.enqueue({ key: deliveryHash("week"), scope, destination, scheduledAt: 0 })
  const token = ledger.claim(id, scope, 1000)!
  ledger.finish(id, token, "uncertain", 1001); ledger.close()
  return id
}
it("records immutable human claims with actor/revision, preserves uncertainty and forbids replay/resend", () => {
  const id = uncertain(), store = new NotificationReconciliation(destination, file)
  try {
    const row = store.list(1002)[0]
    const input = { id, expectedRevision: 0, snapshot: row.snapshot, destinationRevision: revision,
      conclusion: "human_confirmed_not_delivered" as const, evidenceReference: "INC-123" }
    expect(store.record(input, "operator-1", 1003)).toMatchObject({ revision: 1, resendAllowed: false })
    expect(() => store.record(input, "operator-2", 1004)).toThrow("RECONCILIATION_CONFLICT")
    store.record({ ...input, expectedRevision: 1, conclusion: "human_confirmed_delivered", evidenceReference: "INC-124" }, "operator-2", 1005)
    expect(store.list(1006)[0].audit).toMatchObject([
      { revision: 1, actor: "operator-1", evidenceReference: "INC-123" }, { revision: 2, actor: "operator-2", evidenceReference: "INC-124" },
    ])
    const ledger = new DeliveryLedger(file)
    try { expect(ledger.get(id, scope)?.status).toBe("uncertain"); expect(ledger.claim(id, scope, 10000)).toBeNull() } finally { ledger.close() }
    const db = new DatabaseSync(file)
    try { expect(() => db.exec("DELETE FROM notification_reconciliation")).toThrow(); expect(() => db.exec("UPDATE notification_reconciliation SET actor='changed'")).toThrow() } finally { db.close() }
  } finally { store.close() }
})
it("does not expose destination fingerprints and cannot cross destination or company scope", () => {
  const id = uncertain(), other = new NotificationReconciliation(deliveryHash("other"), file)
  try {
    expect(other.list()).toEqual([])
    expect(() => other.record({ id, expectedRevision: 0, snapshot: deliveryHash("x"), destinationRevision: revision,
      conclusion: "human_confirmed_delivered", evidenceReference: "INC-123" }, "operator")).toThrow("RECONCILIATION_NOT_FOUND")
  } finally { other.close() }
  const store = new NotificationReconciliation(destination, file)
  try { const view = JSON.stringify(store.list()); expect(view).not.toContain(destination); expect(view).not.toContain('"token"'); expect(view).not.toContain('"scope"') } finally { store.close() }
})
it("requires bounded evidence IDs, strict fields, and a current row snapshot", () => {
  const id = uncertain(), store = new NotificationReconciliation(destination, file)
  try {
    const input = { id, expectedRevision: 0, snapshot: store.list()[0].snapshot, destinationRevision: revision,
      conclusion: "human_confirmed_delivered" as const, evidenceReference: "INC-123" }
    expect(reconciliationSchema.safeParse({ ...input, evidenceReference: "https://secret.example/key" }).success).toBe(false)
    expect(reconciliationSchema.safeParse({ ...input, unlock: true }).success).toBe(false)
    expect(reconciliationSchema.safeParse({ ...input, evidenceReference: "" }).success).toBe(false)
    expect(() => store.record({ ...input, snapshot: deliveryHash("injected") }, "operator")).toThrow("RECONCILIATION_CONFLICT")
  } finally { store.close() }
})
it("records expired sending as a human report without recovering or reclaiming the sender", () => {
  const ledger = new DeliveryLedger(file)
  const id = ledger.enqueue({ key: deliveryHash("late"), scope, destination, scheduledAt: 0 })
  const token = ledger.claim(id, scope, 1000)!
  const store = new NotificationReconciliation(destination, file)
  try {
    const row = store.list(62000)[0]; expect(row.status).toBe("uncertain")
    store.record({ id, expectedRevision: 0, snapshot: row.snapshot, destinationRevision: revision,
      conclusion: "human_confirmed_delivered", evidenceReference: "INC-123" }, "operator", 62000)
    expect(ledger.get(id, scope)?.status).toBe("sending")
    ledger.finish(id, token, "delivered", 62001)
    expect(ledger.get(id, scope)?.status).toBe("uncertain")
    expect(store.list(62002)[0].audit).toHaveLength(1)
  } finally { store.close(); ledger.close() }
})
