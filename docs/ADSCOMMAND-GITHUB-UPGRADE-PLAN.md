# AdsCommand — Plan tích hợp bài học từ GitHub vào vận hành Google + Meta

**ID:** ACR-2026-11-28 · **Trạng thái:** PROPOSED, chưa triển khai/enable.
**Đích:** repo ads-manager / sản phẩm AdsCommand. Baseline local HEAD lúc khảo sát: `ce1f330b80828e037ead9545489f40879a933d49`; working tree còn thay đổi Google credential của công việc khác, không sửa trong lượt này.
**Yêu cầu đã chốt với người dùng:** ưu tiên **vận hành Google + Meta**; đích là **người có quyền duyệt rồi tool mới áp dụng**. Không phải yêu cầu cài/chạy các repo, tự thay đổi quảng cáo hoặc deploy.

## 1. Context

AdsCommand đã có connectors, X-quang Search/PMax/Meta, search terms, Keyword Planner, creative brief, Inbox, jobs, báo cáo và các đường ghi. Vấn đề trọng tâm không phải thiếu số lượng agent/MCP mà là nối các module thành quy trình tin được, có quyền và có kết quả kiểm chứng.

Plan này là **addendum nghiên cứu/ưu tiên** của [ADSCOMMAND-UPGRADE-PLAN.md](ADSCOMMAND-UPGRADE-PLAN.md), **không thay roadmap bằng roadmap song song**. Dùng phase P1–P8 của tài liệu đó; gắn feature keyword vào P3/P4 và write gate P7. Trạng thái triển khai phải đọc từ evidence hiện tại, không suy từ việc đã có file hoặc test lịch sử.

### Bộ tài liệu

- [Review Noti chi tiết](NOTI-AGENT-ADS-STATIC-REVIEW.md): kiến trúc, safeguards, nguồn và đối chiếu code.
- [Ma trận sáu repo](ADSCOMMAND-GITHUB-RESEARCH.md): license, commit, capability, mức chứng minh và quyết định áp dụng.
- [Khảo sát thị trường keyword](KEYWORD-DISCOVERY-MARKET-RESEARCH.md): Google, Optmyzr, Opteo, Semrush, Ahrefs, SpyFu.
- [Spec kỹ thuật keyword](KEYWORD-DISCOVERY-TECHNICAL-PLAN.md): file/API/schema/test/rollback chi tiết.
- [Bản trao đổi với sếp](ADSCOMMAND-UPGRADE-EXECUTIVE-BRIEF.md): nội dung quản trị, không phải báo cáo đã triển khai.

### Nhãn bằng chứng

`DOCUMENTED`: tác giả/vendor mô tả; `CODE_OBSERVED`: đã thấy source, chưa chạy; `INFERRED`: đề xuất hoặc giả thuyết; `UNKNOWN`: chưa chứng minh. Không dùng stars, số agent hoặc lời quảng bá để chấm ROI/chất lượng. Không có benchmark runtime hoặc test suite được chạy ở lượt lập kế hoạch này.

## 2. Goal — một câu

Biến AdsCommand thành nơi người vận hành Google + Meta phát hiện việc cần làm bằng dữ liệu đáng tin, xem và duyệt đúng thay đổi, xác minh sau khi áp dụng, rồi theo dõi kết quả trong cùng một luồng, với keyword discovery là lát cắt Google đầu tiên.

## 3. Constraints

1. Giữ Next.js/TypeScript modular monolith và connectors hiện có; không thêm Python backend, remote MCP hoặc multiagent framework chỉ vì repo khác sử dụng.
2. Mặc định chỉ đọc/đề xuất; từng action kind mở ghi độc lập sau gate. Không dùng một boolean “bật AI” để mở toàn bộ quyền.
3. Quyền view/propose/approve/execute do server thực thi và bind company/account/object/action/revision; giao diện hoặc prompt không là security boundary.
4. Không kế thừa ngưỡng CPA, số conversion, phần trăm budget hoặc cadence của bên khác làm mặc định chuẩn. Policy điều chỉnh qua admin có version; BA/owner duyệt.
5. Không coi missing/stale/error là zero, conversions là đơn thật, organic KD là PPC competition, hoặc quảng cáo chạy lâu là bằng chứng có lãi.
6. Google Search keywords và PMax search themes khác target/contract; Meta không có keyword expansion tương đương Search.
7. Kiểm exact license/path/dependencies/NOTICE trước copy. Repo public không tự cấp quyền thương mại. Hosted service terms và repo license là hai scope khác nhau.
8. Không thay thế hoặc âm thầm tắt đường ghi cũ đang dùng trong lượt planning. Implementation phải có compatibility/migration và quyền enable riêng.
9. Không gửi dữ liệu nội bộ ra SaaS, thiết lập notifier/MCP, hoặc gọi API thật trong nghiên cứu này. Không chạy mã repo tải về.
10. Một beta chuẩn/app; không dựng stack nghiên cứu riêng. Khi implementation được giao, staging đúng đích được phép kiểm thử đầy đủ theo quyền dự án; không mang các giới hạn browser-read-only cũ của task khác thành cấm test staging mới.

## 4. Scope A–E

| Phần | Bao gồm | Không bao gồm giai đoạn đầu |
|---|---|---|
| A — Nguồn và hồ sơ nghiệp vụ | Auth/freshness/completeness; company, dịch vụ, goal/result-kind, currency/timezone, targeting, attribution lag | Đoán paid-order attribution từ tên campaign, thu thập PII không cần thiết |
| B — Chẩn đoán và cơ hội | Checklists Google/Meta; keyword harvest/discovery; coverage/negative conflicts; Inbox evidence | LLM tự chọn budget/bid/targeting; competitor profitability inference |
| C — Workflow vận hành | Owner, acknowledge/snooze, daily brief, observation, weekly report, monitoring/delivery ledger | Thêm chat agent/CLI scheduler chạy tự do hoặc kênh gửi không có owner |
| D — Duyệt và thực thi | Diff bất biến, preflight, approval, claim, quota/kill switch, readback, reconciliation/undo | Autonomous/full-auto, retry mutate khi chưa biết kết quả, copy nguyên remote MCP |
| E — Hỗ trợ nội dung và đo kết quả | Creative brief/review, landing-page checklist, experiments khi đủ baseline/sample | SEO suite toàn diện, ảnh/video generation mặc định, MMM, campaign launch tự động |

## 5. Audit Before Build

### 5.1 Những gì đã thấy và phải tận dụng

- Planner: [lib/google-keyword-planner.ts](../lib/google-keyword-planner.ts); hiện seed/context còn mặc định, cần currency-safe và processed-count.
- Search proposal/write: [lib/search/controls.ts](../lib/search/controls.ts); không tạo mutate path thứ ba cho discovery.
- PMax themes: [lib/pmax/themes.ts](../lib/pmax/themes.ts); giữ adapter riêng.
- Meta recommendation: [lib/meta/recommend.ts](../lib/meta/recommend.ts); đi từ chẩn đoán tới phiên xử lý/đo lường, không ghép keyword semantics.
- Meta pause: [lib/meta/adset-pause.ts](../lib/meta/adset-pause.ts); có check, validate, mutation log và read-after, nhưng còn cần đưa vào inventory/binding/unknown-outcome contract chung.
- Jobs: [lib/jobs/registry.ts](../lib/jobs/registry.ts), [lib/jobs/runner.ts](../lib/jobs/runner.ts); descriptor không chứng minh lịch thực chạy.
- Approval mới: [lib/automation/approval-store.ts](../lib/automation/approval-store.ts) giữ `EXECUTION_COORDINATION_UNVERIFIED`; guard này không chứng minh mọi write path của app đều bị khóa.
- Legacy Google budget optimizer còn direct mutate path: [app/api/automation/google/budget-optimizer/route.ts](../app/api/automation/google/budget-optimizer/route.ts). Chưa gọi route/chưa biết runtime schedule/auth thực. Đây là lý do inventory, chưa phải kết luận có hành vi sai trên production.
- Report tuần hiện có: [lib/reports/weekly.ts](../lib/reports/weekly.ts); mở rộng nguồn/evidence/outcome thay vì dựng report song song.

### 5.2 Deliverable audit bắt buộc trước mở writes

Tạo inventory mọi UI/API/cron/manual/MCP/internal service có thể ghi: provider, entity, action, caller, authorization, tenant binding, approval, validator, actual schedule, scope/caps, retry, audit, readback, undo, trạng thái runtime known/unknown. Bao gồm legacy job retired/manual, bulk route và internal calls, không chỉ nút UI.

- Test direct route/internal call không vượt permission/approval mới; actor từ session/service identity đáng tin, không từ body.
- Không tuyên bố “toàn app supervised” khi còn legacy write chưa được migrate hoặc explicit exception được owner chấp nhận.
- Không tháo hard guard budget coordinator để mở keyword feature. Dùng shared authority pattern và action-specific schema; không nhét keyword vào budget contract.
- Kiểm API v23 lifecycle và compatibility trong task riêng trước sunset dự kiến 02/2027, không nâng SDK ngầm trong feature.

### 5.3 Source adoption gate

Mỗi nguồn cần commit + exact path + license + provenance + dependency review + chủ sở hữu module nội bộ. Không cài skill toàn cục hoặc cho external MCP cầm token production để “thử nhanh”. Nếu thiếu license, chỉ nêu bài học khái quát và hiện thực độc lập; muốn copy cần xác nhận quyền riêng.

## 6. ONE Design Choice

**Giữ nền AdsCommand; thêm một lớp evidence/workflow có kiểu dữ liệu rõ, dùng adapter theo domain và authority server-side. Không dựng một “phòng agent” thứ hai.**

```text
Google / Meta / business sources
  → normalize + source quality + business context
  → deterministic domain checks / keyword discovery
  → Action Inbox + evidence detail
  → [read-only] export / external-action observation
  → [gated] immutable diff → human approval → durable claim
             → action-specific adapter → readback / uncertain reconciliation
  → baseline/checkpoints → weekly management report
```

LLM nếu dùng chỉ diễn giải dữ liệu đã qua gate hoặc soạn draft có review; không sinh provider metrics, nhận raw credential, mở quyền hoặc quyết định tiền. Tên campaign/ad text/landing content là dữ liệu không đáng tin, không được biến thành system instruction/tool arguments.

### 6.1 Hồ sơ dịch vụ và quy tắc cấu hình

Tận dụng Business Profile/product catalog/intent lexicon hiện có. Mỗi profile cần company, service IDs, website/landing allowlist, brand/competitor policy, excluded topics, geography/language, objective/result-kind, authoritative conversion source, lag và review owner. Unknown không tự điền giả.

Policy cần schema/version/audit và admin controls: tối đa candidate/request, TTL/cadence, sample rules, notify destination/quiet hours, approval expiry, allowed actions, count/risk caps. Secrets đi qua connector settings server-side; không nằm trong public profile.

### 6.2 Google keyword workflow — yêu cầu ban đầu

1. Chọn company → Search campaign → ad group → service profile; đọc status reasons, eligibility, budget/rank và targeting.
2. Tách `SEARCH_VOLUME_LIMITED` cấp campaign, keyword `Low search volume`, budget constrained và unknown. Cho phép nhiều nguyên nhân đồng thời.
3. Gộp nguồn: observed converting queries, existing keywords làm seed, user seeds và Planner ideas theo target. Landing URL seed theo API contract, chưa cần crawler riêng.
4. Inventory text + match + ad group + positive/negative + enabled/paused; xử lý shared/account-level negatives khi được API hỗ trợ đã xác nhận.
5. Phân nhóm: observed opportunity / exploration / already present / paused present / review required / blocked. Không tự tick tất cả.
6. Hiện riêng performance đã quan sát và estimated historical demand; không cộng close variants thành tổng nhu cầu duy nhất, không gán metrics cho AI-generated keywords khi chưa đo.
7. MVP review/export. Sau P7: exact batch nhỏ vào một target, preflight/diff/duyệt/claim/readback; PHRASE cần lựa chọn rõ; BROAD và negatives không thuộc write MVP.
8. PMax dùng theme review/export riêng theo asset group, không EXACT/PHRASE/BROAD; write theme là release slice riêng.

### 6.3 Meta workflow cùng chuẩn nhưng khác checklist

Ưu tiên measurement/goal/attribution window trước kết luận CPA/ROAS. Đọc cấp campaign/ad set/ad, phân biệt CBO/ABO và quyền budget owner; không biến paid social thành search keyword targeting.

Các loại việc đầu: tracking thiếu/khác currency, goal không phù hợp, view/click attribution cần review, delivery/learning/policy và audience comparison có đủ mẫu, creative fatigue là **giả thuyết có evidence** chứ không auto pause. Campaign names/creative performance không chứng minh lead quality hoặc doanh thu đã thu.

Meta read-only vào Inbox ngay khi nguồn đủ. Action write đầu tiên chỉ chọn sau capability inventory và test target; có thể đề xuất pause một ad set như pilot **nếu owner xác nhận phù hợp**, không mặc định mở vì code đã có. Budget/targeting/clone/launch ngoài pilot đầu.

### 6.4 Common proposal contract — PROPOSED

`proposalId`, `revision`, `company`, `provider`, `serverResolvedAccount`, `entityType/id/parentId`, `actionKind`, `sourceRefs`, `sourceReadAt/coveredRange/completeness`, `objectiveRevision`, `policyRevision`, `expectedBefore`, `requestedAfter`, `currency/unit`, `reasonCodes`, `missingRequirements`, `risk`, `expiresAt`.

- Không bắt tất cả stores dùng một schema lớn. Map contract vào Inbox/approval/observation hiện có, giữ domain payload tách kiểu.
- Approval bind server-built diff hash + tenant/account/entity/action/policy/source revision; thay đổi selection/binding/expected state làm approval cũ hết hiệu lực.
- `unknown`/`pending_verification` là trạng thái first-class sau timeout/readback lỗi; giữ claim, reconcile read-only, không tự gửi lại mutate.
- Readback kiểm parent và toàn bộ field đã duyệt; accepted receipt không đồng nghĩa đúng trạng thái hoặc đang serving.
- Undo là compensation có precondition, không phục hồi tiền đã chi/learning. Không ghi đè thay đổi ngoài tool.

## 7. Roadmap tích hợp — thứ tự làm, file và gate

Ước lượng dưới đây là **ngày công kỹ thuật sơ bộ**, không phải lịch giao hàng, không phải số cộng thêm vào mọi ước lượng plan cũ. Một full-stack DEV có QA/BA hỗ trợ; sai số cao cho provider/runtime. Re-estimate sau R0; không gán nhân sự cụ thể.

| Slice | Gắn phase cũ | Việc và file chính | Exit criteria | ET sơ bộ |
|---|---|---|---|---:|
| R0 — audit nguồn/quyền/reliability | P1 + chuẩn bị P7 | `docs/WRITE-CAPABILITY-INVENTORY.md` NEW, source register; kiểm connector/health hiện có, API version, actual schedules | Inventory đầy đủ đường ghi và runtime unknowns; không làm lại credential hotfix đang có; quyết định reuse/license từng exact path | 2–4 |
| R1 — ngữ cảnh + evidence + Inbox Google/Meta | P2/P3 | Mở `lib/inbox/*`, `lib/meta/recommend.ts`, `lib/search/recommend.ts`, health evidence; domain context dùng profile có sẵn | Marketer mở được việc → nguồn → đúng scope; partial/null/lag được giải thích; 0 provider mutations | 4–7 |
| R2 — keyword discovery read-only/export | P3/P4 | Theo spec keyword: `types/keyword-discovery.ts`, `lib/keyword-discovery/*`, discovery routes, Search panel, PMax review riêng | Campaign-target context đúng; paused/negative dedupe; nullable metrics, provenance, export, access/quota tests | 7–11 sau shared R1 |
| R3 — observation, delivery và report | P4/P5 | Mở `lib/reports/weekly.ts`, jobs/heartbeat; delivery ledger và observation theo plan gốc | Restart/overlap/delivery timeout có trạng thái thật; link đúng quyền; baseline/outcome/confounders nhìn được | 4–7 |
| R4 — supervised action pilot Google + Meta | P7 | Trusted ingestion/coordinator + action adapters, Search controls, selected Meta path; action-specific approval/execution | One approved diff → one claimed submission → verified readback hoặc reconciliation; race/crash/kill/undo drills đạt; legacy compatibility rõ | 8–14 |
| R5 — creative và landing support tùy chọn | P8 | Business Profile, creative brief/review; landing checklist, không suite SEO mới | Draft chưa review không publish; service claim/brand/destination review; có baseline trước experiment | 3–6 |

**Dự kiến phạm vi lõi R0–R4: 25–43 ngày công**, chưa gồm runtime blocker phát sinh, lịch chờ quyền/ops, policy/license clarification và UAT scheduling. Keyword plan độc lập trước đây 10–15 ngày MVP có phần context/session/UI chung; **không cộng lại** vào 25–43. Nếu thiếu nguồn lực, phát hành R1/R2 chỉ đọc trước; không ép xong toàn bộ để giao giá trị đầu tiên.

### Ba task triển khai đầu tiên — chưa tạo trên Factory

1. **ACR-T01:** capability inventory + license/source pin + đối chiếu credential task đang làm; deliver inventory/tests plan và list blockers, không sửa global auth tùy tiện.
2. **ACR-T02:** một Google và một Meta recommendation hiển thị evidence/context/source-quality trong Inbox end-to-end, chưa ghi provider.
3. **ACR-T03:** Google keyword session cho một Search campaign, inventory + Planner + review/export, provenance và tests partial/null/quota/company.

Team mk task tracking tùy chọn, không tạo task/milestone external chỉ vì đang soạn plan. Khi bóc task thật, dùng task-et và mapping đúng project đã xác nhận, không tự gán sang project khác.

## 8. UX plan

**Brief:** tool nội bộ; marketer/ads specialist và người duyệt; ba việc chính: biết cần xử lý gì, hiểu vì sao, duyệt và theo dõi. Giữ stack/tokens/component library/icon sẵn có, tiếng Việt, bảng dày vừa phải và hỗ trợ sáng/tối theo app.

**Tham chiếu:** local Inbox + Search/PMax workspace làm hai nguồn bố cục; shadcn/ui là tài liệu component khi thiếu. Không sao chép giao diện/thương hiệu vendor, không thêm thư viện chart/icon/design mới.

**Token:** tái dùng CSS variables hiện có ở `app/globals.css`; thang khoảng cách bội 4px, chữ nội dung 14–16px, số tabular/căn phải, semantic status không chỉ dựa màu. Không tạo palette rời. Font phải thử chuỗi tiếng Việt có dấu.

**Components:** Company/Campaign context header, evidence status, filterable candidate/action table, evidence drawer, diff review dialog, approval status, execution timeline và reconciliation notice. Không cần chart mới để đưa quyết định đầu tiên; nếu bổ sung chart phải nạp skill dataviz trước triển khai.

**States cho mọi màn:** loading, empty thực, no connection, forbidden, unsupported, partial, stale, quota/rate-limit, error; riêng write có expired/conflict/claiming/submitted/unknown/pending verification/applied/undo conflict. Không render unknown thành 0 hoặc thông báo xanh chung.

**Wording:** tất cả câu mới trong i18n, ghi `[ĐỀ XUẤT — chờ duyệt]` trong tài liệu review của BA. “Đã gửi yêu cầu” khác “Đã xác minh thay đổi”.

**Prompt triển khai sẵn dùng:** “Mở rộng Inbox và panel Search/PMax hiện có, giữ token/components/icon của AdsCommand. Luôn hiện company, account/campaign/target, kỳ dữ liệu, nguồn và readAt; đưa missing/stale/partial thành trạng thái rõ. MVP chỉ review/export. Không tạo số liệu mẫu trên runtime, không gán Search match type cho PMax, không có nút apply trước capability gate. Thêm bàn phím/focus/label và test 375/768/1280px.”

Mockup clickable cần có đủ empty/error trước handoff BA→DEV, theo `/mockup` khi giao dựng; **chưa dựng/publish mockup trong lượt plan**. Không tự đánh dấu handoff-ready khi thiếu 6-item package và mockup.

## 9. Test Plan

| Nhóm | Ca phải đạt | Bằng chứng sau implementation |
|---|---|---|
| Tenant/permission | MBC/MBI, role, cross-account/parent, export/history/job/detail, forged IDs | Unit + route-to-store integration; deny trước provider call |
| Source quality | null ≠ 0, partial/pagination/429, stale, conversion lag/goals, currency/micros/timezone | Contract fixtures + fault injection, source/readAt đúng |
| Keyword | >20 seeds không cắt âm thầm, paused/existing/match/negative conflict, variant mapping, no summed unique volume | Planner contract + candidate/export/UI tests |
| PMax | Theme≠keyword; không fake per-theme conversion, cap checked lại | Domain contract tests |
| Meta | Campaign/adset/ad và CBO/ABO, objective/window/sample, status conflict và last-active safety của pilot action | Unit/adapter/regression tests, scoped staging proof |
| Read-only | UI/API/job/export discovery và observation gọi 0 mutations | Adapter spies + route E2E theo đúng cửa UI |
| Approval | Tampering/expiry/revoke/stale diff/policy/connection binding, pause-only từ chối ACTIVE | Server-level tests gọi trực tiếp, không chỉ test UI |
| Execution | Hai workers, replay, restart, crash trước/sau mutate, partial và uncertain result | Durable persistence race/crash tests; không retry write mù |
| Readback/undo | Field/parent mismatch, external edit, repeated undo, tool-owned-only | Adapter integration + staging rollback drill |
| Monitoring | Scheduled≠ran≠delivered, dedupe/cooldown, quiet hours, missing recipient, unknown send | Fake clock + real temp ledger + staging delivery đúng kênh được giao |
| Data security | Token/URL credentials/PII redaction, CSV formula injection, untrusted prompt text | Negative tests và output inspection |
| UX | Loading/empty/error/partial/forbidden, keyboard/focus/contrast, 375/768/1280px | Click-through bản build trên canonical staging sau xác minh target |

Chạy focused Vitest rồi regression liên quan, typecheck và lint; đọc Next.js version guide trước code. Test suite xanh không tự chứng minh provider/live UI. Test staging ghi/xóa khi cần nằm trong scope được giao sau này và phải xác minh đúng DB/volume/integration target, phối hợp beta dùng chung và dọn fixture. Production writes cần ủy quyền vận hành riêng.

## 10. Success Criteria và pilot

### Tiêu chí giao phần mềm có thể quan sát

- Mỗi action có đúng company/account/target, bằng chứng, kỳ/readAt, reason và dữ liệu thiếu; không có metric bịa.
- Người dùng đi hết nguồn → Inbox → detail → export/observation trong luồng chỉ đọc; mutation count bằng 0.
- Người duyệt chỉ duyệt immutable diff còn hiệu lực; apply không nhận raw provider operations từ browser.
- Không một retry/replay/crash test nào tạo duplicate known submission; unknown giữ reconciliation, không fake success.
- Report phân biệt proposed/approved/submitted/verified/externally recorded/observed; gửi lỗi không nói đã gửi.
- Legacy exceptions được inventory và review trước tuyên bố coverage supervised toàn app.

### Chỉ số giá trị cần đo, chưa đặt số hứa trước

Đo baseline trong tuần đầu pilot: thời gian rà account và làm report, số việc có evidence dùng được, tỷ lệ đề xuất được nhận/bỏ và lý do, false-positive rate, duplicate notifications, stale jobs, executions unverified và thời gian xử lý.

Với keyword: theo dõi impressions/clicks/new observed relevant queries cùng conversion quality/CPA/ROAS hợp lệ và spend waste. Không dùng số keyword thêm hoặc impressions đơn lẻ làm KPI chính. Quan sát 3/7 ngày cho workflow, 14/28 ngày hoặc đủ mẫu/lag cho hiệu quả. Ngưỡng kinh doanh/chất lượng do owner chốt **sau baseline**, không bịa phần trăm tiết kiệm.

Before/after giữ confounders (budget/creative/tracking/promo/seasonality); không gọi causal uplift khi không có thiết kế experiment phù hợp. Thiếu mẫu → inconclusive. Việc thiếu ROI proof không chặn phát hành read-only có acceptance kỹ thuật đạt.

## 11. Rollout / rollback

- Rollout theo company/provider/action kind, mặc định OFF capability mới, không override quyền chức năng cũ bằng cấu hình ngầm.
- Thứ tự: read-only fixtures → canonical staging thật → một scope pilot → review → mở rộng. Không tạo beta riêng.
- Kill switch server-side recheck sát write, chặn approval/claim mới; reconciliation vẫn đọc được. Không dùng sửa prompt làm emergency stop.
- Rollback UI/job/feature bằng version/flag; giữ sessions/audit/claims/DB, không `down -v`, không reset tiền/budget hoặc undo toàn bộ provider snapshot.
- Action compensation chỉ khi permission/current-state/provenance phù hợp; đổi ngoài tool → conflict/manual review.
- Preview nếu bật trong implementation có timeout tối đa 4 giờ và dừng khi xong; staging theo TTL/labels/restart policy chuẩn. Lượt này không bật dịch vụ nào.

## 12. Quyết định còn mở — không chặn hoàn thiện plan

Đã chốt Google + Meta, supervised. Cần chốt lúc triển khai: người duyệt và có cần khác người đề xuất cho action tiền; pilot company/account/service; số account/quota và lịch kiểm; kênh nhận thông báo (ưu tiên đánh giá Teams đang có, không tự thêm Telegram); mục tiêu kinh doanh/source conversion; nguồn lực và mốc mong muốn; quyền reuse exact paths thiếu license.

Không cần đưa token, customer data hoặc secret vào chat để trả lời. Chưa có thông tin thì giữ capability liên quan OFF/UNKNOWN, không đoán giá trị.

## 13. Báo cáo hoàn tất planning

- Đã làm: static source research, đối chiếu baseline/code trọng yếu, khảo sát official keyword docs, lập source matrix/technical plan/management brief.
- Không làm: install/run upstream code, live Google/Meta probes, benchmark SaaS, triển khai feature, deploy, thay quyền/cấu hình ads, gửi notification, tạo task external hoặc commit/push.
- Tệp thay đổi: chỉ thêm tài liệu mới; thay đổi credential có sẵn được giữ nguyên.
- Verification: main đối chứng các nhận định trọng yếu của worker; link/path/format kiểm tĩnh. Không báo tests PASS vì không chạy tests ứng dụng trong lượt docs.
- Playbook v2: dùng skeleton được ghi nhận (Context/Goal/Constraints/Scope A–E/Audit/ONE Design/Test/Success). Hai đường dẫn playbook gốc/cũ đã thử không còn tồn tại; không tuyên bố đã đọc nguyên bản §7 trong phiên này.
