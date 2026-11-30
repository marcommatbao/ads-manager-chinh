# R5 — Creative/landing acceptance register

Ngày 28/11/2026. Trạng thái: một phần triển khai, không phải toàn R5 hoàn tất.

## Hiện có, phải reuse

- Brief builder, Business Profile/product catalog, deterministic compliance/creative limits.
- Brief immutable revision/history, explicit human review bound to revision/hash; edit invalidates review.
- Existing preflight and generation bridge; draft/review is not provider approval or publication.

## Patch main trong đợt completion

`lib/creative-brief/destination-evidence.ts` + builder integration: evaluate company-specific configured domain rather than hardcoded all-company suffix list. Require HTTPS, no credentials/custom port; match exact host or dot-subdomain, reject misleading suffix and cross-company host. An approved host or product token in URL does NOT establish message/offer/CTA/content alignment; return unknown until content reviewed. No fetch/crawler/SEO score added.

Tests: `tests/creative-destination-evidence.test.ts` plus existing review/review-UI suites, **27 PASS / 0 failed** in main run; focused lint PASS. Source fixtures only, no real destination requests. Recheck full regression after integrating remaining slices.

## Deferred / gates

- Actual landing content evidence with structured not_checked and review needs a consumer/API/UI, not a helper alone.
- No remote design API/Sivi integration, asset uploads or generated quality claim.
- Experiments require defined primary metric, baseline, sample/window, assignment and confounders; legacy A/B pages are not proof full P8 registry acceptance.
- R5 is optional after core R0–R4 per plan, but user now asks completing all R before deploy; do not mark full R5 or release gate complete based solely on this patch.

Rollback: revert only destination-evidence import/call and new helper after review; preserve brief histories/reviews, no provider compensation or data reset needed. Existing saved briefs retain their recorded historical output; regeneration produces new evidence and must be reviewed anew.
