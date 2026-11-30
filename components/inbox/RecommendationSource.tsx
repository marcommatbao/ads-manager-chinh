import type { InboxSourceObservation } from "@/lib/inbox/source-observation"
import type { TFunction } from "@/lib/i18n/translate"

export function RecommendationSource({ observation, t }: { observation: InboxSourceObservation; t: TFunction }) {
  return <details className="rounded-lg border border-border bg-muted/30 p-2 text-xs text-muted-foreground">
    <summary className="cursor-pointer font-medium text-foreground focus-visible:outline-2">{t("overview.sourceObservation.title")}</summary>
    <div className="mt-2 space-y-1">
      <p>{t(observation.source === "search_xray" ? "overview.sourceObservation.search_xray" : "overview.sourceObservation.meta_xray")}</p>
      <p>{t("overview.sourceObservation.collectedAt")}: {observation.collectedAt ? <time dateTime={observation.collectedAt}>{observation.collectedAt}</time> : t("overview.sourceObservation.unknown")}</p>
      <p>{t("overview.sourceObservation.range")}: {observation.range ? `${observation.range.from} → ${observation.range.to}` : t("overview.sourceObservation.unknown")}</p>
      <p>{t(observation.quality === "partial" ? "overview.sourceObservation.partial" : "overview.sourceObservation.unverified")}</p>
      <p>{t("overview.sourceObservation.basis")}</p>
    </div>
  </details>
}
