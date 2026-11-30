# Search keyword discovery — first R2 read-only slice

> Historical first-slice notes below. Current completion work supersedes the original client-only export/no-session/shared-negative statements: see [R2 persistence](R2-PERSISTENCE.md), [completion gates](COMPLETION-GATES.md), and implementation log. Server sessions/revisions/history/cache and server-selected CSV are now implemented; scoped shared/account-negative reads were added with caps/failure metadata, but live provider contract remains unverified. No whole-roadmap or deployment completion is implied.

Implementation prepared 2026-11-28. Worker did not run verification; **main subsequently ran focused tests, integrated typecheck/lint, production build and fixture browser form/error checks**. Exact results and limitations are recorded in [ADSCOMMAND-IMPLEMENTATION-LOG.md](ADSCOMMAND-IMPLEMENTATION-LOG.md). No live provider verification or deployment. This is a focused subset of `KEYWORD-DISCOVERY-TECHNICAL-PLAN.md` and R2 in `ADSCOMMAND-GITHUB-UPGRADE-PLAN.md`, not completion of either roadmap.

## Implemented

Search workspace → Search terms tab → discovery panel → `POST /api/google/keyword-discovery` → authorized customer/target context → scoped inventory/observed terms/campaign negatives → context-aware Planner → deterministic candidate classifications → selected-row CSV downloaded from the response snapshot. No LLM, new connector, UI library, durable session or provider mutation. Existing Search terms actions and legacy Planner callers remain unchanged.

Input: explicit case-sensitive registered company, campaign and target ad group numeric string IDs (1–20 digits, never converted to Number), real `from`/`to` dates, nonfuture end, inclusive maximum 90 days, 0–20 seeds (1–80 characters each). Extra fields rejected. Payload capped at 8 KiB while streaming, not just through Content-Length. Oversized user seeds rejected, not truncated. Duplicate user seeds deduplicated conservatively; available slots can use existing positive keyword seeds up to 20. Requested/processed seed counts refer to that deduplicated combined Planner input. Existing seeds outside those 20 remain visible in inventory/candidates, not falsely called processed.

Authorization uses current session, company registry, canonical `canAccessCompany` and module/route capability helpers. ALL is expanded locally **after** the canonical role/company intersection, avoiding the known legacy tenant-helper ALL mismatch without changing global semantics. Company→tenant mapping is required. Registered module ownership/disable/role rules for `/google-search` apply; the route currently falls back to legacy route permissions if no owning module exists. An administrator is not exempt from module denial. Password-change-required sessions are denied. No legacy `pickCompany` fallback. Customer is resolved only by the current connector. A context query verifies returned customer, campaign, ad group, nonremoved parents and Search channel before collectors or Planner are used. Responses never serialize the customer object, credentials, headers, connection fingerprints or raw exceptions.

Reuses the current connector/customer and Search/Xray GAQL field/query patterns and enum interpretation. Does not call account-wide legacy search-term suggestions (they discard paused/match/scope details) or `searchXray` (which performs additional unrelated reads). Existing `measureKeywords` is deliberately unchanged: it has VI/Vietnam and VND compatibility assumptions unsuitable for this slice. The new Planner adapter uses the same SDK/customer, campaign location/language/network, and customer currency; bids retain fractional account units. Missing metrics stay null, explicit zero stays zero. Historical estimates never become observed performance or conversions. Generic Google conversions are not paid orders. No candidate ranking promises or summed unique demand.

Inventory includes enabled and paused positive/negative ad-group criteria with text, match, status and target. Only identical NFC/case/whitespace-normalized text **and EXACT match in the selected group** counts as already/paused present. Accents, punctuation and compatibility Unicode forms are not collapsed. Existing PHRASE/BROAD does not establish semantic coverage. Exact literal negative collisions are marked; PHRASE/BROAD negatives always require manual review. Candidates preserve sources, nullable observed clicks/conversions/cost, historical volume/competition/bids and close variants. Duplicate observed query rows retain the first observation and a warning rather than multiplying conversions.

UI uses current i18n, Button, Lucide and design tokens, with campaign chooser, server-scoped Search ad-group picker (explicit selection, server-verified again at POST), optional seeds, loading, no permission, input/target/provider/quota errors, empty, partial, evidence and CSV selection states. Scope/input changes clear results and selection; outdated in-flight results are ignored. No apply/validate/approval controls in discovery. New VI/EN wording is marked pending BA review. Existing legacy write controls elsewhere in SearchTermsTab are unaffected.

CSV exports only selected rows of the client-held response snapshot, including exact scope, range, read time, currency/timezone, sources, metrics, quality/reasons and limitations. Unknown metrics are blank, not zero. Every cell is quoted, quotes doubled, CRLF rows, UTF-8 BOM; formula-leading cells (including whitespace/control/BOM prefixes) receive an apostrophe. No aggregate volume row. This local snapshot is not a signed/durable server revision and cannot authorize writes.

## Provider bounds and limitations

One active keyword read/account/process, at most three starts/minute/account/process, shared by target-list GET and discovery POST. Failed context reads also count. A normal picker + discovery uses two starts. No distributed quota/coalescing guarantee; multiple instances each have their own admission state. Account binding is resolved per request; no session/cache binding persists. Inactive quota entries expire lazily.

At most six explicit SDK read calls/request: target context, targeting, target inventory, observed queries, campaign negatives, Planner. Each call sets timeout 15 seconds, retry null, autoPaginate false. No background job or deferred retry. Inventory/terms/negatives use GAQL LIMIT 501 and retain 500 with cap warning; targeting LIMIT 101 and retains 100; unexpected query pagination fails that source closed. Planner requests page_size 100 and retains at most 100; further pages are not fetched. This bounds application submissions, not token-service requests/SDK transport internals or a distributed provider-wide quota.

**SDK-specific boundary:** `provider.ts` narrowly accesses the current customer's runtime `loadService`/`callHeaders` to pass GAX call options, because convenience `keywordPlanIdeas.generateKeywordIdeas` does not expose options and auto-pages. Uses existing SDK request constructors and same customer's auth, including gateway. No prototype changes, shared default/hook changes or token extraction. This protected-runtime bridge needs the included adapter contract test and live read smoke on the installed SDK before release; upgrading SDK requires revalidation. Timeout is enforced at GAX RPC level; connector/token acquisition may have its own behavior outside that deadline. `maxDuration=120` is a platform hint, not a durable cancellation/checkpoint system.

Planner is skipped with an explicit unavailable reason if targeting retrieval is partial, currency is missing, locations are empty or exceed ten, language count differs from one, location exclusions exist, or network is unsupported/unknown. No silent global/VI/VND substitution. Planner geography is an approximation: presence/interest and other campaign settings are not reproduced; this is always flagged. Sources carry independent quality/readAt/reasons. Planner remains partial even for one returned page; underlying provider contract/live support is unverified.

Shared/account-level negatives are **not collected or claimed complete**. Campaign and available ad-group negatives are collected; missing inventory warns ad-group negatives are incomplete. Broad/phrase matching semantics are deferred. Observed queries always mark privacy-filtered partial, even with zero returned rows. Consequently the snapshot normally has partial=true; useful data may still be reviewed/exported. Missing/error sources do not establish absence of inventory or demand. Explicit existing exact inventory matches are positive evidence even if the remaining inventory is partial.

## Deferred

Durable sessions/revisions/history, selection persistence, signed/server snapshot export, cache/TTL/connection-revision binding, checkpoints/resume, distributed quota/deadline/coalescing, manual refresh job, retries, XLSX, service profile/objective-fit scoring, full Search diagnosis, complete shared/account negative collection/semantic conflict detection, PMax review, automated or supervised writes, approval/claim/readback/undo. No migrations, jobs, cron, session endpoints or placeholder implementations were added. Full UI keyboard/responsive/accessibility verification and live provider smoke remain outstanding.

## Files

New: `types/keyword-discovery.ts`; `lib/keyword-discovery/{schema,access,provider,context,collect,planner,plan,service,export}.ts`; `app/api/google/keyword-discovery/route.ts`; `components/search/KeywordDiscoveryPanel.tsx`; `tests/keyword-discovery-{access,context,collect,planner,plan,provider,route,service,export}.test.ts` and `tests/keyword-discovery-fixtures.ts`; this document.

Modified: `components/search/SearchTermsTab.tsx`; `lib/i18n/messages/{vi,en}/google.ts`. No edits to credential/settings/client files, the parallel worker's inventory/log documents, or existing planner/controls/write routes.

## Required verification — main owns execution

Not run by worker, per main's execution assignment. Main verification results are recorded in `ADSCOMMAND-IMPLEMENTATION-LOG.md`. These commands are verification instructions, **not by themselves passing results**:

```sh
npx vitest run tests/keyword-discovery-*.test.ts
npx tsc --noEmit --incremental false
npx eslint app/api/google/keyword-discovery/route.ts lib/keyword-discovery components/search/KeywordDiscoveryPanel.tsx components/search/SearchTermsTab.tsx types/keyword-discovery.ts tests/keyword-discovery-*.ts
node scripts/check-gaql-dates.mjs
```

Included fixture tests cover role/company intersections, module denial, bad inputs/large IDs, channel/account/parent denial, null vs zero, capped/failed sources, paused/exact/negative classification, conservative identity, source provenance, duplicate observations, selected-only snapshot CSV escaping/injection, safe API errors and RPC bounds/read-only adapter surface. No tests use live credentials. Main must run and fix any failures; no pass claim is made. Browser UI tests were not added (no browser harness installed/started); manually verify loading/empty/error/no-permission/partial, keyboard labels/focus, selection reset and export at 375/768/1280 px. Validate actual SDK response enum/field shapes, permissions and gateway Planner using authorized read-only fixtures/live smoke separately; absence of runtime evidence remains a release concern.

## Activation / rollback

Code integration makes the panel available under Search terms when this change is incorporated into the app; no feature flag, environment/config change or deployment was performed. API itself enforces authorization regardless of UI. Before any release, main must pass the checks above and obtain actual read-only provider evidence. Provider credentials must already be configured through existing settings.

Rollback: remove the SearchTermsTab panel import/render to hide the entry; remove/disable the new route as well to stop direct requests, and remove these new modules/i18n keys if desired. No advertising, DB state, durable sessions or migrations need reversal. Do not revert unrelated working-tree changes. UI removal alone does not disable the API. Legacy writes are outside this slice and remain subject to the separate capability inventory/gates.


## R2 target picker follow-up — 2026-11-28

Implemented `GET /api/google/keyword-discovery/targets` with strict duplicate/unknown query rejection, session/password/company/module guards, server connector resolution, Search parent verification and scoped ENABLED/PAUSED ad groups. Two bounded read calls maximum; LIMIT 501 retains 500 and emits cap/partial/source timestamps. Picker and discovery share the original one-active/three-starts-per-minute account gate; failures count, with no additional picker allowance. No cache, pagination, retries or provider writes.

UI replaces manual target entry with an explicit select, automatic campaign-scoped loading, abort/ignore stale responses, empty/error/forbidden/quota/partial feedback and checkedAt. Campaign/company changes clear target/results/selection; POST membership verification remains unchanged. VI/EN wording remains proposed pending BA review. See [R2-TARGET-PICKER.md](R2-TARGET-PICKER.md) for verification and limitations. Implementation log intentionally untouched.

Follow-up local verification: 34 keyword-discovery tests / 11 files passed; TypeScript noEmit, focused ESLint and GAQL date check passed. No build or live browser/provider verification for this follow-up.
