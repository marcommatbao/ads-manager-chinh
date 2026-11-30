import type { InboxItem } from "./build"

/** Client-safe provenance only: not execution evidence or a completeness claim. */
export interface InboxSourceObservation {
  source: "search_xray" | "meta_xray"
  collectedAt: string | null
  range: { from: string; to: string } | null
  quality: "unverified" | "partial"
  conversionBasis: "platform_reported_not_business_reconciled"
}
const date = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value

/** Do not retain raw errors/notes, account payloads or build time as source time. */
export function withSourceObservation(items: InboxItem[], source: InboxSourceObservation["source"], input: { collectedAt?: unknown; range?: { from?: unknown; to?: unknown }; errors?: readonly unknown[] }): InboxItem[] {
  const time = typeof input.collectedAt === "string" && Number.isFinite(Date.parse(input.collectedAt)) ? new Date(input.collectedAt).toISOString() : null
  const range = input.range && date(input.range.from) && date(input.range.to) && input.range.from <= input.range.to ? { from: input.range.from, to: input.range.to } : null
  const observation: InboxSourceObservation = {
    source, collectedAt: time, range,
    quality: input.errors?.length || !time || !range ? "partial" : "unverified",
    conversionBasis: "platform_reported_not_business_reconciled",
  }
  return items.map(item => ({ ...item, sourceObservation: { ...observation, range: range ? { ...range } : null } }))
}
