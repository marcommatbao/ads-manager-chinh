import { z } from "zod"
import { DatabaseSync } from "node:sqlite"
import { mkdirSync, existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { randomUUID, createHash } from "node:crypto"
import { decryptFields } from "@/lib/crypto/data-encryption"
import { setByInfra } from "./env-origin"
import { isSafeWebhookUrl } from "./webhook-url"

export interface MonitoringConfig {
  deliveryMode?: "legacy" | "durable"; updatedBy?: string; updatedAt?: string
  version: number; monitoringEnabled: boolean; outboundEnabled: boolean; appOrigin: string
  destinationRevision: string; destinationConnected: boolean; approvedCompanies: string[]
  quietStart: number; quietEnd: number; cooldownMinutes: number
}
interface Stored extends MonitoringConfig { destinationHash: string }
const fields = {
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  monitoringEnabled: z.boolean(), outboundEnabled: z.boolean(),
  appOrigin: z.string().max(2048).refine(v => v === "" || safeAppOrigin(v)),
  destinationRevision: z.string().uuid(), destinationConnected: z.boolean(),
  approvedCompanies: z.array(z.enum(["MBC", "MBI"])).max(2).refine(v => new Set(v).size === v.length),
  quietStart: z.number().int().min(0).max(23), quietEnd: z.number().int().min(0).max(23),
  cooldownMinutes: z.number().int().min(1).max(10080),
  deliveryMode: z.enum(["legacy", "durable"]).optional(),
  updatedBy: z.string().min(1).max(200).optional(), updatedAt: z.iso.datetime().optional(),
}
const clientSchema = z.strictObject(fields)
const storedSchema = z.strictObject({ ...fields, destinationHash: z.string().regex(/^[a-f0-9]{64}$/) })
const digest = (s: string) => createHash("sha256").update(s).digest("hex")
export function adsDestination(root = process.cwd()): string {
  let saved = ""
  const file = path.join(root, "data/teams-webhooks-settings.json")
  if (existsSync(file)) {
    const raw = JSON.parse(readFileSync(file, "utf8"))
    saved = decryptFields(raw, ["ads"]).ads || ""
  }
  return (setByInfra("TEAMS_WEBHOOK_ADS") ? process.env.TEAMS_WEBHOOK_ADS : saved || process.env.TEAMS_WEBHOOK_ADS || "")!.trim()
}
export function safeAppOrigin(raw: string): boolean {
  try { const u = new URL(raw); return isSafeWebhookUrl(raw) && u.origin === raw && !u.hash } catch { return false }
}
/** SQLite serializes updates across workers; no credentials are copied out of the encrypted Teams store. */
export class MonitoringSettings {
  private db: DatabaseSync
  constructor(root = process.cwd(), private destination = () => adsDestination(root)) {
    mkdirSync(path.join(root, "data"), { recursive: true })
    this.db = new DatabaseSync(path.join(root, "data/report-monitoring.sqlite"))
    try { this.db.exec("PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL)") } catch { this.db.close(); throw new Error("CONFIG_UNAVAILABLE") }
  }
  close() { this.db.close() }
  private current(): Stored {
    const row = this.db.prepare("SELECT value FROM config WHERE id=1").get() as { value: string } | undefined
    const url = this.destination()
    const hash = digest(url)
    let persisted: Stored | undefined
    if (row) {
      try { persisted = storedSchema.parse(JSON.parse(row.value)) } catch { throw new Error("CONFIG_UNAVAILABLE") }
    }
    const c: Stored = persisted ?? { deliveryMode: "legacy", version: 0, monitoringEnabled: false, outboundEnabled: false, appOrigin: "", destinationRevision: randomUUID(), destinationConnected: false, approvedCompanies: [], quietStart: 22, quietEnd: 7, cooldownMinutes: 60, destinationHash: hash }
    if (c.destinationHash !== hash) {
      c.version++; c.destinationRevision = randomUUID(); c.destinationHash = hash
      c.approvedCompanies = []; c.outboundEnabled = false
    }
    c.destinationConnected = !!url && isSafeWebhookUrl(url) && !new URL(url).hash
    this.db.prepare("INSERT INTO config VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value").run(JSON.stringify(c))
    return c
  }
  private public(c: Stored): MonitoringConfig {
    return { deliveryMode: c.deliveryMode, updatedBy: c.updatedBy, updatedAt: c.updatedAt, version: c.version,
      monitoringEnabled: c.monitoringEnabled, outboundEnabled: c.outboundEnabled, appOrigin: c.appOrigin,
      destinationRevision: c.destinationRevision, destinationConnected: c.destinationConnected,
      approvedCompanies: [...c.approvedCompanies], quietStart: c.quietStart, quietEnd: c.quietEnd, cooldownMinutes: c.cooldownMinutes };
  }
  read(): MonitoringConfig {
    this.db.exec("BEGIN IMMEDIATE")
    try { const c = this.current(); this.db.exec("COMMIT"); return this.public(c) } catch (e) { this.db.exec("ROLLBACK"); throw e }
  }
  update(body: Record<string, unknown>, actor = "system"): MonitoringConfig {
    if (!clientSchema.safeParse(body).success || !actor || actor.length > 200) throw new Error("CONFIG_INVALID")
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const c = this.current()
      // Persist drift invalidation even when the caller holds an obsolete version.
      if (body.version !== c.version || body.destinationRevision !== c.destinationRevision) {
        this.db.exec("COMMIT"); throw new Error("CONFIG_CONFLICT")
      }
      if (typeof body.monitoringEnabled !== "boolean" || typeof body.outboundEnabled !== "boolean" || typeof body.appOrigin !== "string" || (body.appOrigin !== "" && !safeAppOrigin(body.appOrigin)) || ![body.quietStart, body.quietEnd].every(h => Number.isInteger(h) && Number(h) >= 0 && Number(h) <= 23) || !Number.isInteger(body.cooldownMinutes) || Number(body.cooldownMinutes) < 1 || Number(body.cooldownMinutes) > 10080) throw new Error("CONFIG_INVALID")
      const approved = Array.isArray(body.approvedCompanies) && [...body.approvedCompanies].sort().join(",") === "MBC,MBI"
      if (body.outboundEnabled && (!body.monitoringEnabled || !c.destinationConnected || !approved || !safeAppOrigin(body.appOrigin))) throw new Error("DESTINATION_APPROVAL_REQUIRED")
      const next: Stored = { ...c, deliveryMode: body.deliveryMode === "durable" ? "durable" : "legacy", updatedBy: actor, updatedAt: new Date().toISOString(), version: c.version + 1, monitoringEnabled: body.monitoringEnabled, outboundEnabled: body.outboundEnabled, appOrigin: body.appOrigin, approvedCompanies: approved ? ["MBC", "MBI"] : [], quietStart: Number(body.quietStart), quietEnd: Number(body.quietEnd), cooldownMinutes: Number(body.cooldownMinutes) }
      this.db.prepare("UPDATE config SET value=? WHERE id=1").run(JSON.stringify(next))
      this.db.exec("COMMIT"); return this.public(next)
    } catch (e) { try { this.db.exec("ROLLBACK") } catch { /* conflict already committed drift invalidation */ } throw e }
  }
}
export function readMonitoringConfig(): MonitoringConfig { const s = new MonitoringSettings(); try { return s.read() } finally { s.close() } }
export function monitoringQuiet(c: MonitoringConfig, now: number): boolean {
  const hour = new Date(now + 7 * 3600000).getUTCHours()
  return c.quietStart === c.quietEnd ? false : c.quietStart < c.quietEnd ? hour >= c.quietStart && hour < c.quietEnd : hour >= c.quietStart || hour < c.quietEnd
}
