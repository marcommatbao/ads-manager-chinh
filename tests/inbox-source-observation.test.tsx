import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { withSourceObservation } from "@/lib/inbox/source-observation"
import type { InboxItem } from "@/lib/inbox/build"
import { RecommendationSource } from "@/components/inbox/RecommendationSource"
import { makeT } from "@/lib/i18n/translate"

const item: InboxItem = { key: "MBC:search:test", company: "MBC", source: "search", kind: 3, title: "fixture", why: "fixture", money: 0, moneyLabel: null, href: "/google-search", hrefLabel: "fixture", campaignIds: ["123"] }
const input = { collectedAt: "2026-11-28T01:00:00Z", range: { from: "2026-11-01", to: "2026-11-27" }, errors: [] }
it("keeps actual source time and period, not build time or a completeness claim", () => {
  const [out] = withSourceObservation([item], "search_xray", input)
  expect(out.sourceObservation).toEqual({ source: "search_xray", collectedAt: "2026-11-28T01:00:00.000Z", range: input.range, quality: "unverified", conversionBasis: "platform_reported_not_business_reconciled" })
  expect(out.money).toBe(0)
  expect(item.sourceObservation).toBeUndefined()
})
it("preserves partial without serializing raw provider errors", () => {
  const [out] = withSourceObservation([item], "meta_xray", { ...input, errors: ["PRIVATE token account"] })
  expect(out.sourceObservation?.quality).toBe("partial")
  expect(JSON.stringify(out)).not.toContain("PRIVATE")
})
it.each([
  {}, { collectedAt: "invalid", range: input.range },
  { ...input, range: { from: "2026-02-30", to: "2026-03-01" } },
  { ...input, range: { from: "2026-11-28", to: "2026-11-01" } },
])("does not invent missing/invalid source observation fields: %j", source => {
  const [out] = withSourceObservation([item], "search_xray", source)
  expect(out.sourceObservation?.quality).toBe("partial")
  if (!("collectedAt" in source) || source.collectedAt === "invalid") expect(out.sourceObservation?.collectedAt).toBeNull()
  if (!("range" in source) || source.range?.from !== input.range.from) expect(out.sourceObservation?.range).toBeNull()
})
it("creates independent metadata for each row and retains missing money", () => {
  const rows = withSourceObservation([item, { ...item, key: "MBC:search:second", money: null }], "search_xray", input)
  rows[0].sourceObservation!.range!.from = "2020-01-01"
  expect(rows[1].sourceObservation!.range!.from).toBe(input.range.from)
  expect(rows[1].money).toBeNull()
})
it("legacy snapshots without provenance remain unchanged and do not invent time", () => {
  expect(JSON.parse(JSON.stringify(item)).sourceObservation).toBeUndefined()
})
it.each(["vi", "en"] as const)("renders read-only source disclosure with explicit limitations (%s)", locale => {
  const observation = withSourceObservation([item], "meta_xray", input)[0].sourceObservation!
  const t = makeT(locale)
  const html = renderToStaticMarkup(<RecommendationSource observation={observation} t={t} />)
  expect(html).toContain(t("overview.sourceObservation.unverified"))
  expect(html).toContain(t("overview.sourceObservation.basis"))
  expect(html).toContain('dateTime="2026-11-28T01:00:00.000Z"')
  expect(html).not.toMatch(/<button|PRIVATE/)
})
