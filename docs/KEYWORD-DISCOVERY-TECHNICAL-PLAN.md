# AdsCommand — Kế hoạch khám phá và mở rộng keyword cho campaign đang chạy

Ngày khảo sát: 27/11/2026. Phạm vi bằng chứng: source code và dependency cục bộ. **Chưa kiểm thử Google Ads API trực tiếp.** Các phát biểu “đo thật” trong comment là ghi chép của repo, không phải kết quả kiểm chứng của lần khảo sát này.

## Context

AdsCommand dùng Next.js 16, React 19, TypeScript, Tailwind, SWR và có company separation MBC/MBI (`CLAUDE.md:3`, `README.md:121`). Tài liệu kiến trúc hiện tại chủ yếu mô tả AI briefing, không phải toàn bộ hệ thống (`docs/ARCH.md:1`).

Không cần xây lại Keyword Planner hoặc một hệ thống ghi quảng cáo mới từ đầu. Repo đã có:

| Capability hiện hữu | Bằng chứng | Giới hạn cần xử lý |
|---|---|---|
| Keyword ideas và historical metrics | `lib/google-keyword-planner.ts:89`, `:104` | Seed tối đa 20 bằng cách cắt danh sách; cố định Việt Nam/tiếng Việt/Google Search; chưa có discovery session và provenance đầy đủ |
| Phân biệt metric thiếu với zero | `lib/google-keyword-planner.ts:74`, `:149` | Bid field đặt tên VND dù chưa đọc currency của customer (`:50`, `:78`) |
| API đo keyword | `app/api/google/keyword-volume/route.ts:23` | Company dùng `pickCompany`; tổng volume cộng trực tiếp (`:55`) có thể gây hiểu nhầm về thị trường không trùng lặp |
| Search terms và suggested additions | `app/api/google/search-terms/route.ts:70`, `:122` | Existing-keyword set chỉ theo text toàn account, chỉ ENABLED; không phân biệt ad group, match type hay keyword âm |
| Cảnh báo giới hạn dữ liệu | `app/api/google/search-terms/route.ts:204` | Báo cap nhưng chưa giải quyết đầy đủ pagination/completeness |
| UI thêm keyword vào ad group đã phục vụ query | `components/search/SearchTermsTab.tsx:300` | Luồng này dựa search terms đã chuyển đổi; chưa khám phá có kiểm soát từ seeds ngoài tập đã phục vụ |
| Search proposals tính ở server | `app/api/google/search/controls/route.ts:24` | Có thể mở rộng; tránh thêm một proposal engine độc lập |
| Search controls có validate, xác nhận, readback, undo | `lib/search/controls.ts:132`, `:149`, `:159`, `:176` | Chưa có durable approval binding/idempotency; readback chủ yếu kiểm status; trạng thái chỉ done/failed |
| Search recommendation cards | `lib/search/recommend.ts:33`, `:48` | Đã có điểm nối đề xuất add keyword |
| Keyword validation và grouping biến thể | `lib/google-keyword-limits.ts:49`, `lib/google-keyword-variants.ts:73` | Grouping bỏ dấu là heuristic UI; không coi là bằng chứng Google xem hai keyword đồng nhất |
| Search impression share, lost budget/rank | `lib/search/xray.ts:32`, `:72` | Không được suy diagnosis chỉ từ spend hoặc screenshot |
| PMax search themes riêng biệt | `lib/pmax/themes.ts:76`, `:116` | Đã có suggestions, limit, apply/readback/undo; không thay bằng Search keyword API |
| Server-side Google customer resolution | `lib/google-ads-client.ts:31`, `:59` | Phải bind cache/session/approval với account mapping hiện tại |
| Kết nối Google qua gateway | `lib/google/gateway-customer.ts:11`, `:24` | Planner qua gateway cần contract test; không suy từ comment rằng mọi service đã hoạt động |
| Job registry, pause, tracing | `lib/jobs/registry.ts:8`, `lib/jobs/runner.ts:42` | Overlap guard là in-process (`lib/jobs/runner.ts:29`), chưa đủ cho durable execution |
| SQLite coordinator | `lib/automation/execution-coordinator.ts:1`, `:38` | Contract chuyên budget (`:10`); không truyền keyword vào budget contract |

**Google API hiện tại:** dependency khai `google-ads-api ^23.0.0` (`package.json:23`); lockfile chốt `23.0.1`, `google-ads-node 23.0.0` (`package-lock.json:7938`, `:7954`). SDK cài đặt khai `v23` tại `node_modules/google-ads-api/build/src/version.js:4`; REST account discovery cũng dùng v23 (`lib/connect/google-accounts.ts:29`). Đây là phiên bản repo, chưa xác nhận tình trạng hỗ trợ hiện tại ngoài web.

## Goal

Cho marketer khám phá keyword phù hợp với campaign Search đang chạy, xem bằng chứng và giới hạn, chọn đích ad group, xuất bản kế hoạch để thao tác thủ công; sau đó mới mở khả năng ghi có opt-in, duyệt, chống lặp, đọc lại và hoàn tác có điều kiện.

PMax cung cấp luồng **search themes** riêng theo asset group, không giả lập positive keywords hoặc keyword-level performance.

## Constraints

- MVP chỉ đọc Google và export nội bộ; có thể lưu session/cache nội bộ, không mutate quảng cáo.
- Không đổi budget, bid, match type của keyword hiện hữu, negatives hoặc campaign status trong luồng expansion.
- MBC/MBI tách ở server cho mọi GET/POST/export/job/history/reconciliation.
- Credentials, gateway token và credential fingerprints không đưa ra browser/export/log.
- Không dùng screenshot để kết luận campaign bị thiếu ngân sách, thiếu volume, rank thấp hoặc policy block.
- Không gọi platform conversions là đơn thanh toán hoặc doanh thu đã đối soát.
- Không bịa volume, CPC, competition, traffic uplift hoặc conversion forecast.
- `null` khác `0`; stale/partial/error khác empty.
- Không nâng API version kèm tính năng này nếu chưa có thay đổi và kiểm chứng riêng.
- Không tháo hard guard `EXECUTION_COORDINATION_UNVERIFIED` của budget automation (`lib/automation/approval-store.ts:57`).
- Khi triển khai sau này, đọc guide Next.js liên quan trước viết code theo `AGENTS.md:4`.

## Scope A–E

| Scope | Nội dung |
|---|---|
| A — Evidence và discovery | Campaign context, keyword inventory, search terms, negatives, targeting, Google ideas/metrics, provenance |
| B — Candidate planning | Dedupe, classification, intent/product fit, target mapping, selection và immutable revisions |
| C — API và lưu trữ | Discovery sessions, cache, refresh jobs, export; approval/execution chỉ giai đoạn opt-in |
| D — UI | Mở rộng Search workspace, bảng candidates và drawer evidence; PMax theme view riêng |
| E — Safety và verification | Tenant boundary, validation, idempotency, readback, partial/unknown outcomes, rollback, tests |

Ngoài phạm vi: tự động tăng budget/bid, campaign creation/split mới, tự thêm negatives, autonomous apply, scraping đối thủ và tích hợp nguồn metrics trả phí mới.

## Audit Before Build

### Các vấn đề cần giải quyết trước

1. **Hai cơ chế phân quyền chưa đồng nhất.**
   Legacy `canAccessCompany` xét role và mở `ALL` cho generic roles (`lib/permissions.ts:154`). Tenant context lại xét trực tiếp `user.companies.includes(companyKey)` (`lib/rbac/tenant-access.ts:48`). Không dùng riêng capability map làm tenant authorization. Cần tests role/company thật về semantics, không đọc production membership data.

2. **Có nhiều đường thêm keyword.**
   `/keywords/add` dùng write guard (`app/api/google/keywords/add/route.ts:73`); Search controls dùng service riêng có readback (`lib/search/controls.ts:159`). Chọn Search controls làm điểm tích hợp chính; giữ compatibility routes, tránh thêm đường mutate thứ ba.

3. **“Đã có keyword” chưa tương đương “đã phủ query”.**
   Existing set trong search-term route chỉ có text (`app/api/google/search-terms/route.ts:91`). Search controls gom text theo campaign (`lib/search/controls.ts:48`). Cần inventory theo ad group × text × match × status; không khẳng định broad/phrase phủ đầy đủ semantic query.

4. **Paused keywords bị bỏ sót.**
   UI đã ghi rõ duplicate paused keyword có thể làm cả batch thất bại (`components/search/SearchTermsTab.tsx:311`). Inventory mới phải lấy ENABLED và PAUSED, không tự bật lại paused criterion.

5. **Conversion semantics khác nhau.**
   Search-term route dùng generic conversions (`app/api/google/search-terms/route.ts:123`); Search controls dựa purchases (`lib/search/controls.ts:54`). Xray có tách purchase category bằng query riêng (`lib/search/xray.ts:7`). Không trộn thành một ranking.

6. **Negative matching đang mất thông tin.**
   `readSearchNegatives` chỉ giữ text cấp campaign (`lib/search/controls.ts:110`), rồi mô phỏng PHRASE (`:55`). Collector mới phải giữ match type, scope và completeness; đọc cả ad-group/shared/account-level negatives khi API hỗ trợ đã xác nhận.

7. **Error sau mutate chưa chắc là không ghi.**
   Write guard hiện ghi thông báo “Google không ghi gì” trong catch (`lib/write-guard.ts:59`). Timeout/transport failure có thể là unknown outcome. Expansion không được kế thừa kết luận này.

8. **Readback còn yếu.**
   Search controls kiểm resource status (`lib/search/controls.ts:164`); expansion cần kiểm text, match, parent, negative flag và status. Không coi response resource name là đủ.

9. **Giới hạn provider và currency.**
   Planner cắt seeds tại 20 (`lib/google-keyword-planner.ts:101`) và mặc định geo/language (`:106`). Cần context từ campaign và customer currency, không hardcode VND.

10. **Không dùng `offTopic` như kết luận chắc chắn cho PMax.**
    Hiện theme bị đánh dấu từ mức token overlap của observed terms (`lib/pmax/themes.ts:57`). Reporting không đầy đủ không chứng minh theme không hiệu quả.

### Kế hoạch cũ có giao nhau

- README xác định upgrade plan mới là **đề xuất**, plan cũ là lịch sử (`README.md:10`).
- `docs/ROADMAP.md:64`: dry-run → diff → confirm → apply → readback → audit.
- `docs/ADSCOMMAND-UPGRADE-PLAN.md:158`: P3 Action Inbox.
- `:175`: P4 observation chỉ đọc.
- `:193`: P5 monitoring durable.
- `:228`: P7 approval và supervised apply.
- `:271`: Search checklist về negatives, match type, budget/rank, goals và coverage.
- `:272`: PMax checklist riêng, cấm áp Search keyword logic vào PMax.
- `:276`: completeness, freshness, timeframe, currency.

Discovery nên là release slice bổ sung cho P3/P4; refresh job nối P5; writes phụ thuộc gate P7. Không ghi đè sequencing roadmap hoặc báo các phase đã hoàn tất.

## Design Choice ONE

**Một discovery pipeline server-side, dùng chung evidence/candidate contract, hai loại target tách biệt; MVP read-only/export.**

```text
Search workspace
  → scoped discovery request
  → existing Google connector
  → context + inventory + observed terms + negatives
  → Google ideas/historical metrics
  → deterministic candidate planner
  → revisioned discovery session
  → review/export
  → [opt-in sau] approval → claim → Search controls adapter
                           → readback → audit/reconcile/undo
```

Không tạo dashboard riêng, connector riêng hoặc bắt LLM quyết định keyword tốt/xấu. AI enrichment, nếu bổ sung sau, chỉ ghi rõ `ai_suggested`, không sản xuất provider metrics.

### Quy tắc candidate

Nguồn candidates:

- Search terms đã quan sát trong campaign/ad group.
- Existing positive keywords làm seed.
- Seeds do người dùng nhập.
- Google Keyword Planner suggestions.
- Playbook cùng company/product, giữ evidence refs.

Phân nhóm quyết định:

- `observed_opportunity`: có observed evidence và objective phù hợp.
- `exploration`: Google suggestion hoặc seed chưa có performance.
- `already_present`: exact inventory identity đang ENABLED.
- `paused_present`: tồn tại PAUSED; yêu cầu quyết định riêng.
- `review_required`: ambiguity về product/brand/target/negative conflict.
- `blocked`: input sai, sai tenant/channel hoặc không đủ safety evidence.

Không tự chọn tất cả rows. Không lấy volume cao làm căn cứ profitability. Dùng lexicon theo company từ Search controls (`lib/search/controls.ts:15`), không mở rộng heuristic thương hiệu hardcode trong `lib/search-term-plan.ts:43`.

Normalization có hai lớp:

- Identity: Unicode normalization, whitespace và casing nhất quán; giữ raw text.
- Variant family: dùng grouping hiện hữu để hiển thị, không làm destructive dedupe hoặc chuyển metric giữa các variant khi provider không trả mapping.

Volume của family không cộng các biến thể; repo đã dùng `max` khi grouping (`lib/google-keyword-variants.ts:101`). Tuy nhiên `max` vẫn chỉ là display summary có nhãn, không phải unique market demand.

### Tách diagnosis

| Nhóm | Evidence cần | Hành vi |
|---|---|---|
| Budget | Campaign/shared budget và lost impression share budget cùng kỳ | Cảnh báo expansion có thể phân tán spend; không tự tăng budget |
| Search demand | Historical metrics đúng geo/language/network và keyword serving evidence | Phân biệt lịch sử nhu cầu với khả năng phục vụ; metric thiếu không nghĩa là zero demand |
| Rank | Lost rank, bidding strategy, quality/eligibility evidence | Đề nghị kiểm rank/landing/bid; không hứa thêm keyword giải quyết |
| Policy | Criterion/ad/campaign policy và serving status đã đọc | Chặn hoặc yêu cầu review; validate success không bảo đảm duyệt policy |
| Tracking/objective | Conversion goal/category, source freshness, lag | Không ranking profitability nếu goal thiếu hoặc không tương thích |
| Unknown | Source lỗi/thiếu/không hỗ trợ | Nêu dữ liệu cần bổ sung; không đoán nguyên nhân |

### Search và PMax

Search positive keyword:

- Target: existing Search ad group thuộc campaign đã chọn.
- Match: EXACT mặc định đề xuất; PHRASE cần chọn rõ; BROAD ngoài write MVP.
- Không đặt CPC riêng; phải hiển thị keyword kế thừa bidding context.
- Không thêm keyword trở lại campaign gốc nếu phá split routing hiện hữu (`lib/search/controls.ts:58`).

PMax theme:

- Target: existing asset group của PMax.
- Không có EXACT/PHRASE/BROAD hoặc keyword bid.
- Không gắn observed query conversions thành performance của một theme.
- Dùng `readThemes/planThemes/applyThemes` hiện hữu.
- Limit hiện tại trong code là 50 (`lib/pmax/themes.ts:37`), cần kiểm lại provider trước write release.
- MVP chỉ review/export additive themes; không tự xóa theme để tạo chỗ.

## Data model

MVP dùng normalized JSON sessions và cache với `withFileLock`/atomic replacement như convention `CLAUDE.md:15`. Không lưu raw responses, prompts hoặc credentials.

### DiscoverySession

```ts
{
  schemaVersion: 1;
  id: string;
  revision: number;
  company: string;
  customerId: string;             // server resolved
  connectionRevision: string;     // non-secret opaque revision
  mode: "search_keywords" | "pmax_themes";
  campaignId: string;
  targetId: string | null;
  range: { from: string; to: string; timezone: string };
  context: {
    currency: string;
    languageResourceNames: string[];
    geoTargetResourceNames: string[];
    network: string;
    objectiveRevision: string | null;
    targetingStatus: "complete" | "partial" | "unsupported";
  };
  status: "collecting" | "ready" | "partial" | "failed" | "expired";
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  contextHash: string;
  policyRevision: string;
  evidence: Evidence[];
  candidates: Candidate[];
}
```

`Evidence`: source, scope, requested/covered range, readAt, status, completeness, row count, cap/truncation, sanitized reason code, provider API version.

`Candidate`:

- ID ổn định trong revision; raw text, identity key, variant family.
- Source refs riêng cho observed terms, planner, user seed, playbook.
- Search `adGroupId + matchType`; PMax `assetGroupId`, không matchType.
- Observed clicks/impressions/cost/conversions/purchases nullable, có window và conversion basis.
- Planner average searches, competition/index và bid micros nullable, currency, geo/language/network, historical context.
- Existing/paused/conflict classification, reason codes, missing requirements.
- Target mapping explicit và selected state trong revision riêng.

**Không lưu `estimatedConversions` hoặc expected uplift khi chưa có model/provider evidence.**

### Write-phase persistence

Dùng SQLite durable claim theo pattern có sẵn; không giả lập keyword bằng `budgetKind`. Thêm schema riêng:

- `keyword_approvals`: immutable plan hash, company/account/connection binding, actor, expiry, policy revision, status.
- `keyword_executions`: unique approval claim, idempotency key, request hash, state, timestamps.
- `keyword_execution_items`: index, intended identity, provider resource name, before/after evidence, status, sanitized error.
- `keyword_execution_events`: append-only transitions/reconciliation/undo.

Transaction consume approval + create claim + reserve mutation allowance. Unique operation identity chống hai approvals đồng thời thêm cùng keyword target. Không giữ SQLite transaction trong lúc chờ mạng.

MVP JSON không phải authority cho writes. Write release chỉ mở khi đã chứng minh tất cả executors dùng cùng durable coordinator; multi-host cần shared transactional persistence phù hợp, nếu chưa có thì giữ writes OFF.

## API contracts

Base mới: `/api/google/keyword-discovery`.

| Endpoint | Contract |
|---|---|
| `POST /keyword-discovery` | Tạo session từ `{company, mode, campaignId, targetId?, from, to, seeds?, targetingOverride?}` |
| `GET /keyword-discovery/[id]?company=…` | Session theo quyền company, không tra ID trước rồi lộ metadata |
| `PATCH /keyword-discovery/[id]` | `{company, expectedRevision, selections[]}`; optimistic concurrency |
| `POST /keyword-discovery/[id]/refresh` | Refresh có quota và idempotency; trả revision/job state |
| `GET /keyword-discovery/[id]/export` | `company`, `revision`, `format=csv|xlsx`; export đúng snapshot |
| `POST /keyword-discovery/[id]/validate` | Giai đoạn sau: selected revision → server-built diff + provider validate |
| `POST /keyword-discovery/[id]/approve` | Giai đoạn sau: validated diff hash và explicit confirmation |
| `POST /keyword-discovery/[id]/apply` | Giai đoạn sau: approval ID, idempotency key; không nhận raw mutate operations |
| `GET /keyword-discovery/[id]/executions` | Item outcomes và readback |
| `POST /keyword-discovery/[id]/reconcile` | Chỉ đọc provider để giải unknown outcomes |
| `POST /keyword-discovery/[id]/undo` | Undo preview hoặc confirmed compensation theo execution ID |

Response thống nhất: `requestId`, session/revision, capabilities, evidence, partial reasons và structured error codes.

HTTP:

- `400`: schema/company/date/ID sai.
- `401/403`: authentication/authorization.
- `404`: session không thấy trong authorized scope.
- `409`: stale revision, changed binding, duplicate claim.
- `422`: validation/policy/input không đáp ứng.
- `423`: feature/job disabled.
- `429`: quota, kèm retry-after.
- `502/503`: provider/connector unavailable.
- `200` với explicit `partial` khi còn phần kết quả hữu ích.
- `202` cho refresh đang được xử lý; luôn có cơ chế polling/resume thật, không fire-and-forget trong request.

IDs kiểm bằng chuỗi số, không `Number()` để tránh mất precision. Company bắt buộc rõ, không fallback MBC cho input sai.

Export gồm provenance, limitation và rejected rows; chống CSV formula injection; không export raw error/token. Không cộng tổng keyword volume thành tổng unique searches.

## Job, cache và quota

- MVP discovery chạy có deadline, lưu checkpoint theo provider chunk. Nếu hết budget thời gian trả session partial có thể resume.
- Không tạo background promise dựa lifetime Next.js request.
- Refresh job đăng ký `keyword_discovery_refresh`, `manual_only`, `defaultEnabled:false`, risk medium vì ghi dữ liệu nội bộ.
- Dùng job tracing/health hiện có; không thêm cron schedule trong MVP.
- Cache key gồm company, customer, connection revision, API version, campaign/target, context hash, date range, objective/rule revision và normalized seeds.
- TTL đề xuất: context/performance 30 phút; planner 24 giờ. Đây là giá trị triển khai tạm, phải điều chỉnh theo quota và UX.
- Stale cache được hiển thị với timestamp; không dùng cho approval/apply.
- Coalesce requests cùng key; giới hạn concurrency theo account/service, bounded exponential backoff + jitter cho read retry.
- Không retry auth/policy lỗi như timeout.
- Seed chunking rõ ràng, không âm thầm cắt ở 20; giữ requested/processed/rejected counts.
- SDK pagination phải audit và test; nếu chưa hoàn tất toàn bộ thì đánh dấu partial và khóa write selection phụ thuộc phần thiếu.
- Không tái dùng health binding chứa secret-derived material cho client-visible keys. Dùng opaque connection revision server-side.

Retention đề xuất: cache 7 ngày, sessions 30 ngày; execution/audit theo chính sách được owner chốt trước write release. Cleanup không xóa unresolved executions.

## Approval, idempotency, readback và failures

MVP không đăng ký hoặc mở write endpoints.

Sau opt-in:

1. Đọc lại membership campaign/ad group và channel dưới customer server-resolved.
2. Đọc inventory/negatives/context mới; so context hash và revision.
3. Validate keyword limits và match enum; hiện rejected rows, không âm thầm đổi danh sách đã duyệt.
4. Server dựng diff, không tin raw payload client.
5. Provider `validate_only`; lưu result hash và expiry.
6. Người có quyền edit duyệt chính diff đó, xác nhận scope và bidding inheritance.
7. Transaction claim một lần trước network mutation.
8. Ghi batch nhỏ; readback; lưu event và item outcome.
9. Invalidate cache đúng company/account/target.
10. Reconciliation xử lý unknown; không resubmit tự động.

Approval hết hạn sau 15 phút là **đề xuất**; đổi company/account/connection/target/text/match hoặc context thì invalid.

Idempotency key bind approval + revision + exact operation hash. Cùng key/cùng payload trả execution cũ; cùng key/khác payload trả 409. Timeout không được giải phóng claim.

Batch MVP write: tối đa 20 additions, một ad group, atomic request với `partial_failure:false` được xác minh theo SDK. Không trộn add/pause/negative. Nếu cần nhiều batch, mỗi batch có authority/outcome riêng; không báo toàn session thành công khi chỉ một phần xong.

| Failure | Kết quả |
|---|---|
| Planner lỗi, observed terms còn tốt | Partial; vẫn review/export phần có nguồn |
| Inventory/ownership/negatives thiếu | Review/export có cảnh báo; khóa writes phụ thuộc nguồn đó |
| Provider validation reject | Rejected rows + reason; không mutate |
| Mutate timeout/network mất phản hồi | `unknown`, giữ claim, reconcile |
| Provider receipt có, readback lỗi | `pending_verification`, không ghi lại |
| Readback sai text/match/parent/status | `readback_mismatch`, chặn undo tự động |
| Provider thành công nhưng log phụ hỏng | Durable claim còn giữ; recover audit từ receipt/readback |
| User đã thêm keyword ngoài tool | Conflict hoặc already-present; không nhận quyền sở hữu resource đó |
| Process crash | Resume từ durable state; không lặp create chỉ vì lease hết hạn |

Readback kiểm resource name, parent ad group/customer, keyword text, match type, positive flag và status. `ENABLED` chỉ nghĩa là cấu hình status, không chứng minh được serving/policy approved.

Không hứa exactly-once giữa local DB và Google. Mục tiêu là durable at-most-one submission trong các execution đã biết, cộng reconciliation cho trạng thái không xác định.

## Rollback

- Tắt discovery UI/job không đụng quảng cáo; giữ sessions và audit.
- Kill switch write chặn approvals/claims mới; vẫn cho read/reconcile.
- Undo Search chỉ tác động resource tool đã tạo và đã xác minh; đọc lại trước để phát hiện thay đổi ngoài tool.
- Có thể ưu tiên pause như compensation bảo toàn lịch sử; remove chỉ theo quyết định rõ và precondition.
- Undo không khôi phục tiền đã chi hoặc learning state.
- Undo cũng cần idempotency, claim, readback và item outcomes.
- PMax chỉ gỡ signals tool thêm; không tự xóa theme hiện hữu hoặc khôi phục toàn bộ asset group snapshot.
- Không xóa DB, volume hoặc unresolved claims khi rollback ứng dụng.

## Exact planned files

### MVP — thêm mới

- `types/keyword-discovery.ts`: contracts và discriminated Search/PMax types.
- `lib/keyword-discovery/schema.ts`: Zod input/output validation.
- `lib/keyword-discovery/access.ts`: company + role/module + account scope.
- `lib/keyword-discovery/context.ts`: campaign/ad group/targeting/currency context.
- `lib/keyword-discovery/collect.ts`: inventory, search terms, negatives, completeness.
- `lib/keyword-discovery/plan.ts`: deterministic candidates và reason codes.
- `lib/keyword-discovery/store.ts`: revisioned sessions, locking, retention.
- `lib/keyword-discovery/cache.ts`: scoped TTL/coalescing/invalidation.
- `lib/keyword-discovery/export.ts`: CSV/XLSX và injection protection.
- `lib/keyword-discovery/job.ts`: resumable bounded read pipeline.
- `app/api/google/keyword-discovery/route.ts`.
- `app/api/google/keyword-discovery/[id]/route.ts`.
- `app/api/google/keyword-discovery/[id]/refresh/route.ts`.
- `app/api/google/keyword-discovery/[id]/export/route.ts`.
- `app/api/cron/keyword-discovery-refresh/route.ts`.
- `components/search/KeywordDiscoveryPanel.tsx`.
- `components/search/KeywordDiscoveryTable.tsx`.
- `components/search/KeywordEvidenceDrawer.tsx`.
- `docs/KEYWORD-DISCOVERY.md`.

### MVP — sửa

- `lib/google-keyword-planner.ts`: context, currency-safe metrics, batching/provenance; giữ wrapper compatibility.
- `app/api/google/keyword-volume/route.ts`: validation và metadata; deprecate misleading aggregate.
- `components/search/SearchTermsTab.tsx`: entry point và selected campaign/ad group context.
- `components/pmax/ThemesPanel.tsx`: review/export integration riêng.
- `lib/pmax/themes.ts`: evidence quality metadata cho read path; không thay writes ở MVP.
- `lib/jobs/types.ts`, `lib/jobs/registry.ts`: manual disabled refresh descriptor.
- `lib/i18n/messages/vi/google.ts`, `lib/i18n/messages/en/google.ts`: labels/states.
- `README.md`, `docs/ARCH.md`, `docs/ROADMAP.md`: capability và release-state thật.

### Opt-in writes — thêm mới

- `lib/keyword-discovery/approval.ts`.
- `lib/keyword-discovery/execution-store.ts`.
- `lib/keyword-discovery/execution.ts`.
- `lib/keyword-discovery/reconcile.ts`.
- `lib/keyword-discovery/migrations/001-keyword-execution.sql`.
- Các route `validate`, `approve`, `apply`, `executions`, `reconcile`, `undo` dưới session path.
- `components/search/KeywordExpansionReviewDialog.tsx`.

### Opt-in writes — sửa

- `lib/search/controls.ts`: tái dùng operation/readback/undo primitives, thêm protected discovery execution path.
- `lib/writes/feed.ts`: đưa execution đã xác minh vào feed/outcome.
- `lib/pmax/themes.ts`: adapter riêng chỉ khi PMax write slice đạt gate.
- `app/api/google/keywords/add/route.ts`, `app/api/google/search/controls/route.ts`: compatibility delegation cho discovery calls, regression bảo vệ callers cũ.

Không sửa budget coordinator/approval-store để mở guard. Không sửa global tenant semantics trong feature này; nếu test chứng minh cần sửa thì tạo patch RBAC riêng với impact review.

## UI brief

Tool nội bộ cho marketer/analyst/admin; ba việc: xem cơ hội, hiểu evidence/limitations, chọn đích và export. Giữ stack/components/tokens hiện hữu; một bộ Lucide, SWR, Tailwind và các `components/ui/*`, không thêm UI library.

Flow: chọn company → campaign → target/context → discovery → lọc candidates → evidence drawer → export. PMax dùng tab/panel themes riêng.

Bảng hiện text, source, target, existing state, observed performance, planner metrics, reason và missing evidence. Có tải/rỗng/lỗi/partial/stale/no permission. Unknown hiển thị “chưa có dữ liệu”, không zero.

Reuse thiết kế Search workspace và PMax ThemesPanel làm tham chiếu chính; không cần tải asset bên ngoài. Giữ CSS tokens sẵn có, không tạo palette mới. Wording mới đánh dấu đề xuất chờ BA duyệt trong i18n.

Kiểm bàn phím, focus, label, contrast, bảng ở 375/768/1280px; số căn phải và đơn vị rõ. Không dùng chart trang trí hoặc phần trăm “AI confidence” không có định nghĩa.

Prompt triển khai UI: “Mở rộng SearchTermsTab bằng panel discovery dùng components/ui và tokens hiện hữu; luôn hiển thị company/campaign/ad group/range/source/read time; hỗ trợ partial/stale/unavailable; chỉ có review/export trong MVP; PMax không có keyword match type.”

## Test Plan

Các tests đã đọc là bằng chứng về pattern, **chưa chạy trong lần khảo sát**:

- Connector/account binding: `tests/google-health-binding.test.ts:33`, `:57`.
- Execution guard không được bị tháo: `tests/automation-execution-guard.test.ts:30`.
- Approval tampering và readback mismatch: `tests/provider-apply.test.ts:10`, `:29`.
- Vitest node environment/alias: `vitest.config.ts:4`.

Thêm tests:

| File | Coverage chính |
|---|---|
| `tests/keyword-discovery-plan.test.ts` | nguồn candidates, objective basis, null/zero, no fabricated metrics, variant grouping |
| `tests/keyword-discovery-context.test.ts` | targeting/currency/timezone/channel, parent membership, IDs lớn |
| `tests/keyword-discovery-collect.test.ts` | paused/negative inventory, pagination/caps, source partial, query dedupe |
| `tests/keyword-planner-contract.test.ts` | SDK v23 shapes/enums, seed batching, close variants, missing metrics, currency |
| `tests/keyword-discovery-access.test.ts` | tất cả roles × MBC/MBI × ALL/generic scopes; module OFF; opaque ID access |
| `tests/keyword-discovery-route.test.ts` | schemas, conflicts, sanitized errors, authorization trước provider call |
| `tests/keyword-discovery-store.test.ts` | concurrent revisions, corruption fail-closed, atomic writes, retention |
| `tests/keyword-discovery-cache.test.ts` | account rebind, seed/context changes, TTL, tenant isolation |
| `tests/keyword-discovery-export.test.ts` | snapshot integrity, CSV injection, nulls, provenance, no secrets |
| `tests/keyword-discovery-job.test.ts` | pause/default OFF, timeout/resume, no mutations, bounded retries |
| `tests/keyword-discovery-ui.test.tsx` | loading/empty/error/partial/stale, selection reset, accessibility, export |
| `tests/keyword-expansion-execution.test.ts` | opt-in gate, expiry/tamper, parallel claims, unknown outcome, no replay |
| `tests/keyword-expansion-readback.test.ts` | parent/text/match/status mismatch và reconciliation |
| `tests/keyword-expansion-undo.test.ts` | only owned resources, external edits, repeated undo, readback |
| `tests/pmax-theme-discovery.test.ts` | không match type/CPC, cap, no per-theme fabricated performance |

Dùng fake provider và fixture normalized; tests không đọc credentials thật. Race/crash tests dùng temporary persistence và nhiều process khi kiểm cross-process claim.

Khi được giao implementation: focused Vitest → regression connector/approval/controls → typecheck với `--incremental false` → lint/GAQL date checks. Build/E2E chỉ trong implementation scope sau này. Provider contract/live read smoke phải là bước riêng có evidence; supervised writes chỉ sau gate và đúng đích được phép.

## Milestones và implementation-ready backlog

**Ước lượng tạm thời**, đơn vị ngày công cho một developer, chưa phải cam kết deadline; có thể thay đổi sau audit SDK/provider và thống nhất BA.

| Mốc | Backlog, phụ thuộc và exit criteria | Ước lượng |
|---|---|---:|
| M0 | Chốt objective, targeting semantics, access matrix; kiểm SDK fields/pagination; mapping plan overlaps | 1–2 |
| M1 | Contracts, scoped collector, inventory/negatives, planner context/provenance, tests unit/route | 3–4 |
| M2 | Session/cache/job/export; retry/completeness/retention tests | 2–3 |
| M3 | Search UI + PMax review riêng, i18n, accessibility và integration QA | 3–4 |
| M4 | Read-only pilot, limitation review, docs và release evidence | 1–2 |
| M5 | Durable approval/claim/schema, protected Search adapter, crash/idempotency/reconcile/undo tests | 5–8 |
| M6 | Supervised Search write pilot, rollback drill; PMax write slice riêng nếu được giao | 2–3 |

MVP M0–M4: **10–15 ngày công**. Search opt-in writes M5–M6: **7–11 ngày công bổ sung**. Chưa gồm lịch chờ quyền/provider/BA hoặc market research của main.

Thứ tự bóc task:

1. Access/context contracts và tests tenant/channel.
2. Inventory/negative collector có completeness.
3. Planner context/currency/batching.
4. Candidate engine + provenance.
5. Session/cache/revision API.
6. Export và formula-injection safety.
7. Refresh job có checkpoint/default OFF.
8. UI Search; PMax review/export riêng.
9. Read-only pilot và documentation.
10. Durable write authority + reconciliation.
11. Search adapter/readback/undo.
12. Supervised write acceptance.

## Risks

- API field compatibility/gateway Planner chưa được live chứng minh.
- Provider reporting/privacy filtering làm observed search terms không đầy đủ.
- Broad/phrase semantic coverage không thể kết luận bằng string matching.
- Conversion lag và goal khác nhau làm CPA ranking sai.
- Company/account binding thay đổi trong lúc session còn tồn tại.
- File-backed store và in-process locks không đủ cho nhiều executors.
- Provider timeout tạo unknown outcome; không có transaction xuyên Google và DB.
- Mở rộng keyword có thể đổi spend distribution dù không tăng budget.
- Legacy routes hiện hữu chưa tự động được nâng toàn bộ safety chỉ vì feature mới an toàn.

## Success Criteria

MVP đạt khi:

- Người có quyền đúng company khám phá và export candidates cho existing Search campaign/ad group.
- Mọi row có nguồn, scope, thời gian và trạng thái dữ liệu; metric thiếu giữ `null`.
- Không có provider mutation từ UI/API/job discovery.
- Inventory phân biệt paused, positive/negative, ad group và match type.
- Không chẩn đoán budget/rank/policy từ screenshot hoặc zero spend.
- PMax themes tách loại target và không có fabricated keyword metrics.
- Tests tenant isolation, partial failure, cache binding, export và UI pass với evidence thật.
- Tài liệu ghi đúng đã triển khai/chưa bật/chưa live-tested.

Opt-in writes chỉ đạt khi:

- Approval bind immutable diff và account context.
- Concurrent/replayed requests không tạo duplicate submission.
- Timeout/crash giữ unknown claim để reconcile.
- Success chỉ sau readback đầy đủ.
- Partial outcomes hiển thị từng item.
- Undo chỉ resource đủ provenance và precondition.
- Hard guard budget automation vẫn nguyên; live pilot và rollback có bằng chứng riêng.
