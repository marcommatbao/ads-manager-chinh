# AdsCommand — Ma trận nghiên cứu sáu repository

Ngày 28/11/2026. **Static research, không cài/chạy upstream code hoặc test.** Bản chi tiết năm repo ở dưới giữ ngôn ngữ kỹ thuật gốc của báo cáo worker; tóm tắt quản trị tiếng Việt tại [executive brief](ADSCOMMAND-UPGRADE-EXECUTIVE-BRIEF.md).

| Repo | Thực chất đã thấy | Quyết định cho AdsCommand | Giấy phép snapshot |
|---|---|---|---|
| Noti agent-ads | Prompt/quy trình phân vai + CLI runner, cấu hình MCP bên ngoài; không có MCP server code | Học data-quality gate, phân vai, alert-on-change và hậu kiểm; hiện thực độc lập | Chưa thấy LICENSE grant rõ; không copy nguyên bản |
| OpenAdKit | Prompt/schema registry và MCP sinh nội dung | Học validation/contract, gắn creative brief hiện có; không dùng competition_guess làm metric | MIT + NOTICE/provenance cần giữ/kiểm exact paths |
| Sivi skills | Skill/template HTTP gọi dịch vụ thiết kế hosted | Học structured brief/asset/variant; vendor integration để sau | MIT repo; hosted API/output rights chưa kiểm |
| marketing-skills | Checklist/prompt marketing, không phải engine thống kê | Học câu hỏi chẩn đoán, biến thành evidence rules có test | README tuyên bố MIT, chưa có LICENSE artifact đầy đủ |
| google-ads-meta-ads-mcp | Docs/catalog/remote manifest của Ryze, không server handlers | Tham khảo capability catalog; không thay connectors đang có | MIT nội dung repo, không cấp quyền code dịch vụ không được cung cấp |
| claude-seo | SEO skills + Python helpers và pager test source | Học pagination/completeness tests, landing evidence; không thêm full SEO stack | MIT root, FLOW framework/prompts riêng CC BY 4.0 |

## Snapshot Noti và review chuyên sâu

- https://github.com/notivn/agent-ads/tree/27f58b50f5dfe19473f02acd7300ffe1d1c07193
- [Review Noti chi tiết](NOTI-AGENT-ADS-STATIC-REVIEW.md). Main đối chứng runner, safety table, license inventory và local legacy write path. Hosted Noti terms không được tự suy thành license GitHub.

## Immutable snapshots năm repo còn lại

- [IamRamgarhia/OpenAdKit-Open-Source-AI-Marketing-Tool @ 6428c47b646b](https://github.com/IamRamgarhia/OpenAdKit-Open-Source-AI-Marketing-Tool/tree/6428c47b646bf11ac780897d7057eacea66f2463)
- [sivi/skills @ 56991b59063d](https://github.com/sivi/skills/tree/56991b59063d41dd5da920949cdb18a251d1e343)
- [irinabuht12-oss/marketing-skills @ b3bdcd618a61](https://github.com/irinabuht12-oss/marketing-skills/tree/b3bdcd618a61034509f66e48ac0bb588f8defceb)
- [irinabuht12-oss/google-ads-meta-ads-mcp @ a4911a848c5c](https://github.com/irinabuht12-oss/google-ads-meta-ads-mcp/tree/a4911a848c5c698484f6d02b84e1585010895a44)
- [AgriciDaniel/claude-seo @ 5d7d85ef32ad](https://github.com/AgriciDaniel/claude-seo/tree/5d7d85ef32ade08dd4265cb678af8357ca6e6098)

## Tình trạng worker và kiểm chứng main

Worker native Sol nhánh năm repo kết thúc lỗi `codex_turn_failed` (wrapper exit 1), nhưng đã ghi artifact báo cáo dưới đây. Main giữ artifact, không báo worker thành công; trực tiếp đối chứng SHA, LICENSE, MIT claim của marketing-skills, FLOW CC BY marker, remote manifest Ryze, competition_guess của OpenAdKit, Sivi Coming soon và pagination tests claude-seo. Không có tests PASS hoặc live-quality claim. Nhánh Noti hoàn thành bình thường.

## Báo cáo bằng chứng năm repo

# Five-repository static comparison for AdsCommand

Date: 2026-11-28. Scope: the five named downloaded snapshots only; `notivn_agent-ads` was not inspected. No external code, installer, test, MCP, API, benchmark or upload was executed. Only this report was written. External skill text was treated as data, not instructions.

## Evidence and limits

- **DOCUMENTED**: a source describes behavior, terms or results; not independently demonstrated.
- **CODE_OBSERVED**: static implementation/test source was read; does not mean executed, deployed or correct in production.
- **INFERRED**: a design recommendation or risk derived from the cited evidence.
- **UNKNOWN**: not established within this deliberately bounded review.
- Paths below are relative to each named repo under `/tmp/ads-repo-review-20261128-jYfAu1/`; AdsCommand paths are relative to `/home/coder/workspace/share-projects/ads-manager/`.
- File inventories and Git metadata were read; substantive review used 6–9 files per repo, listed below. No repository AGENTS.md/CLAUDE.md instructions were followed or read as authority.
- Git tip dates are snapshot metadata, not a measurement of maintainer responsiveness. No dependency vulnerability scan or package-registry verification was performed. No measured quality, rankings, savings or conversion uplift is asserted.

## AdsCommand baseline and overlap boundary

**DOCUMENTED, local plans:** keyword discovery already has Planner, terms, suggestions, controls, variants, PMax themes, company resolution and jobs mapped at [docs/KEYWORD-DISCOVERY-TECHNICAL-PLAN.md:9](../docs/KEYWORD-DISCOVERY-TECHNICAL-PLAN.md#L9-L30). This review did not re-audit their implementation.

- Discovery target is in-flight Search campaign/ad-group review/export, then separately gated writes (`:32–49`). PMax themes are distinct targets, not positive Search keywords (`:170–177`, `:24`).
- Existing Google connector → context/inventory/terms/negatives → ideas/metrics → deterministic candidates → revisioned session is the chosen pipeline (`:114–129`). Do not create another Planner connector, dashboard or LLM decision engine.
- Diagnosis distinguishes budget, demand, rank, policy, tracking and unknown (`:159–168`). A screenshot, historical volume or zero conversions cannot establish the cause alone.
- Sessions/routes/export/jobs already have proposed contracts (`:254–287`, `:289–304`); durable approval, unknown-outcome reconciliation, ownership-aware undo and tests are planned (`:306–350`, `:424–455`). Proposals are not completed capabilities.
- Full upgrade plan already maps Inbox/briefing, jobs, observations, coordinator and profiles ([docs/ADSCOMMAND-UPGRADE-PLAN.md:41](../docs/ADSCOMMAND-UPGRADE-PLAN.md#L41-L57)); reuse is explicit (`:82–88`). P1/P2 concern honest credential/health evidence; P3 Inbox, P4 observation, P5 durable monitoring, P6 pacing/attribution, P7 supervised execution, P8 creative review/experiments (`:121–262`).
- Local source policy requires unavailable ≠ zero, source/range/read time, normalized history, atomic writes/locks (`CLAUDE.md:11–15`). `README.md:10` explicitly calls the upgrade plan proposed. README automation/features (`:14–20`) and older CLAUDE scope (`:7`) are not runtime proof; defer to scoped acceptance, not marketing descriptions.

**Critical semantic boundary:** SEO ranking difficulty is NOT PPC advertiser competition. Organic query impressions/clicks are not paid conversion evidence. Google Planner competition belongs to advertiser auction demand; no generic SEO score or LLM guess may populate that metric. A design API or skill interface does not prove output quality, editable fidelity, ad policy acceptance or business lift.

## 1. IamRamgarhia_OpenAdKit-Open-Source-AI-Marketing-Tool

SHA: `6428c47b646bf11ac780897d7057eacea66f2463`.
Git tip: 2026-11-20; merge subject about changelog path.
Files (9): `LICENSE`, `NOTICE.md`, `README.md`, `package.json`, `lib/tools/registry.ts`, `mcp/server.ts`, `lib/prompts/keyword-strategy.ts`, `lib/tools/limits.ts`, `lib/__tests__/mcp-server.test.ts`.

**Purpose — DOCUMENTED / CODE_OBSERVED:** local/BYOK marketing copy, planning and diagnosis assistant; README advertises 18 generators, 11 optimizers, nine AI providers and saved Brand Brain (`README.md:45–53`). The reviewed implementation is an AI prompt/schema registry, not an Ads API account operations connector (`lib/tools/registry.ts:1–9`, `:84–115`). Its Google RSA tool takes product/goal/keyword/landing URL and builds a generation prompt.

**License:** MIT with copyright/permission retention and warranty disclaimer (`LICENSE:1–21`); commercial adaptation of covered code permitted with notices. `NOTICE.md:3–36` identifies borrowed prompt rules and a verbatim Apache-2.0 Copycat clause; preserve provenance and review any selected upstream material's own notices/terms before copying. The repo's compatibility assertion (`NOTICE.md:47–49`) is not independent legal verification. Benchmark/source freshness assertions in `NOTICE.md:55–65` are DOCUMENTED only.

**Representative implementation and test evidence:**

- CODE_OBSERVED: MCP registers each registry entry through one handler (`mcp/server.ts:170–183`), resolves brand/options/provider (`:186–208`) and returns prompt mode when a provider is absent (`:220–225`). Header documents generated validated JSON vs prompt/schema fallback (`:10–17`). Handler exposure is real source, not just a README tool list; its imported runtime was outside this sample.
- CODE_OBSERVED: shared limits specify Google headline/description 30/90 and distinct platform fields (`lib/tools/limits.ts:42–80`). Source explicitly distinguishes JSON shape from field constraints (`:1–10`). Those numbers still require provider-current verification, especially multilingual counting and soft guidance vs hard rejection.
- CODE_OBSERVED: keyword prompt accepts pasted current keywords, terms and optional organic export (`lib/prompts/keyword-strategy.ts:1–12`, `:18–41`); anchors candidate source to terms/inferred/competitor gap (`:95–103`). No live Planner call is shown in this tool path.
- CODE_OBSERVED: tests build/spawn the bundled MCP server (`lib/__tests__/mcp-server.test.ts:53–68`), assert tool inventory/input schema (`:75–84`) and prompt/schema plus brand context (`:104–115`). The test header says keys absent; live-provider behavior is separate (`:1–7`). Tests were READ, not run.

**Concerns supported by evidence:**

- Keyword schema asks for `competition_guess` (`lib/prompts/keyword-strategy.ts:102`); long-tail lower CPC and competitor bidding are prompt assumptions (`:79–81`), not measured metrics.
- Prompt prioritizes screenshot over conflicting typed data (`:44–48`), labels zero-conversion spend “clear waste” using a simple heuristic (`:50–55`), and emits fixed match/negative rules (`:65–73`). These conflict with AdsCommand source-quality, conversion-lag and objective gates; do not transplant them.
- Node >=20.9 and pinned Next/React/MCP/Zod dependencies plus build/test/MCP scripts create maintenance surface (`package.json:30–83`). Pins are visible, not proof of compatibility/security. Browser/BYOK positioning (`README.md:28–29`, `package.json:5`) does not supply AdsCommand server-side tenancy/RBAC.
- UNKNOWN: semantic diagnosis accuracy, generation quality, cost, live provider reliability and measured conversion impact.

**Decision:** LEARN registry-driven tool contracts, explicit prompt-only mode and deterministic output checks. Reuse narrow MIT-covered validator/contract ideas or code only after attribution, provider spec and dependency review. Integrate into existing P8 brief/draft builders; do not import another generator UI, brand store or ad connector. REJECT guessed competition and screenshot authority; DEFER broad provider/MCP adoption.

## 2. sivi_skills

SHA: `56991b59063d41dd5da920949cdb18a251d1e343`.
Git tip: 2026-10-02; asset-limit change subject.
Files (7): `LICENSE`, `README.md`, `generate-design/SKILL.md`, `write-copy/SKILL.md`, `setup-sivi/_shared/submit-and-poll-content.sh`, `setup-sivi/_shared/submit-and-poll-prompt.sh`, `setup-sivi/_shared/channel-matrix.md`.

**Purpose — DOCUMENTED:** agent workflows for Sivi-hosted editable design generation and brand marketing (`README.md:1–3`). It is a creative service integration, not campaign monitoring, keyword discovery or an Ads API connector.

**License:** MIT, Sivi copyright, include notices, no warranty (`LICENSE:1–21`). This covers supplied material, not an entitlement to hosted API capacity, model, generated-asset rights or third-party image rights. API account/key requirement is documented (`README.md:13–18`); hosted pricing/output rights remain UNKNOWN here.

**Implementation vs claims:**

- DOCUMENTED skill orchestration: brand resolution → copy/media → design → variants/edit links (`generate-design/SKILL.md:9–21`). “Pixel-faithful”, “fully editable” and comparisons to other models are claims; remote rendering code and quality tests were not present in reviewed files.
- CODE_OBSERVED shell templates contain real HTTP request construction: JSON content/assets/dimensions/model (`submit-and-poll-content.sh:43–80`), POST to hosted designs endpoint (`:84–98`), request-status polling with 20 attempts (`:111–129`), failed/suspended states (`:148–155`), variant IDs/preview/edit metadata (`:158–181`). These are placeholder templates, not evidence of successful execution or an autonomous backend service.
- Prompt mode is a distinct endpoint and skips copy review (`submit-and-poll-prompt.sh:1–9`, `:43–80`). Content mode supports structured title/text/offer and references, useful for preserving reviewed copy.
- DOCUMENTED: copy-only skill uses host-agent generation, explicitly no Sivi API (`write-copy/SKILL.md:9–11`), readable variations followed by user review/final text (`:102–124`). In contrast generate-design says its generated single copy has **no review/pick step** (`generate-design/SKILL.md:12`); “approved” wording there must not become AdsCommand approval authority.
- DOCUMENTED: brand-context, brand-assets, manage-brand, multi-channel campaign and A+ creation are marked Coming soon (`README.md:30–40`), although workflows reference brand resolution. Do not count them as complete implementations.
- DOCUMENTED channel matrix lists placement dimensions and use cases (`channel-matrix.md:7–21`, `:36–52`); it is a useful draft configuration reference, not current provider validation.

**Maintenance/dependency concerns:** CODE_OBSERVED templates depend on bash, Python and curl and source a shared local credential file (`submit-and-poll-content.sh:13–28`, `:43`, `:84`). No credential file was read. Fixed `/tmp/sivi_*` names (`:84`, `:127`, `:182`) imply collision risk under parallel runs. Downloads enforce an https prefix but use redirects (`:197–204`); this does not establish host/IP/redirect safety. Poll-count bound is not a whole-request deadline; shown curl calls have no time limit. No test files appeared in this small repository inventory; remote behavior remains UNKNOWN.

**Decision:** LEARN structured copy/assets, placement-specific briefs and asynchronous variant metadata. Optional MIT template adaptation only after replacing shell/credential/temp-file practices with a scoped server adapter. First add provider-neutral fields to existing P8 briefs; DEFER Sivi integration until rights, cost, data transfer and quality acceptance are established. Do not build brand management or campaign creation in parallel with existing Business Profile.

## 3. irinabuht12-oss_marketing-skills

SHA: `b3bdcd618a61034509f66e48ac0bb588f8defceb`.
Git tip: 2026-10-27; Ryze tracking-link update subject.
Files (7): `README.md`; `skills/{cpa-diagnostics,anomaly-detection,pacing-monitor,landing-page-audit,google-ads-audit,creative-fatigue-detection}/SKILL.md`.

**Purpose — DOCUMENTED / CODE_OBSERVED:** 49 marketing skill descriptions and checklists for host-agent analysis of exports or Ryze data (`README.md:1–13`, `:79–85`). These sampled Markdown skills describe desired analysis and example answers; they are not executable diagnosis algorithms, schedulers, connectors or backtested statistical models.

**License:** README explicitly says “MIT licensed” (`README.md:85`), but the tracked file inventory contains no LICENSE/COPYING file. This is a DOCUMENTED MIT claim with incomplete license artifact/notice provenance, not “no license claim.” Defer copying prompt text until a complete license/attribution grant for this snapshot is confirmed. Independently implement general practices; do not assume the companion MCP's LICENSE cures this repo's gap.

**Representative skill evidence:**

- CPA diagnostics compares current/previous campaign, ad-set, keyword and placement data (`skills/cpa-diagnostics/SKILL.md:13–23`). Example attribution percentages (`:17`) are illustrative, not a proven decomposition method.
- Anomaly skill proposes rolling 7–14 day baselines/user thresholds and contextual causes (`skills/anomaly-detection/SKILL.md:13–24`). It contains no scheduler, statistical implementation or notification delivery ledger.
- Pacing describes MTD spend, days remaining and weekday effects (`skills/pacing-monitor/SKILL.md:13–24`); exact budget/bid suggestions in the example are not implemented feasibility tests.
- Landing review checks promise/offer/CTA/form consistency (`skills/landing-page-audit/SKILL.md:10–25`). Its “message match score” has no implemented calibration in this sample.
- Google audit has actual checklist structure and output template (`skills/google-ads-audit/SKILL.md:12–75`), including blanket negatives and thresholds (`:24–41`). These are authored rules, not evidence they fit AdsCommand businesses.
- Creative fatigue describes multi-day CTR/frequency/cost trends and “days of useful life” output (`skills/creative-fatigue-detection/SKILL.md:13–24`); no validated survival model was observed.

**Maintenance/dependencies:** no code handlers, package manifests or executable tests found in tracked-path inventory; names containing “test” are A/B-testing Markdown. This is a documentation maintenance burden, not a dependency audit. Sample skills point repeatedly to Ryze (`cpa-diagnostics:31–39`). README calls connector free (`README.md:81`), whereas companion MCP README describes subscription/trial; avoid inheriting the price claim. UNKNOWN: diagnosis correctness, benchmark validity, causal percentage contributions, live data completeness and monitoring reliability.

**Decision:** LEARN the analyst question taxonomy and side-by-side landing/message review. Independently turn useful questions into existing P3 evidence cards/P5 checks/P8 briefs. REJECT universal negative lists, universal health scores, inferred causality, useful-life forecasts and auto budget/bid changes. No new skill connector; no verbatim reuse pending license clarification.

## 4. irinabuht12-oss_google-ads-meta-ads-mcp

SHA: `a4911a848c5c698484f6d02b84e1585010895a44`.
Git tip: 2026-10-27; Ryze tracking-link update subject.
Files (6): `LICENSE`, `README.md`, `server.json`, `google-ads-mcp/README.md`, `meta-ads-mcp/README.md`, `CHANGELOG.md`.

**Actual purpose — CODE_OBSERVED:** a documentation/configuration/catalog entry for the hosted Ryze MCP, not a downloadable implementation of its 250+ tools. Tracked inventory has guides, assets, configs and JSON metadata; no tool-handler source, package/runtime manifest or executable tests was observed. `server.json:12–16` declares a remote Streamable HTTP endpoint. A manifest is concrete connection metadata, not server implementation.

**License:** MIT for repository contents (`LICENSE:1–21`, copyright line lacks a named holder). Retain notices on reused covered text/config. It does not license the unprovided hosted server implementation or waive hosted service terms. README documents $89/month and seven-day trial (`README.md:55–57`, `:66`); these are unverified commercial statements, not current quoted pricing.

**Claims and representative tools — DOCUMENTED only:**

- Unified Google/Meta/GA4/GSC, OAuth/PKCE and approval-gated writes (`README.md:3`, `:53–56`, `:74–82`). No approval persistence, expiry/revocation, tenancy, idempotency, executor authority or rollback code is available to inspect.
- Google catalog includes `generateKeywordIdeas`, historical metrics, raw GAQL and raw mutate/delete (`google-ads-mcp/README.md:43–61`). It describes staging changes until chat confirmation; no code-backed safety guarantee.
- Meta page describes Insights/creative fatigue, creatives, Ad Library and budget/pause changes (`meta-ads-mcp/README.md:7`). No API handler/tests were provided in this sample or tracked source inventory.
- Changelog claims initial 250+ tools (`CHANGELOG.md:5–16`), while manifest version is 1.2.2 (`server.json:11`); changelog incompleteness is visible. README badge advertises API v20 (`README.md:7`); actual remote API version is UNKNOWN, not proven outdated at runtime.

**Decision:** LEARN the capability catalog and explicit read/propose/apply UX distinction. DEFER/REJECT importing it as a source connector or safety implementation: there is no implementation here to reuse. Existing AdsCommand Google/Meta clients already cover the core integration boundary. A future hosted-service purchase would be a separate vendor/security/data/operational decision, not this upgrade's dependency. Do not expose generic raw mutate to bypass P7 typed approval/control adapters.

## 5. AgriciDaniel_claude-seo

SHA: `5d7d85ef32ade08dd4265cb678af8357ca6e6098`.
Git tip: 2026-11-26; README masterclass-video subject.
Files (9): `LICENSE`, `README.md`, `requirements.txt`, `skills/seo-page/SKILL.md`, `skills/seo-flow/SKILL.md`, `skills/seo-google/references/keyword-planner-api.md`, `scripts/keyword_planner.py`, `scripts/fetch_page.py`, `tests/test_keyword_planner_pagination.py`.

**Purpose — DOCUMENTED / CODE_OBSERVED:** SEO audit plugin with technical/content/structured-data workflows and Python helpers, plus Google SEO/keyword API utilities. README advertises 29 skills/20 agents and rapid audits (`README.md:40–50`); counts/time and self-site traffic (`:77`) are not independent benchmarks. This is supporting landing/organic research, not an in-flight paid ads approval engine.

**License:** root MIT with notice retention/no warranty (`LICENSE:1–21`). Mixed content exists: FLOW skill is marked MIT but explicitly says underlying 41 prompts/framework are CC BY 4.0 (`skills/seo-flow/SKILL.md:4–11`, `:24`). Do not blanket-relicense those prompts as MIT; obtain exact upstream terms/attribution/change requirements before reuse. This sample does not clear every extension, bundled asset or third-party license. Selected MIT helper adaptation is possible after per-file provenance review.

**Representative implementation and tests:**

- CODE_OBSERVED: `generate_keyword_ideas` builds Google Ads request with customer/language/location/Search network and seed keywords (`scripts/keyword_planner.py:112–152`), iterates SDK pager with cap (`:154–176`), extracts competition/bids/monthly metrics and sorts returned sample (`:165–179`); exceptions become explicit errors (`:181–187`). This is genuine API helper source, not just a prompt.
- CODE_OBSERVED: pagination tests use actual SDK pager types, AnonymousCredentials and stubbed RPC (`tests/test_keyword_planner_pagination.py:36–65`); test targeting, cap/no extra requests and metric preservation (`:71–129`), empty intermediate/final pages and later-page failure (`:149–181`). Tests were not executed. SDK import can skip them (`:13`).
- DOCUMENTED: Planner reference explicitly says advertiser competition, NOT organic ranking difficulty (`skills/seo-google/references/keyword-planner-api.md:20–23`, `:62–64`). Exact-volume/spend prerequisites (`:10`, `:62`) remain documentation claims, not operational guidance to spend money for this project.
- DOCUMENTED: page skill specifies stable finding IDs/severity/evidence, `facts`, `not_checked`, and context-aware severity (`skills/seo-page/SKILL.md:32–69`). The underlying `page_checks.py` was not read; do not call all 47 checks code-verified. Intentional thank-you-page noindex is explicitly contextual (`:58–60`).
- CODE_OBSERVED: fetch helper documents response timing distinct from Core Web Vitals (`scripts/fetch_page.py:20–29`), accepts byte/time/public-only limits and explicit error/partial metadata (`:130–155`); catches URL safety failures and uses session timeout/redirect options (`:198–216`). Imported safety/session implementation was outside scope; full SSRF protection is UNKNOWN.

**Concerns and maintenance:**

- Planner output uses numeric metric values directly and truthiness for missing bids (`keyword_planner.py:165–172`); no currency field in returned idea. Do not port null/zero handling or unlabeled currency unchanged. Defaults US/English (`:114–115`) cannot replace AdsCommand campaign targeting.
- Sorting occurs after truncating provider results (`:175–179`); “highest volume” means only within collected results, not a global opportunity rank. Later-page error may coexist with already collected ideas; preserve explicit partial semantics in AdsCommand.
- Requirements pull Python rendering/browser/reporting and Google client stacks with bounded ranges (`requirements.txt:5–33`), including google-ads >=33,<40. Do not translate Python library major into Ads API version or upgrade AdsCommand's JS SDK by analogy. Security comments are author claims, not a scan.
- README acknowledges browser/content noise and lab-vs-field limits (`README.md:340–342`) and sending analysis data to the host model (`:330`). Full plugin/browser/agent adoption would add operational cost and privacy surface without proving paid-ad lift.

**Decision:** LEARN pager contract tests, explicit incomplete checks, contextual landing findings and lab/field separation. Reimplement/adapt narrowly into existing JS Planner tests and P8 destination evidence. DEFER full SEO suite, browser farm, organic clustering and paid data sources; avoid a parallel OAuth/config/Planner implementation. Never map organic difficulty to PPC competition.

## Concrete upgrade matrix

All rows are **INFERRED proposals**, benefits are hypotheses, and effort is provisional engineering days including focused fixture tests (one engineer; excludes vendor/legal/BA/ops waits). Rows extend planned work and are NOT additive estimates for the whole roadmap. No implementation or test below has been performed in this research task.

| Learned practice / evidence | Concrete AdsCommand upgrade and overlap | Benefit hypothesis | Implementation / test / rollback | Provisional effort |
|---|---|---|---|---|
| SDK-pager boundary tests (SEO pagination test :71–181) | Keyword discovery M1/M2: harden existing Planner/collector; no Python connector | Fewer silent missing ideas and false complete results | Typed SDK-shaped fixtures: short/empty pages, boundary cap, later-page 429/error, duplicate variants; expose completeness/readAt/cap; disable new collector flag and retain sessions | 1–2d within M1/M2 |
| Separate model suggestion from evidence (OpenAdKit keyword prompt :95–103, including unsafe guess) | Candidate drawer: observed/planner/ai_suggested provenance; no `competition_guess` metric | Reviewers can distinguish inspiration from measured auction evidence | Require origin/ref/range/geo/network/currency per metric; null/zero, missing source, inferred competitor tests; turn off enrichment without deleting evidence | 1–2d incremental |
| Typed registry + deterministic constraints (OpenAdKit registry :84–115; limits :42–80) | P8 existing brief/draft builder output validation; optional shared UI/service contract | Fewer malformed creative drafts and inconsistent validation | Server validates shape plus current platform limits/Unicode, claims and destination; test invalid/overlong/mixed-language drafts and edited-review invalidation; flag off validator UI, preserve revisions | 2–3d |
| Copy/assets/dimensions → async variants (Sivi content template :43–98, :158–181) | P8 provider-neutral creative attachment/job schema; reuse Business Profile/jobs | Less manual asset/spec handoff, traceable variants | Bind company/profile/brief revision/request ID; durable pending/failed/unknown; fake provider poll, timeout/restart/duplicate/cross-company tests; disable adapter, keep metadata | 2–4d schema/fixture slice; vendor adapter extra 3–5d if later approved |
| Prompt approval is not execution authority (Sivi no-review step :12; Ryze docs :61) | P7/P8: reviewed immutable draft and server-issued scoped diff/approval; preserve coordinator hard guard | Less accidental publication or approval of changed content | Bind hash/revision/actor/expiry/account; tamper/edit/revoke/concurrent-claim tests; kill switch prevents new writes, reconcile existing claims; no auto undo | 1–2d spec/test extension; execution remains keyword M5/P7 work |
| Analyst question taxonomy (marketing CPA/anomaly skills :13–24) | P3 evidence cards: decompose CPA into observed CPC/CVR/spend mix; list alternative explanations | Faster diagnosis without invented causal attribution | Deterministic arithmetic with comparable windows/lag/sample rules; missing conversion basis → inconclusive; tests zero denominator/late conversion/tracking loss/confounder; disable new cards | 2–4d |
| Baseline and multi-day fatigue signals (marketing anomaly :14; fatigue :14) | P5 existing jobs + P3 Inbox; contextual checks, no useful-life forecast | Earlier review of drift with fewer low-sample alarms | Scoped profiles/cooldown/min sample, baseline lock; fixtures seasonality/edits/stale input/restart/dedup; log-only pilot, disable schedule/delivery, retain ledger | 3–5d incremental, after existing P5 durability |
| Explicit incomplete findings and message match (SEO page skill :32–69; marketing landing :10–25) | P8 landing evidence for selected ad/keyword/brief, linked into P2/P3 | Detect promise/CTA/destination mismatch before publication | Start with supplied/saved sanitized page content; evidence IDs, intentional noindex context, not_checked; test missing headers/dynamic page/untrusted instructions; flag off panel, retain snapshots | 2–4d fixture/manual-content slice |
| Fetch timing ≠ CWV (SEO fetch :20–29) | Optional bounded destination health read in existing health/jobs; no full crawler | Avoid misleading performance scores and runaway fetches | Allowlist/SSRF and redirect/DNS checks, timeout/byte/concurrency caps; tests private redirects/oversized/slow stream; lab vs field labels; disable fetch job | 3–5d separate security-reviewed slice |
| MTD pacing questions (marketing pacing :13–24) | P6 existing pacing surface; never new budget engine | Explain remaining spend requirement independently of attribution/profit gaps | Server arithmetic by timezone/currency/budget kind; insufficient data null; test month end/shared budgets/partial spend; rollback panel, never enable legacy mutation cron | 1–2d validation/spec increment |

## Recommended sequencing and explicit non-goals

1. **Now:** retain keyword M0–M4 read-only/export order. Add pager/completeness contract fixtures, metric provenance and explicit PPC-vs-organic semantics. Existing plan already estimates M0–M4 ([docs/KEYWORD-DISCOVERY-TECHNICAL-PLAN.md:461](../docs/KEYWORD-DISCOVERY-TECHNICAL-PLAN.md#L461-L467)); do not double-count the matrix increments.
2. **Alongside P3/P8:** implement scoped evidence-card/landing/creative-validation mini-specs using existing profile/brief/Inbox contracts. Derive hypotheses from these sources in original wording; no wholesale prompt or framework import.
3. **After data/durability acceptance:** contextual monitoring via existing P5 jobs and P4 observations. “Has a skill” never means “has a scheduler”; “has a cron descriptor” never means delivery or reliable persistence.
4. **Later and separately:** vendor creative service evaluation only with license/output/privacy/cost acceptance and a blinded, task-specific human rubric. No benchmark upload is authorized here. Any runtime evaluation requires its own scoped task.
5. **Keep gated:** keyword M5/M6 and P7 writes retain trusted approval/claim/readback/reconciliation/conditional compensation. The hosted MCP docs do not establish these invariants. No broad raw mutate, automatic negatives/bidding/budget changes or new campaign structure in discovery MVP.

**No duplicate connectors:** marketing-skills and Ryze MCP are the same ecosystem's prompts/catalog, not two independent engines; OpenAdKit MCP is an AI generation interface, not Google/Meta account evidence; Sivi is a creative vendor; claude-seo's Planner duplicates an already mapped AdsCommand capability. Learn their practices at existing boundaries instead of adding four integration stacks.

**Reuse disposition:** narrow MIT-covered OpenAdKit/Sivi/claude-seo artifacts are candidates only with retained notices and per-file provenance checks; Ryze MIT config/docs do not provide hosted handler code; marketing-skills verbatim reuse waits for complete license provenance; FLOW CC BY content needs its own attribution/terms review. Current AdsCommand plan says not to import competitor prompts/code ([docs/ADSCOMMAND-UPGRADE-PLAN.md:340](../docs/ADSCOMMAND-UPGRADE-PLAN.md#L340)), so recommended delivery is independent implementation of practices, with any literal reuse requiring an explicit plan change and license review.

## Research verification

- Read only metadata, inventories and selected source/documentation; no env/credential files, live accounts or production/staging data accessed.
- No installs, builds, tests, external repo scripts, MCP connections, ads mutations, deploys, commits or benchmark uploads.
- External test descriptions above mean source assertions inspected, never PASS claims.
- UNKNOWN remains: live tool inventory/approval guarantees, API currentness, provider output quality, security posture beyond sampled paths and actual business impact.
