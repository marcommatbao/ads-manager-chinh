# R0 — Write capability inventory

Ngày 28/11/2026. Phạm vi: kiểm tra tĩnh local AdsCommand; **CODE_OBSERVED**, không phải chứng nhận production hoặc mọi đường ghi đều supervised. Runtime của tất cả hàng dưới đây là **UNKNOWN**. Không gọi provider, không đọc `.env`, kho settings/credentials, dữ liệu nghiệp vụ hoặc file keyword mới của worker khác; không chạy test/build, cài dependency, bật dịch vụ hay thay cấu hình. Chỉ hai tài liệu R0 được tạo.

## Phương pháp và giới hạn

Đọc AGENTS.md, CLAUDE.md, ADSCOMMAND-GITHUB-UPGRADE-PLAN.md, ADSCOMMAND-RESEARCH-SOURCES.md và ADSCOMMAND-GITHUB-RESEARCH.md. Dùng danh sách file **đã tracked** từ `git ls-files` để tránh file mới đang phát triển; tìm sink Google SDK, Meta HTTP/wrapper, guarded mutation, internal executor; tìm non-GET handlers trong nhóm liên quan và UI caller. Không dựa vào working-tree status để suy chủ sở hữu. Evidence là working copy tại lúc đọc, có thể khác HEAD hoặc đổi sau audit; main phải đối chiếu lại khi tích hợp.

Appendix ghi toàn bộ bề mặt tìm được theo bộ lọc này, bao gồm candidate để không bỏ sót delegate/bulk/legacy. Một HTTP POST có thể chỉ là Graph batch đọc, validate, AI request hoặc ghi local; không tự kết luận đó là provider mutation. Regex không là call graph hoàn chỉnh: dynamic dispatch, aliases, dependency internals, external scheduler và file chưa tracked chưa được chứng minh. Các dòng có auth/company chỉ là vị trí evidence, không chứng nhận object/account binding đã đúng. Không claim exhaustive runtime proof.

## Bản đồ capability và contract

| Nhóm / action, entity | Caller và binding / approval | Preflight, reliability, audit, undo / khoảng trống |
|---|---|---|
| Google + Meta campaign status và daily budget, Meta ad set status/budget | UI campaign routes → `lib/campaigns/mutations.ts`; MCP cùng service. Session role/company; Google customer theo company, Meta owner resolver. Direct UI không yêu cầu approval store mới. | `lib/campaigns/mutations.ts:70` validate-only tùy chọn; `:73` write budget thật. Budget bounds/collision warning không phải claim độc quyền. Đọc trước + mutation log có; chưa chứng minh readback đủ field hoặc durable unknown-outcome trên mọi nhánh. |
| Google legacy keywords add/negative, manual bids, RSA edit, dayparting/ngram | API Google trực tiếp hoặc guardedMutate; company + role nằm từng handler (appendix). Entity gồm campaign/adgroup criterion, ad, schedule. | Guard `lib/write-guard.ts:49` validate, `:51` confirm, `:52` file lock, `:56` mutate, `:67` undo. Lock/log không chứng minh durable pre-submission claim hoặc ownership-aware compensation; kiểm từng caller. |
| Google audit auto-fix + Improvements apply/bulk/undo | `app/api/google/audit/auto-fix/route.ts:196`, `:313`; `app/api/improvements/apply/route.ts:62` exported `applyOne` và `:313` POST. Budget, target CPA, device bid, keyword pause/CPC/negative, tùy action switch. | `applyOne` không nhận SessionUser: caller phải giữ quyền/company/account/entity. Handler có company check `:336`, bulk `:464`; chưa chứng minh internal caller không vượt auth hoặc resource name chéo account. Undo log `:473`; audit/undo coverage khác action. |
| Search controls keyword add/pause và campaign negatives | `app/api/google/search/controls/route.ts:47` yêu cầu can_edit, `:51` company; `:61` rebuild proposals server-side; giới hạn selection 300 ở `:60`. Confirm typed không phải approver độc lập. | `lib/search/controls.ts:145`–`:149` batch + validate; `:166` readback resource/status; `:176` undo. Chưa bind approval revision/hash và durable claim; readback status không tự chứng minh text/match/parent đầy đủ. |
| Search split + clone assets + RSA | `lib/search/split.ts:318` validate, `:335` create campaign/budget; `:390` enable/pause; `:395` pause moved keywords; `lib/search/split-assets.ts:168` clone; `lib/search/rsa.ts:132` validate / `:136` update / `:153` undo. | Company-scoped adapter; authorization ở route. Có multi-step/partial outcome, source budget `split.ts:107`; compensation cần kiểm trạng thái mới và provider receipts, không coi all-or-nothing toàn workflow. |
| PMax controls/assets/cleanup/themes/new asset group/signals/geo experiments | Route family `/api/google/pmax/*`; keywords negatives, URL expansion, webpage/age/placement exclusions; asset links/text, search themes, lifecycle customer mode, experiment geo. Không dùng Search keyword semantics cho themes. | Các service appendix có validate, confirm, local logs, readback/undo theo module; không đồng nhất action approval/claim. Lifecycle mode `lib/pmax/signals.ts:132` là sink riêng ngoài mutateResources. Auto controls/experiment cron là entrypoint riêng. |
| Google launch Search/PMax + image upload + rollback selftest | `/api/google/launch/{search,pmax}` nhiều phase; precheck là route riêng, không chứng minh mọi apply đã dùng cùng precheck revision. Campaign/budget/adgroup/assets/criteria/goals. | Search `:347`, PMax `:369` mutate phase đầu; PMax `:846` enable; `lib/google-launch-rollback.ts:54` remove compensation; selftest route `:208` tạo thật. Không gọi selftest trong audit. Multi-phase partial writes và orphan cleanup cần gate riêng. |
| Meta audience comparison pause | `app/api/meta/audience-compare/pause/route.ts` route binding; `lib/meta/adset-pause.ts:19` chấm lại eligibility, `:39` internal service. | `:40` đọc campaign/adsets, `:44` validate, `:46` write, `:48` log, `:54` read status. Readback trả after chưa tự chứng minh `PAUSED`; helper nhận row/company/actor, quyền phải được caller bảo đảm; không có durable approval claim trong helper. |
| Meta A/B audience + case executors | `lib/meta/ab-audience-exec.ts`, `lib/case/execute-meta.ts`, `lib/case/meta-new-adset.ts`, case execute route/service; tạo/clone adset/ads, budget/targeting, enable/pause và end/undo. | Có domain-specific preflight và expected-state checks; kiểm case execution idempotency riêng, không suy có coordinator toàn app. Cron auto-stop là caller ghi khác UI. |
| Meta launch/creative/toggle/retry + audiences | Creative pipeline → `lib/meta/launch.ts`; toggle có thể đi qua campaign/adsets/ads; upload image; website/custom/lookalike audience + user upload. | `app/api/audiences/create-lookalike/route.ts:52`, `:77`, `:112` ba write stages; `lib/meta/launch.ts:305` retry create-adset. Phải phân biệt lỗi bị từ chối chắc chắn với timeout không rõ kết quả; đừng retry create mù. Audience/customer payload không được đọc trong audit. |
| Google optimizer legacy + automation Google | `app/api/automation/google/budget-optimizer/route.ts:86` GET, `:87` cron auth, `:96` iterate company registry, `:235` direct mutate. `lib/automation-google.ts:232`, `:274` là service sink khác. | Recent mutation guard `:226` không thay human approval; descriptor manual_only không vô hiệu route/internal call. Chưa biết enabled/runtime/actual company accounts. Không tắt chức năng trong R0. |
| Meta NBA/rules/sim/apply + improvements cron | `/api/cron`, `/api/cron/automation-sim-apply`, `/api/automation/auto-apply`, automation audience apply, `lib/automation-engine.ts`, `lib/nba/auto-apply.ts`, `lib/automation-sim/apply.ts`, `lib/auto-apply-runner.ts`. | Policy/env controls + simulation khác immutable human approval. `/api/cron/route.ts:124` autoApply caller; `/api/cron/improvements-auto-apply/route.ts:117` gọi applyOne. Giá trị flags và hành vi live UNKNOWN. |
| Measurement / conversion delivery | `/api/measure/google-fix`, GTM fix/undo; `lib/leads/quality.ts` Google uploads; real-order sync → `lib/conversions/meta-capi.ts` pixel events. Không chỉ campaign mutate mới là write. | `meta-capi.ts:21` max attempts 3, `:58` enqueue, `:88` sendQueue; acceptance/event id không chứng minh attribution hay business outcome. GTM draft/publish, Google conversion settings có account/workspace scope riêng; kiểm consent/dedupe/retention ngoài audit này. |
| Write history/undo và outcomes | `/api/write-log`, `/api/writes/undo`, controls undo, cases, MCP undo; đọc history không ghi provider; compensation thì có. | `app/api/writes/undo/route.ts:50` company, `:58` planUndo đọc current, `:68`–`:73` delegate mutation. Không thể hoàn lại spend/learning; restore phải từ chối external changes, thiếu provenance → manual review. |
| MCP write và launch | `app/api/mcp/route.ts:31` transport, `lib/mcp/tools/write.ts:180` apply_change; key/user/company scopes ở auth/tools; proposal expiry/fingerprint. | `write.ts:187` confirm, `:189` daily cap, `:192` fingerprint, `:194` apply rồi `:195` markUsed: khoảng crash/concurrency cần kiểm claim trước mutate. Conversation approval mô tả trong tool không tự chứng minh trusted human event. Negatives/case/launch/status/budget/undo cùng bề mặt. |
| New budget approval / coordinator | `lib/automation/approval-store.ts:65` executeStoredApproval hard guard `EXECUTION_COORDINATION_UNVERIFIED`; observe route không apply. `lib/automation/provider-apply.ts:23` adapter-level helper vẫn là internal write capability. | Helper checks expiry/key/current budget `:29`–`:42`, set `:46`, readback `:48`; không tự claim. SQLite coordinator `execution-coordinator.ts:209` claim; `:259` outcome, `:285` reconciliation. Không chứng minh trusted ingestion/adapters/deployment hay atomicity với JSON approval store. Giữ guard. |

## Authorization và account boundary dùng chung

Session được resolve lại theo member trong `lib/auth.ts` (appendix references); role/company helpers ở `lib/permissions.ts:150`, `:155`. Không dùng body actor làm authority. `lib/cron-auth.ts:50` kiểm header bearer, production thiếu/placeholder secret bị từ chối; development thiếu secret có thể allow (`:53`). Cron credential không là human approval hoặc company-limited user. Google account resolver và Meta node owner phải kiểm cả parent/resource name; company label hoặc campaign-name inference không đủ cho action mới. Không đọc cấu hình thực nên account IDs/scopes/token health/permissions hiện tại đều UNKNOWN.

`lib/mutation-guard.ts` chỉ là coordination qua lịch sử/cooldown; không phải durable exclusive claim bao phủ keyword, launch, audiences, conversion hoặc mọi write. Undo cũng phải qua quyền/approval/precondition thích hợp, không coi đó là đường bypass.

## Schedule descriptor so với startup code

- Registry `lib/jobs/registry.ts` mô tả auto/manual_only/retired, endpoint, risk, cadence; retired là metadata, không chứng minh route bị chặn.
- `docker-entrypoint.sh:89` main NBA 6 giờ; `:94` AB auto-stop; `:95` improvements; `:103` tick mỗi phút; `:136` start crond, lỗi vẫn tiếp tục (`:137`); `:152` exec Node. `Dockerfile:83` có dcron, `:94` spool. Đây là wiring trong source, không chứng minh image hiện chạy dùng entrypoint này.
- `lib/jobs/tick.ts:12` danh sách endpoint đã có crontab; `:45` auto jobs chưa nằm danh sách được tick chọn theo cron expression. Vì thế không có dòng riêng trong entrypoint **không** đồng nghĩa job không chạy.
- `/api/cron/tick` + runner/manual trigger/recover là caller gián tiếp; appendix chứa evidence. Catchup `lib/jobs/catchup.ts:30` chỉ low-risk auto; descriptor/risk không thay kiểm action ở sink.
- Google budget optimizer được registry đánh manual_only; startup không có dòng riêng cho optimizer. Không có evidence runtime route chưa từng gọi, không có external scheduler, hoặc không thể trigger tay.
- Main cần xác minh canonical stack/image commit, entrypoint/crontab thực (không in token), replica/overlap/locks, timezone, flags, heartbeat/history và external schedules. Không thực hiện các bước runtime trong R0.

## Dependency / source adoption

**Không cần third-party install cho R0 hoặc các lát cắt read-only ban đầu R1/R2 theo dependencies hiện có**: `package.json` đã có Next/TS, google-ads-api ^23, zod, axios, MCP SDK, UI libraries; Meta dùng HTTP wrappers. Đây là đánh giá từ code, không phải kết luận lockfile/installed versions/API compatibility/security đã đạt. Không cài skill/MCP/SDK/service/Python mới. Google v23 lifecycle cần task riêng; Meta source default v26 ở `lib/meta/graph-version.ts:21`, override `:24`; runtime API version UNKNOWN, comment lịch sử không phải live probe.

Source register là DOCUMENTED snapshot, chưa xác minh upstream lại trong R0. `docs/ADSCOMMAND-RESEARCH-SOURCES.md` và `docs/ADSCOMMAND-GITHUB-RESEARCH.md` giữ commit pins; không sửa chúng. Reuse local connectors/jobs/UI/approval contracts trước. Noti GitHub thiếu LICENSE rõ → không copy code/prompts/assets; hosted terms là scope khác. marketing-skills thiếu LICENSE artifact dù README claim MIT → chặn copy. Sivi phần Coming soon không là capability đã chứng minh. Ryze remote manifest không có server source, không cấp external service token. OpenAdKit MIT vẫn cần exact path/NOTICE/transitive review. claude-seo MIT root có FLOW CC BY 4.0 riêng → attribution/path review trước copy. Meta SDK custom Platform license không gọi permissive MIT. Opteo MIT/upstream TS hiện có không tự cho phép upgrade; Trigger root Apache không thay dependency/NOTICE review. **Không nguồn ngoài nào được copy hoặc cài trong R0**; không có license blocker cho hai tài liệu và hiện thực độc lập dùng local code, nhưng reuse upstream chưa qua exact-path gate vẫn blocked.

## Rollout gate matrix — đề xuất, chưa enable

| Gate / slice | Evidence bắt buộc trước rollout | Trạng thái R0 |
|---|---|---|
| R0 static inventory | Surface, legacy/internal/cron, source/license decisions và unknowns | Tài liệu tạo; main cần review evidence và phần chưa trace |
| R1 evidence/Inbox read-only | source quality, company/account isolation, null/partial/lag handling, 0 mutation, focused tests main chạy | UNVERIFIED; không đánh giá worker khác |
| R2 keyword review/export | đúng Search target, negatives/paused inventory, provenance, quota/access tests, no provider writes | UNVERIFIED; không đọc implementation đang phát triển |
| R3 jobs/observation | canonical runtime schedule/heartbeat, overlap/restart/delivery ledger, reconciliation read-only | UNKNOWN runtime |
| R4 per-action Google pilot | owner chọn company/account/action; immutable diff binding/revision/expiry; trusted approver; durable claim/caps/kill recheck; validate; full readback/unknown handling; undo conflict; bypass/race/crash tests | BLOCKED cho capability mới; không sửa quyền legacy |
| R4 Meta pilot riêng | owner xác nhận action, ad account/parent/CBO-ABO, cùng authority/reliability gate và platform-specific validation | BLOCKED cho capability mới |
| Mở rộng / production | compatibility hoặc explicit legacy exception inventory, staging canonical tests, security/ops approval đúng scope, API/license review, rollback giữ audit/claims | Chưa được chứng minh; R0 không deploy |

## Remediation ưu tiên — chỉ ghi nhận

1. **P0 — main xác minh runtime + compatibility ownership:** canonical stack/commit/entrypoint/replicas/flags/schedules; lập action owner và legacy exception, đối chiếu Google credential task riêng mà không sửa nó. Deliver runtime evidence đã redacted; không suy flags từ source.
2. **P0 — authority theo action:** map mọi route/internal/MCP/cron ở appendix sang view/propose/approve/execute và server-resolved company/account/entity/parent; test direct/internal bypass, stale/revoked session/approval, forged actor, cross-account resource names. Đặc biệt exported applyOne/provider helper và cron direct mutate.
3. **P0 — durable submission:** claim trước external write, immutable diff/policy/source hash, atomically consume authorization + quota reservation; unknown/timeout giữ claim, reconcile read-only, không retry mutate chưa biết kết quả. Giữ hard guard budget coordinator; action schema keyword riêng.
4. **P1 — MCP concurrency:** chuyển apply-before-markUsed thành durable per-proposal claim; kiểm hai request song song, crash sau provider accept trước mark, daily cap race; không coi confirm string là audit human approval đầy đủ.
5. **P1 — readback/undo:** verify account/parent + toàn bộ approved fields; partial batches/multi-phase launch có item receipt/outcome; compensation expected-current/provenance, từ chối external edits; không đánh done chỉ vì HTTP accepted.
6. **P1 — schedules:** test main cron + tick fallback + manual/recover + retired endpoint semantics; review high-risk auto jobs trước mở supervised mới; không tắt legacy âm thầm. Dedupe overlap nhiều replica, heartbeat và lost-response recovery.
7. **P1 — provider/version/privacy:** Google v23 lifecycle và actual resolved version; Meta override/version/scopes; audience/CAPI data minimization/consent/dedupe và retry contract. Không dùng benchmark/test lịch sử làm evidence hiện tại.
8. **P2 — source reuse:** trước copy ghi SHA + exact path + license/NOTICE/transitive/terms + owner; nguồn thiếu license chỉ học capability và hiện thực độc lập. Không cài third party nếu local stack đáp ứng.

GTM riêng: `lib/measure/gtm-fix.ts:142` validate path xóa workspace đã tạo; `:150` tạo version và `:154` publish khi apply. `lib/measure/gtm-api.ts:83` retry sau lỗi mạng và `:87` retry 429/5xx kể cả POST/PUT; phải phân loại unknown outcome trước khi tái gửi. Đây là write side effects ngay cả khi UI gọi “Kiểm trước”, không gộp với Google validate_only thuần.

Main sở hữu tests: negative auth/binding/direct callers, approval revision/expiry/revoke, concurrency/crash/timeout, cap/kill, full readback, undo external conflict, scheduler startup/overlap và staging canonical. **Không test nào được chạy hoặc báo PASS trong R0.**

## Appendix — discovered static entrypoint/service register

Trong mỗi hàng, số dòng A/B/C/W thuộc chính file được link ở đầu hàng (ví dụ A: 15 = file đó:15). Các hàng sau ghi evidence chính xác cho file đã phát hiện. `A` auth/permission, `B` company/account/parent, `C` approval/validate/confirm/reliability/audit/undo, `W` sink/delegate/HTTP signal. Dấu `—` nghĩa chưa có signal trong file theo bộ lọc, không phải vắng kiểm soát toàn call chain. Chỉ hiển thị tối đa 5 vị trí mỗi loại để gọn; các callsite W liệt kê toàn bộ số dòng. Route non-GET là candidate cần phân loại; Graph POST batch đọc và local state ghi rõ chưa xác minh thay vì gán mutation giả.

### API / cron / manual routes (199 files)

- **[app/api/audiences/create-lookalike/route.ts:1](../app/api/audiences/create-lookalike/route.ts#L1)** — 14: export async function POST(request: NextRequest) {. A: 7, 17, 43 · B: 22, 24, 43, 44, 45 · C: — · W: 53, 78, 113

- **[app/api/audiences/create-website-audience/route.ts:1](../app/api/audiences/create-website-audience/route.ts#L1)** — 26: export async function POST(request: NextRequest) {. A: 18, 29, 53 · B: 34, 35, 53, 54, 55 · C: — · W: 92

- **[app/api/audiences/list/route.ts:1](../app/api/audiences/list/route.ts#L1)** — 9: export async function GET() {. A: — · B: 14, 16, 27 · C: — · W: —

- **[app/api/audiences/offline-customers/route.ts:1](../app/api/audiences/offline-customers/route.ts#L1)** — 16: export async function GET(request: NextRequest) {. A: 10, 19, 46 · B: 24, 34, 39 · C: — · W: —

- **[app/api/audiences/route.ts:1](../app/api/audiences/route.ts#L1)** — 63: export async function GET(request: NextRequest) {. A: — · B: 68, 74, 75, 79, 80 · C: — · W: —

- **[app/api/automation/approvals/observe/route.ts:1](../app/api/automation/approvals/observe/route.ts#L1)** — 6: export async function POST(request: NextRequest) {. A: — · B: 12, 13, 14, 16 · C: 4, 12, 13, 16 · W: —

- **[app/api/automation/approvals/route.ts:1](../app/api/automation/approvals/route.ts#L1)** — 7: export async function GET() {; 15: export async function DELETE(request: NextRequest) {. A: — · B: 20, 21, 22, 24 · C: 4, 12, 19, 25 · W: —

- **[app/api/automation/approve/route.ts:1](../app/api/automation/approve/route.ts#L1)** — 10: export async function POST(request: NextRequest) {. A: — · B: 20, 21 · C: 4, 24, 25 · W: —

- **[app/api/automation/audience/analyze/route.ts:1](../app/api/automation/audience/analyze/route.ts#L1)** — 613: export async function POST(request: NextRequest) {. A: 8, 646 · B: 9, 649 · C: 155 · W: —

- **[app/api/automation/audience/apply/route.ts:1](../app/api/automation/audience/apply/route.ts#L1)** — 586: export async function GET(request: NextRequest) {; 646: export async function POST(request: NextRequest) {. A: 11, 649, 677 · B: 12, 680, 839 · C: 88, 134 · W: 102, 118, 206, 270, 333, 386, 441, 555

- **[app/api/automation/auto-apply/route.ts:1](../app/api/automation/auto-apply/route.ts#L1)** — 30: export async function GET(request: NextRequest) {; 77: export async function POST(request: NextRequest) {. A: 12, 37, 81, 94 · B: 35, 36, 37, 38, 45 · C: — · W: —

- **[app/api/automation/change-history/route.ts:1](../app/api/automation/change-history/route.ts#L1)** — 14: export async function GET() {. A: — · B: 10, 29 · C: — · W: —

- **[app/api/automation/decisions/route.ts:1](../app/api/automation/decisions/route.ts#L1)** — 11: export async function POST(request: NextRequest) {; 45: export async function GET(request: NextRequest) {. A: 3, 17 · B: 16, 17, 19, 25, 48 · C: 25 · W: —

- **[app/api/automation/dry-run/route.ts:1](../app/api/automation/dry-run/route.ts#L1)** — 11: export async function POST(request: NextRequest) {. A: — · B: 16 · C: — · W: —

- **[app/api/automation/google/alerts/route.ts:1](../app/api/automation/google/alerts/route.ts#L1)** — 13: export async function GET(req: NextRequest) {. A: — · B: 35 · C: — · W: —

- **[app/api/automation/google/budget-history/route.ts:1](../app/api/automation/google/budget-history/route.ts#L1)** — 26: export async function GET(req: NextRequest) {. A: — · B: 14, 47 · C: — · W: —

- **[app/api/automation/google/budget-optimizer/route.ts:1](../app/api/automation/google/budget-optimizer/route.ts#L1)** — 86: export async function GET(request: NextRequest) {. A: 15, 87 · B: 24, 36, 96, 100, 102 · C: 20, 262 · W: 235

- **[app/api/automation/google/monitor/route.ts:1](../app/api/automation/google/monitor/route.ts#L1)** — 121: export async function GET(request: NextRequest) {. A: 14, 122 · B: 21, 43, 125, 129, 131 · C: — · W: —

- **[app/api/automation/morning-briefing/history/route.ts:1](../app/api/automation/morning-briefing/history/route.ts#L1)** — 12: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/automation/morning-briefing/route.ts:1](../app/api/automation/morning-briefing/route.ts#L1)** — 66: export async function GET() {; 88: export async function POST() {. A: — · B: — · C: — · W: —

- **[app/api/automation/policy/route.ts:1](../app/api/automation/policy/route.ts#L1)** — 7: export async function GET() {; 14: export async function POST(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/automation/rules/[id]/route.ts:1](../app/api/automation/rules/[id]/route.ts#L1)** — 19: export async function GET(; 43: export async function PUT(; 100: export async function DELETE(; 142: export async function PATCH(. A: [app/api/automation/rules/[id]/route.ts:14](../app/api/automation/rules/[id]/route.ts#L14), [app/api/automation/rules/[id]/route.ts:50](../app/api/automation/rules/[id]/route.ts#L50), [app/api/automation/rules/[id]/route.ts:80](../app/api/automation/rules/[id]/route.ts#L80), [app/api/automation/rules/[id]/route.ts:107](../app/api/automation/rules/[id]/route.ts#L107), [app/api/automation/rules/[id]/route.ts:119](../app/api/automation/rules/[id]/route.ts#L119) · B: [app/api/automation/rules/[id]/route.ts:68](../app/api/automation/rules/[id]/route.ts#L68), [app/api/automation/rules/[id]/route.ts:116](../app/api/automation/rules/[id]/route.ts#L116), [app/api/automation/rules/[id]/route.ts:117](../app/api/automation/rules/[id]/route.ts#L117), [app/api/automation/rules/[id]/route.ts:119](../app/api/automation/rules/[id]/route.ts#L119), [app/api/automation/rules/[id]/route.ts:123](../app/api/automation/rules/[id]/route.ts#L123) · C: — · W: —

- **[app/api/automation/rules/route.ts:1](../app/api/automation/rules/route.ts#L1)** — 19: export async function GET() {; 42: export async function POST(request: NextRequest) {. A: 6, 30, 46, 70, 100 · B: 29, 30, 63, 66, 90 · C: — · W: —

- **[app/api/automation/simulate/candidates/route.ts:1](../app/api/automation/simulate/candidates/route.ts#L1)** — 33: export async function GET(request: NextRequest) {. A: — · B: 60 · C: — · W: —

- **[app/api/automation/simulate/route.ts:1](../app/api/automation/simulate/route.ts#L1)** — 132: export async function POST(request: NextRequest) {; 173: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/automation/snapshot/route.ts:1](../app/api/automation/snapshot/route.ts#L1)** — 12: export async function GET(request: NextRequest) {. A: 3, 18 · B: 16, 17, 18, 24, 26 · C: — · W: —

- **[app/api/cases/[id]/actions/route.ts:1](../app/api/cases/[id]/actions/route.ts#L1)** — 10: export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: — · W: —

- **[app/api/cases/[id]/check/route.ts:1](../app/api/cases/[id]/check/route.ts#L1)** — 12: export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: — · W: —

- **[app/api/cases/[id]/close/route.ts:1](../app/api/cases/[id]/close/route.ts#L1)** — 10: export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: — · W: —

- **[app/api/cases/[id]/collect/route.ts:1](../app/api/cases/[id]/collect/route.ts#L1)** — 11: export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: — · W: —

- **[app/api/cases/[id]/execute/route.ts:1](../app/api/cases/[id]/execute/route.ts#L1)** — 13: export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: [app/api/cases/[id]/execute/route.ts:17](../app/api/cases/[id]/execute/route.ts#L17), [app/api/cases/[id]/execute/route.ts:18](../app/api/cases/[id]/execute/route.ts#L18), [app/api/cases/[id]/execute/route.ts:22](../app/api/cases/[id]/execute/route.ts#L22) · W: 22

- **[app/api/cases/[id]/goal/route.ts:1](../app/api/cases/[id]/goal/route.ts#L1)** — 19: export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: [app/api/cases/[id]/goal/route.ts:10](../app/api/cases/[id]/goal/route.ts#L10), [app/api/cases/[id]/goal/route.ts:32](../app/api/cases/[id]/goal/route.ts#L32) · B: [app/api/cases/[id]/goal/route.ts:29](../app/api/cases/[id]/goal/route.ts#L29), [app/api/cases/[id]/goal/route.ts:30](../app/api/cases/[id]/goal/route.ts#L30), [app/api/cases/[id]/goal/route.ts:39](../app/api/cases/[id]/goal/route.ts#L39), [app/api/cases/[id]/goal/route.ts:40](../app/api/cases/[id]/goal/route.ts#L40), [app/api/cases/[id]/goal/route.ts:43](../app/api/cases/[id]/goal/route.ts#L43) · C: — · W: —

- **[app/api/cases/[id]/reopen/route.ts:1](../app/api/cases/[id]/reopen/route.ts#L1)** — 12: export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: — · W: —

- **[app/api/cases/[id]/route.ts:1](../app/api/cases/[id]/route.ts#L1)** — 12: export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {; 27: export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: — · W: —

- **[app/api/cases/[id]/tasks/[taskId]/route.ts:1](../app/api/cases/[id]/tasks/[taskId]/route.ts#L1)** — 10: export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; taskId: string }> }) {. A: — · B: — · C: — · W: —

- **[app/api/cases/[id]/undo/route.ts:1](../app/api/cases/[id]/undo/route.ts#L1)** — 11: export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: [app/api/cases/[id]/undo/route.ts:6](../app/api/cases/[id]/undo/route.ts#L6), [app/api/cases/[id]/undo/route.ts:18](../app/api/cases/[id]/undo/route.ts#L18) · W: —

- **[app/api/cases/board/route.ts:1](../app/api/cases/board/route.ts#L1)** — 11: export async function GET() {. A: 4, 6, 13, 15 · B: — · C: — · W: —

- **[app/api/cases/import/route.ts:1](../app/api/cases/import/route.ts#L1)** — 11: export async function POST(request: NextRequest) {. A: 5, 13 · B: — · C: — · W: —

- **[app/api/cases/overview/route.ts:1](../app/api/cases/overview/route.ts#L1)** — 12: export async function GET(request: NextRequest) {. A: 6, 14, 17 · B: 17 · C: — · W: —

- **[app/api/cases/route.ts:1](../app/api/cases/route.ts#L1)** — 13: export async function GET(request: NextRequest) {; 23: export async function POST(request: NextRequest) {. A: 6, 15, 17, 25, 28 · B: 17, 19, 27, 28, 41 · C: — · W: —

- **[app/api/conversions/real-orders/route.ts:1](../app/api/conversions/real-orders/route.ts#L1)** — 24: export async function GET(request: NextRequest) {; 54: export async function POST(request: NextRequest) {. A: 10, 11, 25, 27, 50 · B: 27, 57, 58 · C: 57, 65, 70, 71 · W: —

- **[app/api/creative/brand/route.ts:1](../app/api/creative/brand/route.ts#L1)** — 9: export async function GET(req: NextRequest) {. A: 4, 10, 12 · B: 12 · C: — · W: —

- **[app/api/creative/brief/[id]/route.ts:1](../app/api/creative/brief/[id]/route.ts#L1)** — 12: export async function GET(_req: NextRequest, { params }: Context) {; 23: export async function PATCH(req: NextRequest, { params }: Context) {; 51: export async function DELETE(_req: NextRequest, { params }: Context) {. A: [app/api/creative/brief/[id]/route.ts:3](../app/api/creative/brief/[id]/route.ts#L3), [app/api/creative/brief/[id]/route.ts:18](../app/api/creative/brief/[id]/route.ts#L18), [app/api/creative/brief/[id]/route.ts:19](../app/api/creative/brief/[id]/route.ts#L19), [app/api/creative/brief/[id]/route.ts:26](../app/api/creative/brief/[id]/route.ts#L26), [app/api/creative/brief/[id]/route.ts:31](../app/api/creative/brief/[id]/route.ts#L31) · B: [app/api/creative/brief/[id]/route.ts:18](../app/api/creative/brief/[id]/route.ts#L18), [app/api/creative/brief/[id]/route.ts:30](../app/api/creative/brief/[id]/route.ts#L30), [app/api/creative/brief/[id]/route.ts:31](../app/api/creative/brief/[id]/route.ts#L31), [app/api/creative/brief/[id]/route.ts:35](../app/api/creative/brief/[id]/route.ts#L35), [app/api/creative/brief/[id]/route.ts:40](../app/api/creative/brief/[id]/route.ts#L40) · C: — · W: —

- **[app/api/creative/brief/route.ts:1](../app/api/creative/brief/route.ts#L1)** — 23: export async function POST(request: NextRequest) {; 86: export async function GET(request: NextRequest) {. A: 7, 27, 47, 59, 98 · B: 35, 37, 47, 49, 59 · C: — · W: —

- **[app/api/creative/diagnose-targeting/route.ts:1](../app/api/creative/diagnose-targeting/route.ts#L1)** — 59: export async function GET(req: NextRequest) {. A: 37, 71 · B: 83, 85, 102, 206 · C: 78, 195, 296 · W: 207

- **[app/api/creative/diagnose-text-limits/route.ts:1](../app/api/creative/diagnose-text-limits/route.ts#L1)** — 41: export async function GET(req: NextRequest) {. A: 24, 49 · B: 60, 61, 108 · C: 55, 103, 154 · W: 109

- **[app/api/creative/estimate-reach/route.ts:1](../app/api/creative/estimate-reach/route.ts#L1)** — 5: export async function GET(request: NextRequest) {. A: — · B: 10, 12, 34 · C: — · W: —

- **[app/api/creative/generate-text/route.ts:1](../app/api/creative/generate-text/route.ts#L1)** — 130: export async function POST(request: NextRequest) {. A: 14, 150 · B: 32, 150, 158, 170 · C: 227, 228, 230, 231, 232 · W: —

- **[app/api/creative/get-pages/route.ts:1](../app/api/creative/get-pages/route.ts#L1)** — 14: export async function GET() {. A: — · B: — · C: — · W: —

- **[app/api/creative/get-pixels/route.ts:1](../app/api/creative/get-pixels/route.ts#L1)** — 12: export async function GET() {. A: — · B: 17, 18, 22 · C: — · W: —

- **[app/api/creative/improve-text/route.ts:1](../app/api/creative/improve-text/route.ts#L1)** — 31: export async function POST(request: NextRequest) {. A: 8, 47 · B: 28, 47, 84 · C: — · W: —

- **[app/api/creative/launch-campaign/route.ts:1](../app/api/creative/launch-campaign/route.ts#L1)** — 8: export async function POST(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/creative/page-posts/route.ts:1](../app/api/creative/page-posts/route.ts#L1)** — 28: export async function GET(request: NextRequest) {. A: 8, 35 · B: 34, 35, 36, 42 · C: — · W: —

- **[app/api/creative/pixel-events/route.ts:1](../app/api/creative/pixel-events/route.ts#L1)** — 46: export async function GET(req: NextRequest) {. A: — · B: 55, 63, 79 · C: — · W: —

- **[app/api/creative/resolve-interests/route.ts:1](../app/api/creative/resolve-interests/route.ts#L1)** — 12: export async function POST(request: NextRequest) {. A: — · B: 34, 39, 85 · C: — · W: —

- **[app/api/creative/retry-targeting/route.ts:1](../app/api/creative/retry-targeting/route.ts#L1)** — 16: export async function POST(request: NextRequest) {. A: 10, 19, 44 · B: 12, 13, 26, 33, 40 · C: 49 · W: —

- **[app/api/creative/search-interests/route.ts:1](../app/api/creative/search-interests/route.ts#L1)** — 5: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/creative/toggle-campaign/route.ts:1](../app/api/creative/toggle-campaign/route.ts#L1)** — 27: export async function POST(request: NextRequest) {. A: 6, 30, 69 · B: 3, 7, 62, 70, 78 · C: 8, 78 · W: 18

- **[app/api/creative/upload-image/route.ts:1](../app/api/creative/upload-image/route.ts#L1)** — 12: export async function POST(request: NextRequest) {. A: 5, 17 · B: 22, 24, 60 · C: — · W: 61

- **[app/api/cron/ab-test-auto-stop/route.ts:1](../app/api/cron/ab-test-auto-stop/route.ts#L1)** — 33: export async function GET(request: NextRequest) {. A: 14, 34 · B: 20, 47, 66, 81 · C: 19, 66 · W: 43, 60, 63, 76, 77, 80, 91, 105

- **[app/api/cron/alert-scan/route.ts:1](../app/api/cron/alert-scan/route.ts#L1)** — 24: export async function GET(request: NextRequest) {. A: 15, 25 · B: — · C: — · W: —

- **[app/api/cron/automation-sim-apply/route.ts:1](../app/api/cron/automation-sim-apply/route.ts#L1)** — 69: export async function POST(request: NextRequest) {. A: 24, 70 · B: 34, 85, 116, 117, 159 · C: — · W: —

- **[app/api/cron/budget-redistribute/route.ts:1](../app/api/cron/budget-redistribute/route.ts#L1)** — 22: export async function GET(request: NextRequest) {; 34: export async function POST(request: NextRequest) {. A: — · B: — · C: 19, 39, 44 · W: —

- **[app/api/cron/case-remeasure/route.ts:1](../app/api/cron/case-remeasure/route.ts#L1)** — 17: export async function GET(request: NextRequest) {. A: 8, 18 · B: — · C: — · W: —

- **[app/api/cron/decision-memory-eval/route.ts:1](../app/api/cron/decision-memory-eval/route.ts#L1)** — 21: export async function POST(request: NextRequest) {. A: 12, 22 · B: — · C: — · W: —

- **[app/api/cron/improvements-auto-apply/route.ts:1](../app/api/cron/improvements-auto-apply/route.ts#L1)** — 84: export async function GET(request: NextRequest) {. A: 30, 85 · B: 37, 62, 68, 70, 73 · C: 35, 133 · W: 117

- **[app/api/cron/inbox-build/route.ts:1](../app/api/cron/inbox-build/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: 19 · C: — · W: —

- **[app/api/cron/inbox-digest/route.ts:1](../app/api/cron/inbox-digest/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/job-health-monitor/route.ts:1](../app/api/cron/job-health-monitor/route.ts#L1)** — 79: export async function GET(request: NextRequest) {. A: 20, 80 · B: — · C: — · W: —

- **[app/api/cron/kpi-report/route.ts:1](../app/api/cron/kpi-report/route.ts#L1)** — 22: export async function GET(request: NextRequest) {. A: 11, 23 · B: 13 · C: — · W: —

- **[app/api/cron/lead-flow-morning/route.ts:1](../app/api/cron/lead-flow-morning/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/lead-flow-watch/route.ts:1](../app/api/cron/lead-flow-watch/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/lead-quality-upload/route.ts:1](../app/api/cron/lead-quality-upload/route.ts#L1)** — 12: export async function GET(request: NextRequest) {. A: 3, 13 · B: 6, 20 · C: — · W: —

- **[app/api/cron/leads-notify/route.ts:1](../app/api/cron/leads-notify/route.ts#L1)** — 101: export async function GET(request: NextRequest) {. A: 7, 102 · B: — · C: — · W: 53

- **[app/api/cron/measure-monitor/route.ts:1](../app/api/cron/measure-monitor/route.ts#L1)** — 13: export async function GET(request: NextRequest) {. A: 5, 14 · B: — · C: — · W: —

- **[app/api/cron/numbers-check/route.ts:1](../app/api/cron/numbers-check/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/orders-notify/events/route.ts:1](../app/api/cron/orders-notify/events/route.ts#L1)** — 9: export async function GET(request: Request) {. A: — · B: — · C: — · W: —

- **[app/api/cron/orders-notify/route.ts:1](../app/api/cron/orders-notify/route.ts#L1)** — 376: export async function GET(request: NextRequest) {. A: 15, 377 · B: — · C: 637, 782 · W: 327

- **[app/api/cron/playbook-extract/route.ts:1](../app/api/cron/playbook-extract/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/playbook-meta-sync/route.ts:1](../app/api/cron/playbook-meta-sync/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/playbook-outcomes/route.ts:1](../app/api/cron/playbook-outcomes/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/pmax-auto-controls/route.ts:1](../app/api/cron/pmax-auto-controls/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: 19 · C: — · W: —

- **[app/api/cron/pmax-experiments/route.ts:1](../app/api/cron/pmax-experiments/route.ts#L1)** — 12: export async function GET(request: NextRequest) {. A: 3, 13 · B: 23, 28 · C: — · W: —

- **[app/api/cron/policy-radar-scan/route.ts:1](../app/api/cron/policy-radar-scan/route.ts#L1)** — 20: export async function GET(request: NextRequest) {. A: 12, 21 · B: — · C: — · W: —

- **[app/api/cron/quality-checkpoint/route.ts:1](../app/api/cron/quality-checkpoint/route.ts#L1)** — 6: export async function GET(request: NextRequest) {. A: 2, 7 · B: — · C: — · W: —

- **[app/api/cron/query-smoke/route.ts:1](../app/api/cron/query-smoke/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: 21 · C: — · W: —

- **[app/api/cron/real-orders-sync/route.ts:1](../app/api/cron/real-orders-sync/route.ts#L1)** — 14: export async function GET(request: NextRequest) {. A: 3, 15 · B: 8, 24 · C: — · W: —

- **[app/api/cron/route.ts:1](../app/api/cron/route.ts#L1)** — 32: export async function GET(request: NextRequest) {. A: 9, 33 · B: 26, 66, 183 · C: 12, 174 · W: —

- **[app/api/cron/split-tracking/route.ts:1](../app/api/cron/split-tracking/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/system-morning/route.ts:1](../app/api/cron/system-morning/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/tick/route.ts:1](../app/api/cron/tick/route.ts#L1)** — 13: export async function GET(request: NextRequest) {. A: 4, 14 · B: — · C: — · W: —

- **[app/api/cron/weekly-report/route.ts:1](../app/api/cron/weekly-report/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/cron/write-outcomes/route.ts:1](../app/api/cron/write-outcomes/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 3, 12 · B: — · C: — · W: —

- **[app/api/google/assets/library/route.ts:1](../app/api/google/assets/library/route.ts#L1)** — 74: export async function GET(req: NextRequest) {. A: 25, 82 · B: 79, 82, 83, 87, 118 · C: — · W: —

- **[app/api/google/audit/auto-fix/route.ts:1](../app/api/google/audit/auto-fix/route.ts#L1)** — 53: export async function POST(req: Request) {. A: 14, 56, 75 · B: 62, 63, 72, 73, 75 · C: 17, 421 · W: 196, 313

- **[app/api/google/audit/route.ts:1](../app/api/google/audit/route.ts#L1)** — 10: export async function GET(request: NextRequest) {. A: 5, 20 · B: 19, 20, 21, 25, 27 · C: — · W: —

- **[app/api/google/auth/route.ts:1](../app/api/google/auth/route.ts#L1)** — 13: export async function GET() {. A: — · B: — · C: — · W: —

- **[app/api/google/callback/route.ts:1](../app/api/google/callback/route.ts#L1)** — 18: export async function GET(request: NextRequest) {. A: — · B: 7 · C: — · W: 87

- **[app/api/google/campaigns/[id]/budget/route.ts:1](../app/api/google/campaigns/[id]/budget/route.ts#L1)** — 9: export async function PATCH(. A: — · B: [app/api/google/campaigns/[id]/budget/route.ts:17](../app/api/google/campaigns/[id]/budget/route.ts#L17), [app/api/google/campaigns/[id]/budget/route.ts:18](../app/api/google/campaigns/[id]/budget/route.ts#L18) · C: — · W: —

- **[app/api/google/campaigns/[id]/route.ts:1](../app/api/google/campaigns/[id]/route.ts#L1)** — 18: export async function GET(. A: [app/api/google/campaigns/[id]/route.ts:12](../app/api/google/campaigns/[id]/route.ts#L12), [app/api/google/campaigns/[id]/route.ts:49](../app/api/google/campaigns/[id]/route.ts#L49) · B: [app/api/google/campaigns/[id]/route.ts:27](../app/api/google/campaigns/[id]/route.ts#L27), [app/api/google/campaigns/[id]/route.ts:46](../app/api/google/campaigns/[id]/route.ts#L46), [app/api/google/campaigns/[id]/route.ts:49](../app/api/google/campaigns/[id]/route.ts#L49), [app/api/google/campaigns/[id]/route.ts:50](../app/api/google/campaigns/[id]/route.ts#L50), [app/api/google/campaigns/[id]/route.ts:58](../app/api/google/campaigns/[id]/route.ts#L58) · C: — · W: —

- **[app/api/google/campaigns/[id]/status/route.ts:1](../app/api/google/campaigns/[id]/status/route.ts#L1)** — 9: export async function POST(. A: — · B: [app/api/google/campaigns/[id]/status/route.ts:17](../app/api/google/campaigns/[id]/status/route.ts#L17), [app/api/google/campaigns/[id]/status/route.ts:18](../app/api/google/campaigns/[id]/status/route.ts#L18) · C: — · W: —

- **[app/api/google/campaigns/route.ts:1](../app/api/google/campaigns/route.ts#L1)** — 7: export async function GET(request: NextRequest) {. A: — · B: 16, 25 · C: — · W: —

- **[app/api/google/conversion-actions/route.ts:1](../app/api/google/conversion-actions/route.ts#L1)** — 51: export async function GET(req: NextRequest) {. A: 19, 56 · B: 55, 56, 57, 61, 150 · C: — · W: —

- **[app/api/google/creative-edit/route.ts:1](../app/api/google/creative-edit/route.ts#L1)** — 39: export async function PATCH(req: NextRequest) {. A: 18, 42 · B: — · C: — · W: —

- **[app/api/google/creative-keywords/route.ts:1](../app/api/google/creative-keywords/route.ts#L1)** — 54: export async function PATCH(req: NextRequest) {. A: 18, 57 · B: — · C: — · W: —

- **[app/api/google/debug/route.ts:1](../app/api/google/debug/route.ts#L1)** — 12: export async function GET() {. A: 6, 17 · B: 7, 17, 37, 39 · C: — · W: —

- **[app/api/google/generate-creative/route.ts:1](../app/api/google/generate-creative/route.ts#L1)** — 190: export async function POST(request: NextRequest) {. A: — · B: 22, 57, 64, 66, 67 · C: 17, 31 · W: —

- **[app/api/google/geo-targets/route.ts:1](../app/api/google/geo-targets/route.ts#L1)** — 49: export async function GET(req: NextRequest) {. A: 20, 54 · B: 53, 54, 55, 59, 84 · C: — · W: —

- **[app/api/google/image-asset/route.ts:1](../app/api/google/image-asset/route.ts#L1)** — 28: export async function POST(req: NextRequest) {. A: 19, 31, 46 · B: 36, 45, 46, 47, 76 · C: — · W: 81

- **[app/api/google/insights/route.ts:1](../app/api/google/insights/route.ts#L1)** — 7: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/google/keyword-volume/route.ts:1](../app/api/google/keyword-volume/route.ts#L1)** — 23: export async function POST(req: NextRequest) {. A: 16, 29 · B: 27, 28, 29, 30, 36 · C: — · W: —

- **[app/api/google/keywords/add/route.ts:1](../app/api/google/keywords/add/route.ts#L1)** — 22: export async function POST(req: NextRequest) {. A: 8, 40, 46 · B: 27, 28, 43, 46, 47 · C: 27, 30, 31, 32, 76 · W: 11, 73

- **[app/api/google/keywords/negative/route.ts:1](../app/api/google/keywords/negative/route.ts#L1)** — 21: export async function POST(req: NextRequest) {. A: 8, 39, 45 · B: 26, 27, 42, 45, 46 · C: 26, 29, 30, 31, 76 · W: 11, 73

- **[app/api/google/keywords/performance/route.ts:1](../app/api/google/keywords/performance/route.ts#L1)** — 52: export async function GET(request: NextRequest) {. A: 14, 61 · B: 56, 57, 60, 61, 62 · C: — · W: —

- **[app/api/google/launch/pmax/route.ts:1](../app/api/google/launch/pmax/route.ts#L1)** — 93: export async function POST(req: NextRequest) {. A: 22, 96, 145 · B: 37, 107, 145, 146, 177 · C: — · W: 369, 427, 444, 530, 555, 572, 608, 633, 668, 691, 766, 790, 837, 846

- **[app/api/google/launch/precheck/route.ts:1](../app/api/google/launch/precheck/route.ts#L1)** — 71: export async function POST(req: NextRequest) {. A: 33, 74, 105 · B: 45, 80, 105, 106, 140 · C: 386 · W: 386

- **[app/api/google/launch/route.ts:1](../app/api/google/launch/route.ts#L1)** — 10: export async function POST() {. A: — · B: — · C: — · W: —

- **[app/api/google/launch/search/route.ts:1](../app/api/google/launch/search/route.ts#L1)** — 102: export async function POST(req: NextRequest) {. A: 22, 105, 169 · B: 36, 116, 169, 170, 202 · C: — · W: 347, 404, 434, 472, 546, 590, 615, 667, 738

- **[app/api/google/launch/selftest-rollback/route.ts:1](../app/api/google/launch/selftest-rollback/route.ts#L1)** — 41: export async function POST(req: NextRequest) {. A: 33, 65 · B: 64, 65, 66, 72, 75 · C: — · W: 208

- **[app/api/google/manual-bid/apply/route.ts:1](../app/api/google/manual-bid/apply/route.ts#L1)** — 38: export async function POST(req: NextRequest) {. A: 17, 42, 54 · B: 46, 53, 54, 55, 75 · C: 20, 140 · W: 138

- **[app/api/google/manual-bid/route.ts:1](../app/api/google/manual-bid/route.ts#L1)** — 17: export async function GET(req: NextRequest) {. A: 10, 23 · B: 22, 23, 24, 31 · C: — · W: —

- **[app/api/google/pmax/advisor/route.ts:1](../app/api/google/pmax/advisor/route.ts#L1)** — 25: export async function GET(req: NextRequest) {; 95: export async function PATCH(req: NextRequest) {. A: 6, 30, 108 · B: 29, 30, 31, 36, 43 · C: — · W: —

- **[app/api/google/pmax/apply-budget/route.ts:1](../app/api/google/pmax/apply-budget/route.ts#L1)** — 32: export async function POST(req: NextRequest) {. A: 18, 35, 47 · B: 47, 59, 72, 81, 111 · C: 24, 136 · W: 120

- **[app/api/google/pmax/asset-group-images/route.ts:1](../app/api/google/pmax/asset-group-images/route.ts#L1)** — 27: export async function POST(req: NextRequest) {. A: 18, 30, 39 · B: 35, 38, 39, 40, 47 · C: — · W: 80

- **[app/api/google/pmax/asset-groups/route.ts:1](../app/api/google/pmax/asset-groups/route.ts#L1)** — 11: export async function GET(req: NextRequest) {. A: 5, 16 · B: 15, 16, 17, 25 · C: — · W: —

- **[app/api/google/pmax/assets/route.ts:1](../app/api/google/pmax/assets/route.ts#L1)** — 20: export async function GET(request: NextRequest) {; 35: export async function POST(request: NextRequest) {. A: 9, 11, 22, 25, 31 · B: 25, 39, 40, 51 · C: 12, 13, 31, 39, 51 · W: —

- **[app/api/google/pmax/cleanup/route.ts:1](../app/api/google/pmax/cleanup/route.ts#L1)** — 17: export async function GET(request: NextRequest) {; 25: export async function POST(request: NextRequest) {. A: 7, 8, 19, 21, 23 · B: 21, 29, 30, 33 · C: 9, 10, 23, 29, 33 · W: —

- **[app/api/google/pmax/controls/auto/route.ts:1](../app/api/google/pmax/controls/auto/route.ts#L1)** — 10: export async function PUT(request: NextRequest) {. A: 5, 12, 15 · B: 14, 15 · C: — · W: —

- **[app/api/google/pmax/controls/route.ts:1](../app/api/google/pmax/controls/route.ts#L1)** — 26: export async function GET(request: NextRequest) {; 45: export async function POST(request: NextRequest) {. A: 7, 9, 28, 31, 40 · B: 11, 20, 21, 22, 31 · C: 11, 40, 49, 57 · W: —

- **[app/api/google/pmax/controls/undo/route.ts:1](../app/api/google/pmax/controls/undo/route.ts#L1)** — 12: export async function POST(request: NextRequest) {. A: 5, 14, 17 · B: 6, 16, 17, 21 · C: 6, 21 · W: —

- **[app/api/google/pmax/diagnosis/route.ts:1](../app/api/google/pmax/diagnosis/route.ts#L1)** — 16: export async function GET(req: NextRequest) {. A: 7, 21 · B: 20, 21, 22, 33, 40 · C: — · W: —

- **[app/api/google/pmax/drafts/route.ts:1](../app/api/google/pmax/drafts/route.ts#L1)** — 15: export async function GET(req: NextRequest) {; 28: export async function POST(req: NextRequest) {. A: 5, 20, 46 · B: 19, 20, 21, 24, 33 · C: — · W: —

- **[app/api/google/pmax/experiment/csv/route.ts:1](../app/api/google/pmax/experiment/csv/route.ts#L1)** — 12: export async function POST(request: NextRequest) {. A: 6, 14, 17 · B: 16, 17 · C: — · W: —

- **[app/api/google/pmax/experiment/end/route.ts:1](../app/api/google/pmax/experiment/end/route.ts#L1)** — 13: export async function POST(request: NextRequest) {. A: 5, 15, 18 · B: 17, 18 · C: — · W: —

- **[app/api/google/pmax/experiment/route.ts:1](../app/api/google/pmax/experiment/route.ts#L1)** — 23: export async function GET(request: NextRequest) {; 45: export async function POST(request: NextRequest) {. A: 7, 8, 25, 28, 37 · B: 28, 49, 50, 55 · C: 10, 37, 49, 55, 56 · W: —

- **[app/api/google/pmax/experiment/status/route.ts:1](../app/api/google/pmax/experiment/status/route.ts#L1)** — 13: export async function GET(request: NextRequest) {. A: 5, 15, 18 · B: 18 · C: — · W: —

- **[app/api/google/pmax/overview/route.ts:1](../app/api/google/pmax/overview/route.ts#L1)** — 12: export async function GET(req: NextRequest) {. A: 6, 17 · B: 16, 17, 18, 23 · C: — · W: —

- **[app/api/google/pmax/signals/marks/route.ts:1](../app/api/google/pmax/signals/marks/route.ts#L1)** — 17: export async function GET(request: NextRequest) {; 26: export async function POST(request: NextRequest) {; 35: export async function DELETE(request: NextRequest) {. A: 8, 19, 22, 28, 31 · B: 22, 30, 31, 40 · C: — · W: —

- **[app/api/google/pmax/signals/new-customer/route.ts:1](../app/api/google/pmax/signals/new-customer/route.ts#L1)** — 14: export async function POST(request: NextRequest) {. A: 6, 16, 19 · B: 18, 19, 24 · C: 7, 18, 22, 24, 25 · W: —

- **[app/api/google/pmax/signals/route.ts:1](../app/api/google/pmax/signals/route.ts#L1)** — 13: export async function GET(request: NextRequest) {. A: 5, 6, 15, 17, 21 · B: 17 · C: 8, 21 · W: —

- **[app/api/google/pmax/themes/route.ts:1](../app/api/google/pmax/themes/route.ts#L1)** — 22: export async function GET(request: NextRequest) {; 33: export async function POST(request: NextRequest) {. A: 11, 12, 24, 26, 29 · B: 26, 38, 43, 51 · C: 13, 14, 29, 40, 43 · W: —

- **[app/api/google/pmax/xray/route.ts:1](../app/api/google/pmax/xray/route.ts#L1)** — 12: export async function GET(request: NextRequest) {. A: 5, 14, 17 · B: 17 · C: — · W: —

- **[app/api/google/policy-status/route.ts:1](../app/api/google/policy-status/route.ts#L1)** — 52: export async function GET(req: NextRequest) {. A: 19, 57 · B: 56, 57, 58, 63, 229 · C: 40, 75, 88, 186, 188 · W: —

- **[app/api/google/route.ts:1](../app/api/google/route.ts#L1)** — 17: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/google/search-terms/route.ts:1](../app/api/google/search-terms/route.ts#L1)** — 51: export async function GET(request: NextRequest) {. A: 17, 60 · B: 55, 56, 59, 60, 61 · C: — · W: —

- **[app/api/google/search/controls/route.ts:1](../app/api/google/search/controls/route.ts#L1)** — 31: export async function GET(request: NextRequest) {; 46: export async function POST(request: NextRequest) {. A: 7, 9, 33, 36, 42 · B: 24, 25, 26, 27, 36 · C: 12, 42, 50, 54, 55 · W: —

- **[app/api/google/search/rsa/route.ts:1](../app/api/google/search/rsa/route.ts#L1)** — 23: export async function GET(request: NextRequest) {; 35: export async function POST(request: NextRequest) {. A: 8, 10, 25, 28, 32 · B: 28, 40, 50 · C: 11, 12, 32, 50, 52 · W: —

- **[app/api/google/search/split/route.ts:1](../app/api/google/search/split/route.ts#L1)** — 28: export async function GET(request: NextRequest) {; 61: export async function POST(request: NextRequest) {. A: 9, 11, 30, 33, 57 · B: 33, 66, 74 · C: 19, 57, 74, 78, 83 · W: —

- **[app/api/google/search/xray/route.ts:1](../app/api/google/search/xray/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: 4, 13, 16 · B: 16 · C: — · W: —

- **[app/api/google/summary/route.ts:1](../app/api/google/summary/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/google/toolkit/ad-group-structure/route.ts:1](../app/api/google/toolkit/ad-group-structure/route.ts#L1)** — 60: export async function GET(req: NextRequest) {. A: 17, 68 · B: 67, 68, 69, 79 · C: — · W: —

- **[app/api/google/toolkit/budget-pacing/route.ts:1](../app/api/google/toolkit/budget-pacing/route.ts#L1)** — 19: export async function GET(req: NextRequest) {. A: 4, 23 · B: 22, 23, 25, 26, 27 · C: — · W: —

- **[app/api/google/toolkit/dayparting/route.ts:1](../app/api/google/toolkit/dayparting/route.ts#L1)** — 20: export async function GET(req: NextRequest) {; 307: export async function POST(req: NextRequest) {. A: 10, 39, 328, 334 · B: 26, 39, 40, 43, 313 · C: 318, 319, 485 · W: 5, 478

- **[app/api/google/toolkit/landing-page-sweep/route.ts:1](../app/api/google/toolkit/landing-page-sweep/route.ts#L1)** — 37: export async function GET(req: NextRequest) {. A: 19, 20, 42, 54 · B: 50, 51, 54, 65, 93 · C: — · W: —

- **[app/api/google/toolkit/ngram/route.ts:1](../app/api/google/toolkit/ngram/route.ts#L1)** — 10: export async function GET(req: NextRequest) {; 226: export async function POST(req: NextRequest) {. A: 6, 36, 236, 239 · B: 17, 36, 37, 40, 230 · C: 230, 298 · W: 2, 295

- **[app/api/google/toolkit/ngram/search/route.ts:1](../app/api/google/toolkit/ngram/search/route.ts#L1)** — 29: export async function GET(req: NextRequest) {. A: 7, 50 · B: 36, 50, 51, 54 · C: — · W: —

- **[app/api/google/toolkit/quality-score/route.ts:1](../app/api/google/toolkit/quality-score/route.ts#L1)** — 26: export async function GET(req: NextRequest) {. A: 11, 12, 34, 75 · B: 41, 65, 75, 76, 79 · C: — · W: —

- **[app/api/google/toolkit/rsa/[adId]/route.ts:1](../app/api/google/toolkit/rsa/[adId]/route.ts#L1)** — 30: export async function PATCH(. A: [app/api/google/toolkit/rsa/[adId]/route.ts:8](../app/api/google/toolkit/rsa/[adId]/route.ts#L8), [app/api/google/toolkit/rsa/[adId]/route.ts:36](../app/api/google/toolkit/rsa/[adId]/route.ts#L36), [app/api/google/toolkit/rsa/[adId]/route.ts:56](../app/api/google/toolkit/rsa/[adId]/route.ts#L56) · B: [app/api/google/toolkit/rsa/[adId]/route.ts:17](../app/api/google/toolkit/rsa/[adId]/route.ts#L17), [app/api/google/toolkit/rsa/[adId]/route.ts:52](../app/api/google/toolkit/rsa/[adId]/route.ts#L52), [app/api/google/toolkit/rsa/[adId]/route.ts:53](../app/api/google/toolkit/rsa/[adId]/route.ts#L53), [app/api/google/toolkit/rsa/[adId]/route.ts:56](../app/api/google/toolkit/rsa/[adId]/route.ts#L56), [app/api/google/toolkit/rsa/[adId]/route.ts:57](../app/api/google/toolkit/rsa/[adId]/route.ts#L57) · C: [app/api/google/toolkit/rsa/[adId]/route.ts:25](../app/api/google/toolkit/rsa/[adId]/route.ts#L25), [app/api/google/toolkit/rsa/[adId]/route.ts:26](../app/api/google/toolkit/rsa/[adId]/route.ts#L26), [app/api/google/toolkit/rsa/[adId]/route.ts:27](../app/api/google/toolkit/rsa/[adId]/route.ts#L27), [app/api/google/toolkit/rsa/[adId]/route.ts:101](../app/api/google/toolkit/rsa/[adId]/route.ts#L101) · W: 13, 97

- **[app/api/google/toolkit/rsa/route.ts:1](../app/api/google/toolkit/rsa/route.ts#L1)** — 11: export async function GET(req: NextRequest) {. A: 6, 16 · B: 15, 16, 17, 26 · C: — · W: —

- **[app/api/google/toolkit/rsa/suggest/route.ts:1](../app/api/google/toolkit/rsa/suggest/route.ts#L1)** — 19: export async function POST(request: NextRequest) {. A: 7, 26 · B: — · C: 155, 156, 157, 158, 159 · W: —

- **[app/api/google/toolkit/segments/route.ts:1](../app/api/google/toolkit/segments/route.ts#L1)** — 32: export async function GET(req: NextRequest) {. A: 8, 48 · B: 38, 48, 49, 52 · C: — · W: —

- **[app/api/improvements/apply/route.ts:1](../app/api/improvements/apply/route.ts#L1)** — 86: case "PAUSE_KEYWORD": {; 108: case "UPDATE_KEYWORD_CPC":; 127: case "UPDATE_BUDGET": {; 155: case "UPDATE_TARGET_CPA": {; 192: case "ADD_NEGATIVE":; 222: case "UPDATE_DEVICE_BID": {; 295: case "RESOLVE_ALERT":; 300: case "IMPROVE_PMAX_ASSETS":. A: 17, 336, 344, 359, 464 · B: 62, 63, 132, 146, 161 · C: 21, 24, 54, 56, 66 · W: 62, 90, 118, 136, 175, 203, 378, 383, 388, 393, 399, 419, 469, 504

- **[app/api/improvements/keywords/route.ts:1](../app/api/improvements/keywords/route.ts#L1)** — 271: export async function GET(req: NextRequest) {. A: 14, 283 · B: 276, 277, 283, 284, 294 · C: — · W: —

- **[app/api/improvements/next-best-actions/route.ts:1](../app/api/improvements/next-best-actions/route.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: —

- **[app/api/improvements/route.ts:1](../app/api/improvements/route.ts#L1)** — 299: export async function GET(req: NextRequest) {. A: 3, 14, 307, 331, 379 · B: 24, 63, 107, 167, 170 · C: — · W: 362, 1521, 1563

- **[app/api/jobs/[id]/recover/route.ts:1](../app/api/jobs/[id]/recover/route.ts#L1)** — 7: export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {. A: — · B: — · C: [app/api/jobs/[id]/recover/route.ts:6](../app/api/jobs/[id]/recover/route.ts#L6) · W: —

- **[app/api/jobs/[id]/route.ts:1](../app/api/jobs/[id]/route.ts#L1)** — 15: export async function GET(_req: NextRequest, { params }: RouteContext) {; 28: export async function PATCH(req: NextRequest, { params }: RouteContext) {. A: — · B: — · C: — · W: —

- **[app/api/jobs/[id]/trigger/route.ts:1](../app/api/jobs/[id]/trigger/route.ts#L1)** — 14: export async function POST(_req: NextRequest, { params }: RouteContext) {. A: — · B: — · C: — · W: —

- **[app/api/jobs/route.ts:1](../app/api/jobs/route.ts#L1)** — 12: export async function GET() {. A: — · B: — · C: — · W: —

- **[app/api/leads/quality/route.ts:1](../app/api/leads/quality/route.ts#L1)** — 18: export async function GET(request: NextRequest) {; 33: export async function POST(request: NextRequest) {. A: 8, 9, 19, 21, 28 · B: 11, 21, 24, 27, 36 · C: 10, 28, 36, 42, 43 · W: —

- **[app/api/leads/quality/webhook/route.ts:1](../app/api/leads/quality/webhook/route.ts#L1)** — 16: export async function POST(request: NextRequest) {. A: — · B: 17 · C: — · W: —

- **[app/api/mcp/route.ts:1](../app/api/mcp/route.ts#L1)** — 31: export const POST = handle; 32: export const GET = handle; 33: export const DELETE = handle. A: 4, 16 · B: — · C: — · W: —

- **[app/api/measure/google-fix/route.ts:1](../app/api/measure/google-fix/route.ts#L1)** — 14: export async function POST(request: NextRequest) {. A: 5, 15, 18 · B: 17, 18, 25 · C: 17, 25, 26 · W: —

- **[app/api/measure/google-fix/undo/route.ts:1](../app/api/measure/google-fix/undo/route.ts#L1)** — 11: export async function POST(request: NextRequest) {. A: 3, 12, 15 · B: 14, 15 · C: 4, 19 · W: —

- **[app/api/measure/gtm-fix/route.ts:1](../app/api/measure/gtm-fix/route.ts#L1)** — 14: export async function POST(request: NextRequest) {. A: 5, 15, 18 · B: 17, 18, 24 · C: 17, 24 · W: —

- **[app/api/measure/gtm-fix/undo/route.ts:1](../app/api/measure/gtm-fix/undo/route.ts#L1)** — 13: export async function POST(request: NextRequest) {. A: 4, 14, 17 · B: 16, 17 · C: 5, 22 · W: —

- **[app/api/measure/health/route.ts:1](../app/api/measure/health/route.ts#L1)** — 13: export async function GET(request: NextRequest) {. A: 5, 14, 17 · B: 17 · C: — · W: —

- **[app/api/measure/tags/route.ts:1](../app/api/measure/tags/route.ts#L1)** — 15: export async function GET(request: NextRequest) {. A: 4, 16, 19 · B: 19, 30 · C: 7, 8, 35, 36 · W: —

- **[app/api/measure/utm-links/route.ts:1](../app/api/measure/utm-links/route.ts#L1)** — 10: export async function GET() {; 16: export async function PUT(request: NextRequest) {. A: 5, 11, 17 · B: — · C: — · W: —

- **[app/api/measure/utm-links/suggest/route.ts:1](../app/api/measure/utm-links/suggest/route.ts#L1)** — 13: export async function GET(request: NextRequest) {. A: 4, 14, 17 · B: 17, 25 · C: — · W: —

- **[app/api/meta/ab-audience/route.ts:1](../app/api/meta/ab-audience/route.ts#L1)** — 28: export async function GET(request: NextRequest) {; 59: export async function POST(request: NextRequest) {. A: 9, 10, 29, 32, 35 · B: 32, 47, 68, 86 · C: — · W: —

- **[app/api/meta/audience-compare/ai/route.ts:1](../app/api/meta/audience-compare/ai/route.ts#L1)** — 20: export async function POST(request: NextRequest) {. A: 5, 22, 28 · B: 27, 28 · C: — · W: —

- **[app/api/meta/audience-compare/pause/route.ts:1](../app/api/meta/audience-compare/pause/route.ts#L1)** — 17: export async function POST(request: NextRequest) {. A: 5, 18, 21 · B: 20, 21 · C: — · W: —

- **[app/api/meta/audience-compare/route.ts:1](../app/api/meta/audience-compare/route.ts#L1)** — 15: export async function GET(request: NextRequest) {. A: 4, 7, 16, 19, 27 · B: 19 · C: — · W: —

- **[app/api/meta/audience-overlap/route.ts:1](../app/api/meta/audience-overlap/route.ts#L1)** — 15: export async function GET() {. A: — · B: 12 · C: — · W: —

- **[app/api/meta/campaigns/[id]/budget/route.ts:1](../app/api/meta/campaigns/[id]/budget/route.ts#L1)** — 8: export async function PATCH(. A: — · B: — · C: — · W: —

- **[app/api/meta/campaigns/[id]/route.ts:1](../app/api/meta/campaigns/[id]/route.ts#L1)** — 33: export async function GET(. A: [app/api/meta/campaigns/[id]/route.ts:4](../app/api/meta/campaigns/[id]/route.ts#L4), [app/api/meta/campaigns/[id]/route.ts:61](../app/api/meta/campaigns/[id]/route.ts#L61) · B: [app/api/meta/campaigns/[id]/route.ts:5](../app/api/meta/campaigns/[id]/route.ts#L5), [app/api/meta/campaigns/[id]/route.ts:62](../app/api/meta/campaigns/[id]/route.ts#L62) · C: — · W: 90

- **[app/api/meta/campaigns/[id]/status/route.ts:1](../app/api/meta/campaigns/[id]/status/route.ts#L1)** — 8: export async function POST(. A: — · B: — · C: — · W: —

- **[app/api/meta/campaigns/route.ts:1](../app/api/meta/campaigns/route.ts#L1)** — 7: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/meta/check-token/route.ts:1](../app/api/meta/check-token/route.ts#L1)** — 11: export async function GET() {. A: — · B: — · C: — · W: —

- **[app/api/meta/creative-truth/route.ts:1](../app/api/meta/creative-truth/route.ts#L1)** — 12: export async function GET(request: NextRequest) {. A: 4, 13, 16 · B: 16 · C: — · W: —

- **[app/api/meta/insights/route.ts:1](../app/api/meta/insights/route.ts#L1)** — 16: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/meta/route.ts:1](../app/api/meta/route.ts#L1)** — 11: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/meta/summary/route.ts:1](../app/api/meta/summary/route.ts#L1)** — 20: export async function GET(request: NextRequest) {. A: — · B: — · C: — · W: —

- **[app/api/meta/winning-audiences/route.ts:1](../app/api/meta/winning-audiences/route.ts#L1)** — 17: export async function GET(request: NextRequest) {; 27: export async function POST(request: NextRequest) {; 47: export async function DELETE(request: NextRequest) {. A: 6, 7, 18, 20, 28 · B: 20, 30, 31, 41, 52 · C: — · W: —

- **[app/api/meta/xray/route.ts:1](../app/api/meta/xray/route.ts#L1)** — 14: export async function GET(request: NextRequest) {. A: 4, 6, 15, 18, 25 · B: 18 · C: — · W: —

- **[app/api/write-log/route.ts:1](../app/api/write-log/route.ts#L1)** — 12: export async function GET(request: NextRequest) {; 21: export async function POST(request: NextRequest) {. A: 5, 6, 13, 16, 18 · B: 16, 24, 25 · C: 7, 18, 27 · W: —

- **[app/api/writes/route.ts:1](../app/api/writes/route.ts#L1)** — 16: export async function GET(request: NextRequest) {. A: 4, 5, 17, 25 · B: 25 · C: — · W: —

- **[app/api/writes/undo/route.ts:1](../app/api/writes/undo/route.ts#L1)** — 40: export async function POST(request: NextRequest) {. A: 6, 44, 50 · B: 20, 32, 50, 58, 69 · C: 8, 44, 47, 49, 50 · W: —

### Internal services / shared controls (72 files)

- **[lib/actionExecutor.ts:1](../lib/actionExecutor.ts#L1)** — service / helper; trace caller before enable. A: — · B: 5, 16, 34, 46, 67 · C: 75 · W: 9, 70

- **[lib/ai-tools/registry.ts:1](../lib/ai-tools/registry.ts#L1)** — service / helper; trace caller before enable. A: 21, 766 · B: 32, 182, 199, 209, 233 · C: — · W: 84

- **[lib/auto-apply-runner.ts:1](../lib/auto-apply-runner.ts#L1)** — service / helper; trace caller before enable. A: — · B: 25, 40, 62, 66, 69 · C: — · W: 135

- **[lib/automation-engine.ts:1](../lib/automation-engine.ts#L1)** — service / helper; trace caller before enable. A: — · B: 10, 393, 470, 479, 502 · C: 15, 16, 498, 546, 635 · W: 419, 424, 492, 540

- **[lib/automation-google.ts:1](../lib/automation-google.ts#L1)** — service / helper; trace caller before enable. A: — · B: 23, 30, 55, 57, 88 · C: 20, 240, 281 · W: 232, 274

- **[lib/automation-sim/apply.ts:1](../lib/automation-sim/apply.ts#L1)** — service / helper; trace caller before enable. A: — · B: 24, 100, 106, 113, 125 · C: — · W: 40, 44, 64, 68, 78

- **[lib/automation/approval-store.ts:1](../lib/automation/approval-store.ts#L1)** — service / helper; trace caller before enable. A: — · B: 45, 48, 65, 71, 75 · C: 3, 5, 14, 15, 19 · W: —

- **[lib/automation/approval.ts:1](../lib/automation/approval.ts#L1)** — service / helper; trace caller before enable. A: — · B: 27, 28, 31 · C: 6, 44, 45, 54, 55 · W: —

- **[lib/automation/execution-coordinator.ts:1](../lib/automation/execution-coordinator.ts#L1)** — service / helper; trace caller before enable. A: — · B: 13, 15, 47, 50, 70 · C: 6, 8, 25, 37, 57 · W: —

- **[lib/automation/execution-reservations.ts:1](../lib/automation/execution-reservations.ts#L1)** — service / helper; trace caller before enable. A: — · B: 8, 24, 29, 30, 32 · C: 3, 8, 12, 13, 14 · W: —

- **[lib/automation/policy.ts:1](../lib/automation/policy.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 4, 132 · W: —

- **[lib/automation/profit-evaluator.ts:1](../lib/automation/profit-evaluator.ts#L1)** — service / helper; trace caller before enable. A: — · B: 16, 42, 62, 63 · C: 37, 62, 63 · W: —

- **[lib/automation/provider-apply.ts:1](../lib/automation/provider-apply.ts#L1)** — service / helper; trace caller before enable. A: — · B: 7 · C: 2, 9, 13, 25, 29 · W: —

- **[lib/automation/reconciliation.ts:1](../lib/automation/reconciliation.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 14, 15, 18, 30 · W: —

- **[lib/automation/snapshot-store.ts:1](../lib/automation/snapshot-store.ts#L1)** — service / helper; trace caller before enable. A: — · B: 9, 10, 16, 17, 52 · C: 4, 66, 76 · W: —

- **[lib/campaigns/mutations.ts:1](../lib/campaigns/mutations.ts#L1)** — service / helper; trace caller before enable. A: 10, 38, 39, 41, 64 · B: 13, 14, 38, 40, 41 · C: 11, 12, 62, 69, 70 · W: 70, 73, 92, 95, 134

- **[lib/case/execute-google.ts:1](../lib/case/execute-google.ts#L1)** — service / helper; trace caller before enable. A: — · B: 276, 281, 305, 341, 355 · C: 16, 247, 248, 256, 260 · W: 263, 268, 270, 367, 375, 387

- **[lib/case/execute-meta.ts:1](../lib/case/execute-meta.ts#L1)** — service / helper; trace caller before enable. A: — · B: 13, 155, 175, 177, 188 · C: 14, 19, 139, 141, 142 · W: 207, 222, 277

- **[lib/case/meta-graph.ts:1](../lib/case/meta-graph.ts#L1)** — service / helper; trace caller before enable. A: — · B: 19 · C: 32, 92, 94 · W: 92, 97

- **[lib/case/meta-new-adset.ts:1](../lib/case/meta-new-adset.ts#L1)** — service / helper; trace caller before enable. A: — · B: 12, 173 · C: 150, 152, 153, 154, 156 · W: 176, 177, 185, 189, 222, 227, 245, 246, 249, 255

- **[lib/case/service.ts:1](../lib/case/service.ts#L1)** — service / helper; trace caller before enable. A: — · B: 16, 71, 74, 76, 88 · C: 13, 20, 277, 278, 280 · W: 278

- **[lib/connectors/checks/google.ts:1](../lib/connectors/checks/google.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 41

- **[lib/connectors/checks/odoo.ts:1](../lib/connectors/checks/odoo.ts#L1)** — service / helper; trace caller before enable. A: 51 · B: — · C: — · W: 15

- **[lib/conversions/meta-capi.ts:1](../lib/conversions/meta-capi.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 12, 61, 92 · W: 78

- **[lib/conversions/meta-compare.ts:1](../lib/conversions/meta-compare.ts#L1)** — service / helper; trace caller before enable. A: — · B: 57, 60, 78, 83, 91 · C: 9, 75, 76, 77, 86 · W: 83

- **[lib/conversions/sync.ts:1](../lib/conversions/sync.ts#L1)** — service / helper; trace caller before enable. A: — · B: 64, 77, 116, 118 · C: 12, 14, 33, 39, 41 · W: —

- **[lib/creative-ai-draft.ts:1](../lib/creative-ai-draft.ts#L1)** — service / helper; trace caller before enable. A: — · B: 16, 19, 24, 33, 37 · C: — · W: 77, 104, 120, 130, 141

- **[lib/creative-pipeline.ts:1](../lib/creative-pipeline.ts#L1)** — service / helper; trace caller before enable. A: — · B: 66, 1222, 1226 · C: 31 · W: 1258, 1296

- **[lib/finance/company-pnl.ts:1](../lib/finance/company-pnl.ts#L1)** — service / helper; trace caller before enable. A: — · B: 60, 95, 309, 335, 338 · C: — · W: 172

- **[lib/ga4-client.ts:1](../lib/ga4-client.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 58, 124

- **[lib/ga4-oauth.ts:1](../lib/ga4-oauth.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 22, 69, 77 · W: 96

- **[lib/gemini.ts:1](../lib/gemini.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 106, 287, 381

- **[lib/google-conversion-goals.ts:1](../lib/google-conversion-goals.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 154

- **[lib/google-device-bid.ts:1](../lib/google-device-bid.ts#L1)** — service / helper; trace caller before enable. A: — · B: 39, 40, 95, 123 · C: — · W: 116, 121

- **[lib/google-launch-rollback.ts:1](../lib/google-launch-rollback.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 20, 22, 54

- **[lib/google-search-ads-client.ts:1](../lib/google-search-ads-client.ts#L1)** — service / helper; trace caller before enable. A: — · B: 66, 69, 153, 154, 164 · C: — · W: 233

- **[lib/intelligence-fetcher.ts:1](../lib/intelligence-fetcher.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 59

- **[lib/leads/quality.ts:1](../lib/leads/quality.ts#L1)** — service / helper; trace caller before enable. A: — · B: 21, 47, 147, 190, 205 · C: 18, 21, 45, 132, 155 · W: 199, 205

- **[lib/mcp/oauth.ts:1](../lib/mcp/oauth.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 10, 22 · W: —

- **[lib/mcp/proposals.ts:1](../lib/mcp/proposals.ts#L1)** — service / helper; trace caller before enable. A: — · B: 24 · C: 10, 14, 43, 68 · W: —

- **[lib/mcp/server.ts:1](../lib/mcp/server.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 19 · W: —

- **[lib/mcp/store.ts:1](../lib/mcp/store.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 9, 42, 133 · W: —

- **[lib/mcp/tools/launch.ts:1](../lib/mcp/tools/launch.ts#L1)** — service / helper; trace caller before enable. A: 22, 85, 102, 138, 139 · B: 82, 83, 84, 85, 91 · C: 115, 132, 179, 190, 191 · W: 55, 181

- **[lib/mcp/tools/write.ts:1](../lib/mcp/tools/write.ts#L1)** — service / helper; trace caller before enable. A: 10, 25, 33, 34, 37 · B: 51, 67, 73, 75, 77 · C: 12, 15, 17, 22, 27 · W: 12, 148, 163, 226, 235

- **[lib/measure/gtm-api.ts:1](../lib/measure/gtm-api.ts#L1)** — service / helper; trace caller before enable. A: — · B: 121, 122, 204 · C: — · W: 58

- **[lib/meta-client.ts:1](../lib/meta-client.ts#L1)** — service / helper; trace caller before enable. A: — · B: 784, 894, 927, 944, 963 · C: 1559 · W: 1524

- **[lib/meta/ab-audience-exec.ts:1](../lib/meta/ab-audience-exec.ts#L1)** — service / helper; trace caller before enable. A: — · B: 6, 7, 37, 44, 48 · C: 8, 13, 141, 150, 199 · W: 91, 92, 105, 106, 115, 137, 139, 140, 196, 197

- **[lib/meta/ab-audience.ts:1](../lib/meta/ab-audience.ts#L1)** — service / helper; trace caller before enable. A: — · B: 27, 52, 53 · C: 11, 57 · W: —

- **[lib/meta/adset-pause.ts:1](../lib/meta/adset-pause.ts#L1)** — service / helper; trace caller before enable. A: — · B: 39, 49, 52 · C: 10, 48 · W: 44, 46

- **[lib/meta/creative-truth.ts:1](../lib/meta/creative-truth.ts#L1)** — service / helper; trace caller before enable. A: — · B: 13, 15, 124, 125, 142 · C: — · W: 130

- **[lib/meta/launch.ts:1](../lib/meta/launch.ts#L1)** — service / helper; trace caller before enable. A: 21, 36, 51 · B: 41, 43, 51, 52, 91 · C: 286, 305, 309, 310, 311 · W: —

- **[lib/meta/xray.ts:1](../lib/meta/xray.ts#L1)** — service / helper; trace caller before enable. A: — · B: 11, 13, 35, 61, 62 · C: — · W: 67

- **[lib/nba/auto-apply.ts:1](../lib/nba/auto-apply.ts#L1)** — service / helper; trace caller before enable. A: — · B: 40, 139, 232, 234, 237 · C: 19, 166 · W: 102

- **[lib/odoo-client.ts:1](../lib/odoo-client.ts#L1)** — service / helper; trace caller before enable. A: 145, 165, 185, 235, 269 · B: — · C: — · W: 54, 191

- **[lib/pmax/assets.ts:1](../lib/pmax/assets.ts#L1)** — service / helper; trace caller before enable. A: — · B: 23, 98, 99, 159, 160 · C: 17, 23, 57, 79, 105 · W: 234, 238, 273

- **[lib/pmax/auto.ts:1](../lib/pmax/auto.ts#L1)** — service / helper; trace caller before enable. A: — · B: 15, 32, 34, 37, 38 · C: 15, 45 · W: —

- **[lib/pmax/cleanup.ts:1](../lib/pmax/cleanup.ts#L1)** — service / helper; trace caller before enable. A: — · B: 16, 39, 40, 54, 57 · C: 12, 16, 54, 59, 60 · W: 75, 79

- **[lib/pmax/controls.ts:1](../lib/pmax/controls.ts#L1)** — service / helper; trace caller before enable. A: — · B: 71, 72, 236, 246, 249 · C: 15, 27, 239, 240, 249 · W: 275, 276, 277, 278, 279, 338, 339, 345

- **[lib/pmax/geo-design.ts:1](../lib/pmax/geo-design.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: 98, 103, 106, 120, 140 · W: —

- **[lib/pmax/geo-experiment.ts:1](../lib/pmax/geo-experiment.ts#L1)** — service / helper; trace caller before enable. A: — · B: 23, 45, 47, 51, 52 · C: 15, 23, 267, 269, 272 · W: 92, 302, 307, 349

- **[lib/pmax/signals.ts:1](../lib/pmax/signals.ts#L1)** — service / helper; trace caller before enable. A: — · B: 22, 69, 70, 71, 104 · C: 18, 22, 120, 124, 132 · W: 125, 132

- **[lib/pmax/themes.ts:1](../lib/pmax/themes.ts#L1)** — service / helper; trace caller before enable. A: — · B: 29, 76, 77, 86, 87 · C: 18, 29, 111, 116, 117 · W: 135, 139, 164, 270, 274, 295, 296

- **[lib/search/controls.ts:1](../lib/search/controls.ts#L1)** — service / helper; trace caller before enable. A: — · B: 19, 110, 111, 121, 127 · C: 13, 19, 25, 123, 132 · W: 145, 146, 147, 194

- **[lib/search/rsa.ts:1](../lib/search/rsa.ts#L1)** — service / helper; trace caller before enable. A: — · B: 53, 54, 82, 83, 89 · C: 14, 20, 30, 60, 76 · W: 132, 136, 153

- **[lib/search/split-assets.ts:1](../lib/search/split-assets.ts#L1)** — service / helper; trace caller before enable. A: — · B: 114, 116, 138, 139, 142 · C: 129, 138, 153, 168, 175 · W: 168

- **[lib/search/split.ts:1](../lib/search/split.ts#L1)** — service / helper; trace caller before enable. A: — · B: 28, 101, 102, 129, 130 · C: 20, 29, 237, 264, 265 · W: 107, 318, 328, 335, 351, 390, 395, 400, 408, 416

- **[lib/teams-alert.ts:1](../lib/teams-alert.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 78

- **[lib/telegram.ts:1](../lib/telegram.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 68, 137, 187

- **[lib/write-guard.ts:1](../lib/write-guard.ts#L1)** — service / helper; trace caller before enable. A: — · B: 22, 30, 43, 48, 53 · C: 13, 17, 24, 45, 49 · W: 32, 42, 49, 56, 74

### UI callers (50 files)

- **[app/(auth)/doi-mat-khau/page.tsx:1](../app/(auth)/doi-mat-khau/page.tsx#L1)** — service / helper; trace caller before enable. A: [app/(auth)/doi-mat-khau/page.tsx:11](../app/(auth)/doi-mat-khau/page.tsx#L11), [app/(auth)/doi-mat-khau/page.tsx:48](../app/(auth)/doi-mat-khau/page.tsx#L48) · B: — · C: — · W: 79, 107

- **[app/(auth)/login/page.tsx:1](../app/(auth)/login/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 31

- **[app/(dashboard)/audiences/page.tsx:1](../app/(dashboard)/audiences/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/audiences/page.tsx:90](../app/(dashboard)/audiences/page.tsx#L90), [app/(dashboard)/audiences/page.tsx:183](../app/(dashboard)/audiences/page.tsx#L183), [app/(dashboard)/audiences/page.tsx:190](../app/(dashboard)/audiences/page.tsx#L190), [app/(dashboard)/audiences/page.tsx:211](../app/(dashboard)/audiences/page.tsx#L211), [app/(dashboard)/audiences/page.tsx:213](../app/(dashboard)/audiences/page.tsx#L213) · C: — · W: 283, 348

- **[app/(dashboard)/automation/audience/page.tsx:1](../app/(dashboard)/automation/audience/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 347, 385

- **[app/(dashboard)/automation/page.tsx:1](../app/(dashboard)/automation/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 349, 360, 373, 410, 1001

- **[app/(dashboard)/campaigns/[id]/page.tsx:1](../app/(dashboard)/campaigns/[id]/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/campaigns/[id]/page.tsx:95](../app/(dashboard)/campaigns/[id]/page.tsx#L95), [app/(dashboard)/campaigns/[id]/page.tsx:112](../app/(dashboard)/campaigns/[id]/page.tsx#L112), [app/(dashboard)/campaigns/[id]/page.tsx:116](../app/(dashboard)/campaigns/[id]/page.tsx#L116), [app/(dashboard)/campaigns/[id]/page.tsx:126](../app/(dashboard)/campaigns/[id]/page.tsx#L126), [app/(dashboard)/campaigns/[id]/page.tsx:137](../app/(dashboard)/campaigns/[id]/page.tsx#L137) · C: [app/(dashboard)/campaigns/[id]/page.tsx:188](../app/(dashboard)/campaigns/[id]/page.tsx#L188) · W: 140

- **[app/(dashboard)/campaigns/ads-content/page.tsx:1](../app/(dashboard)/campaigns/ads-content/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/campaigns/ads-content/page.tsx:90](../app/(dashboard)/campaigns/ads-content/page.tsx#L90), [app/(dashboard)/campaigns/ads-content/page.tsx:181](../app/(dashboard)/campaigns/ads-content/page.tsx#L181) · C: — · W: 32

- **[app/(dashboard)/campaigns/page.tsx:1](../app/(dashboard)/campaigns/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/campaigns/page.tsx:3](../app/(dashboard)/campaigns/page.tsx#L3), [app/(dashboard)/campaigns/page.tsx:17](../app/(dashboard)/campaigns/page.tsx#L17), [app/(dashboard)/campaigns/page.tsx:109](../app/(dashboard)/campaigns/page.tsx#L109), [app/(dashboard)/campaigns/page.tsx:149](../app/(dashboard)/campaigns/page.tsx#L149), [app/(dashboard)/campaigns/page.tsx:153](../app/(dashboard)/campaigns/page.tsx#L153) · C: [app/(dashboard)/campaigns/page.tsx:763](../app/(dashboard)/campaigns/page.tsx#L763) · W: 107, 333

- **[app/(dashboard)/competitors/page.tsx:1](../app/(dashboard)/competitors/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 67, 485, 504

- **[app/(dashboard)/creative/brief/page.tsx:1](../app/(dashboard)/creative/brief/page.tsx#L1)** — service / helper; trace caller before enable. A: [app/(dashboard)/creative/brief/page.tsx:4](../app/(dashboard)/creative/brief/page.tsx#L4), [app/(dashboard)/creative/brief/page.tsx:235](../app/(dashboard)/creative/brief/page.tsx#L235) · B: [app/(dashboard)/creative/brief/page.tsx:88](../app/(dashboard)/creative/brief/page.tsx#L88), [app/(dashboard)/creative/brief/page.tsx:112](../app/(dashboard)/creative/brief/page.tsx#L112), [app/(dashboard)/creative/brief/page.tsx:162](../app/(dashboard)/creative/brief/page.tsx#L162), [app/(dashboard)/creative/brief/page.tsx:215](../app/(dashboard)/creative/brief/page.tsx#L215), [app/(dashboard)/creative/brief/page.tsx:239](../app/(dashboard)/creative/brief/page.tsx#L239) · C: — · W: 133

- **[app/(dashboard)/creative/components/CreativeCard.tsx:1](../app/(dashboard)/creative/components/CreativeCard.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/creative/components/CreativeCard.tsx:127](../app/(dashboard)/creative/components/CreativeCard.tsx#L127) · C: — · W: 35, 109

- **[app/(dashboard)/creative/page.tsx:1](../app/(dashboard)/creative/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/creative/page.tsx:52](../app/(dashboard)/creative/page.tsx#L52), [app/(dashboard)/creative/page.tsx:63](../app/(dashboard)/creative/page.tsx#L63), [app/(dashboard)/creative/page.tsx:97](../app/(dashboard)/creative/page.tsx#L97), [app/(dashboard)/creative/page.tsx:102](../app/(dashboard)/creative/page.tsx#L102), [app/(dashboard)/creative/page.tsx:104](../app/(dashboard)/creative/page.tsx#L104) · C: [app/(dashboard)/creative/page.tsx:132](../app/(dashboard)/creative/page.tsx#L132), [app/(dashboard)/creative/page.tsx:416](../app/(dashboard)/creative/page.tsx#L416), [app/(dashboard)/creative/page.tsx:417](../app/(dashboard)/creative/page.tsx#L417), [app/(dashboard)/creative/page.tsx:419](../app/(dashboard)/creative/page.tsx#L419), [app/(dashboard)/creative/page.tsx:422](../app/(dashboard)/creative/page.tsx#L422) · W: 423, 637, 739, 893, 1019, 1063, 1181, 3337, 3599, 3622, 4847, 5156

- **[app/(dashboard)/google-audit/page.tsx:1](../app/(dashboard)/google-audit/page.tsx#L1)** — 114: case "PASS": return <CheckCircle className="h-5 w-5 text-emerald-500" />;; 115: case "WARNING": return <AlertTriangle className="h-5 w-5 text-amber-500" />;; 116: case "FAIL": return <XCircle className="h-5 w-5 text-red-500" />;. A: — · B: [app/(dashboard)/google-audit/page.tsx:9](../app/(dashboard)/google-audit/page.tsx#L9), [app/(dashboard)/google-audit/page.tsx:34](../app/(dashboard)/google-audit/page.tsx#L34), [app/(dashboard)/google-audit/page.tsx:49](../app/(dashboard)/google-audit/page.tsx#L49), [app/(dashboard)/google-audit/page.tsx:65](../app/(dashboard)/google-audit/page.tsx#L65), [app/(dashboard)/google-audit/page.tsx:75](../app/(dashboard)/google-audit/page.tsx#L75) · C: [app/(dashboard)/google-audit/page.tsx:166](../app/(dashboard)/google-audit/page.tsx#L166) · W: 73

- **[app/(dashboard)/google-pmax/page.tsx:1](../app/(dashboard)/google-pmax/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/google-pmax/page.tsx:13](../app/(dashboard)/google-pmax/page.tsx#L13), [app/(dashboard)/google-pmax/page.tsx:103](../app/(dashboard)/google-pmax/page.tsx#L103), [app/(dashboard)/google-pmax/page.tsx:123](../app/(dashboard)/google-pmax/page.tsx#L123), [app/(dashboard)/google-pmax/page.tsx:178](../app/(dashboard)/google-pmax/page.tsx#L178), [app/(dashboard)/google-pmax/page.tsx:201](../app/(dashboard)/google-pmax/page.tsx#L201) · C: — · W: 200, 338, 373, 392

- **[app/(dashboard)/guide/page.tsx:1](../app/(dashboard)/guide/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/guide/page.tsx:21](../app/(dashboard)/guide/page.tsx#L21), [app/(dashboard)/guide/page.tsx:864](../app/(dashboard)/guide/page.tsx#L864), [app/(dashboard)/guide/page.tsx:866](../app/(dashboard)/guide/page.tsx#L866), [app/(dashboard)/guide/page.tsx:870](../app/(dashboard)/guide/page.tsx#L870) · C: — · W: 702

- **[app/(dashboard)/improvements/KeywordsView.tsx:1](../app/(dashboard)/improvements/KeywordsView.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/improvements/KeywordsView.tsx:12](../app/(dashboard)/improvements/KeywordsView.tsx#L12), [app/(dashboard)/improvements/KeywordsView.tsx:72](../app/(dashboard)/improvements/KeywordsView.tsx#L72), [app/(dashboard)/improvements/KeywordsView.tsx:83](../app/(dashboard)/improvements/KeywordsView.tsx#L83), [app/(dashboard)/improvements/KeywordsView.tsx:87](../app/(dashboard)/improvements/KeywordsView.tsx#L87), [app/(dashboard)/improvements/KeywordsView.tsx:106](../app/(dashboard)/improvements/KeywordsView.tsx#L106) · C: — · W: 133, 164

- **[app/(dashboard)/improvements/page.tsx:1](../app/(dashboard)/improvements/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/improvements/page.tsx:74](../app/(dashboard)/improvements/page.tsx#L74), [app/(dashboard)/improvements/page.tsx:230](../app/(dashboard)/improvements/page.tsx#L230), [app/(dashboard)/improvements/page.tsx:249](../app/(dashboard)/improvements/page.tsx#L249), [app/(dashboard)/improvements/page.tsx:250](../app/(dashboard)/improvements/page.tsx#L250), [app/(dashboard)/improvements/page.tsx:276](../app/(dashboard)/improvements/page.tsx#L276) · C: [app/(dashboard)/improvements/page.tsx:235](../app/(dashboard)/improvements/page.tsx#L235), [app/(dashboard)/improvements/page.tsx:285](../app/(dashboard)/improvements/page.tsx#L285), [app/(dashboard)/improvements/page.tsx:933](../app/(dashboard)/improvements/page.tsx#L933), [app/(dashboard)/improvements/page.tsx:939](../app/(dashboard)/improvements/page.tsx#L939), [app/(dashboard)/improvements/page.tsx:942](../app/(dashboard)/improvements/page.tsx#L942) · W: 630, 901, 928, 953

- **[app/(dashboard)/intelligence/page.tsx:1](../app/(dashboard)/intelligence/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/intelligence/page.tsx:3](../app/(dashboard)/intelligence/page.tsx#L3), [app/(dashboard)/intelligence/page.tsx:732](../app/(dashboard)/intelligence/page.tsx#L732), [app/(dashboard)/intelligence/page.tsx:733](../app/(dashboard)/intelligence/page.tsx#L733) · C: — · W: 145, 159, 763

- **[app/(dashboard)/notifications/page.tsx:1](../app/(dashboard)/notifications/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/notifications/page.tsx:12](../app/(dashboard)/notifications/page.tsx#L12), [app/(dashboard)/notifications/page.tsx:38](../app/(dashboard)/notifications/page.tsx#L38), [app/(dashboard)/notifications/page.tsx:105](../app/(dashboard)/notifications/page.tsx#L105), [app/(dashboard)/notifications/page.tsx:173](../app/(dashboard)/notifications/page.tsx#L173), [app/(dashboard)/notifications/page.tsx:224](../app/(dashboard)/notifications/page.tsx#L224) · C: [app/(dashboard)/notifications/page.tsx:239](../app/(dashboard)/notifications/page.tsx#L239) · W: 179, 190, 196, 226

- **[app/(dashboard)/page.tsx:1](../app/(dashboard)/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/page.tsx:3](../app/(dashboard)/page.tsx#L3), [app/(dashboard)/page.tsx:52](../app/(dashboard)/page.tsx#L52), [app/(dashboard)/page.tsx:467](../app/(dashboard)/page.tsx#L467), [app/(dashboard)/page.tsx:632](../app/(dashboard)/page.tsx#L632), [app/(dashboard)/page.tsx:681](../app/(dashboard)/page.tsx#L681) · C: [app/(dashboard)/page.tsx:973](../app/(dashboard)/page.tsx#L973), [app/(dashboard)/page.tsx:991](../app/(dashboard)/page.tsx#L991), [app/(dashboard)/page.tsx:1045](../app/(dashboard)/page.tsx#L1045), [app/(dashboard)/page.tsx:1076](../app/(dashboard)/page.tsx#L1076), [app/(dashboard)/page.tsx:1079](../app/(dashboard)/page.tsx#L1079) · W: 272, 850, 989

- **[app/(dashboard)/reports/page.tsx:1](../app/(dashboard)/reports/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/reports/page.tsx:26](../app/(dashboard)/reports/page.tsx#L26), [app/(dashboard)/reports/page.tsx:110](../app/(dashboard)/reports/page.tsx#L110), [app/(dashboard)/reports/page.tsx:222](../app/(dashboard)/reports/page.tsx#L222), [app/(dashboard)/reports/page.tsx:232](../app/(dashboard)/reports/page.tsx#L232), [app/(dashboard)/reports/page.tsx:233](../app/(dashboard)/reports/page.tsx#L233) · C: — · W: 220

- **[app/(dashboard)/toolkit/manual-bid/page.tsx:1](../app/(dashboard)/toolkit/manual-bid/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/toolkit/manual-bid/page.tsx:24](../app/(dashboard)/toolkit/manual-bid/page.tsx#L24), [app/(dashboard)/toolkit/manual-bid/page.tsx:121](../app/(dashboard)/toolkit/manual-bid/page.tsx#L121), [app/(dashboard)/toolkit/manual-bid/page.tsx:127](../app/(dashboard)/toolkit/manual-bid/page.tsx#L127), [app/(dashboard)/toolkit/manual-bid/page.tsx:151](../app/(dashboard)/toolkit/manual-bid/page.tsx#L151), [app/(dashboard)/toolkit/manual-bid/page.tsx:185](../app/(dashboard)/toolkit/manual-bid/page.tsx#L185) · C: — · W: 149

- **[app/(dashboard)/viec-hom-nay/page.tsx:1](../app/(dashboard)/viec-hom-nay/page.tsx#L1)** — service / helper; trace caller before enable. A: — · B: [app/(dashboard)/viec-hom-nay/page.tsx:32](../app/(dashboard)/viec-hom-nay/page.tsx#L32), [app/(dashboard)/viec-hom-nay/page.tsx:38](../app/(dashboard)/viec-hom-nay/page.tsx#L38), [app/(dashboard)/viec-hom-nay/page.tsx:47](../app/(dashboard)/viec-hom-nay/page.tsx#L47), [app/(dashboard)/viec-hom-nay/page.tsx:110](../app/(dashboard)/viec-hom-nay/page.tsx#L110), [app/(dashboard)/viec-hom-nay/page.tsx:127](../app/(dashboard)/viec-hom-nay/page.tsx#L127) · C: [app/(dashboard)/viec-hom-nay/page.tsx:215](../app/(dashboard)/viec-hom-nay/page.tsx#L215) · W: 147

- **[components/AIChatbot.tsx:1](../components/AIChatbot.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 121

- **[components/CampaignAnalysisPanel.tsx:1](../components/CampaignAnalysisPanel.tsx#L1)** — 114: case "PAUSE_CAMPAIGN":    return t("panels.analysis.apply.pause");; 115: case "SET_DAILY_BUDGET":  return t("panels.analysis.apply.budget", { amount: vnd(a.newDailyBudget, loc) });; 122: case "PAUSE_CAMPAIGN":; 124: case "SET_DAILY_BUDGET":. A: — · B: 64, 132, 136, 156, 186 · C: 120, 171, 286 · W: 182, 200

- **[components/CampaignTable.tsx:1](../components/CampaignTable.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 36, 58, 62, 65, 436 · C: 406, 989 · W: 571, 626

- **[components/ConfirmWriteDialog.tsx:1](../components/ConfirmWriteDialog.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 58, 59, 100, 105, 116 · C: 30, 31, 47, 100, 116 · W: 33, 103

- **[components/EditBudgetModal.tsx:1](../components/EditBudgetModal.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 64 · C: — · W: 68

- **[components/EditRsaModal.tsx:1](../components/EditRsaModal.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 30, 59, 73, 86, 148 · C: 172, 173, 216 · W: 102, 146

- **[components/GoogleAutomationTab.tsx:1](../components/GoogleAutomationTab.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 16, 24, 36, 102, 138 · C: 262 · W: 180

- **[components/GoogleCreativePanel.tsx:1](../components/GoogleCreativePanel.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 15, 77, 95, 161, 162 · C: 758, 1902, 3129, 3140 · W: 197, 273, 350, 438, 571, 822, 897

- **[components/NbaTriage.tsx:1](../components/NbaTriage.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 21, 24, 30, 113, 122 · C: — · W: 159

- **[components/NotificationBell.tsx:1](../components/NotificationBell.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 16, 184, 186 · C: — · W: 89, 102

- **[components/SessionProvider.tsx:1](../components/SessionProvider.tsx#L1)** — service / helper; trace caller before enable. A: 47 · B: — · C: — · W: 58

- **[components/ads-content/CompareDialog.tsx:1](../components/ads-content/CompareDialog.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 31

- **[components/automation/ApprovalLifecyclePanel.tsx:1](../components/automation/ApprovalLifecyclePanel.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 9, 37, 57, 66, 72 · C: 9, 20, 24, 25, 34 · W: 38

- **[components/automation/ApprovalObservationForm.tsx:1](../components/automation/ApprovalObservationForm.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 7, 8, 23, 44 · C: 7, 8, 21, 23, 29 · W: 22

- **[components/automation/CampaignSnapshotPanel.tsx:1](../components/automation/CampaignSnapshotPanel.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 10, 22, 36, 37, 48 · C: — · W: 37

- **[components/case/api.ts:1](../components/case/api.ts#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 24, 32, 46

- **[components/creative/BriefBuilder.tsx:1](../components/creative/BriefBuilder.tsx#L1)** — service / helper; trace caller before enable. A: 13, 113 · B: 20, 118, 144, 152, 169 · C: — · W: 213

- **[components/creative/BriefReviewPanel.tsx:1](../components/creative/BriefReviewPanel.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 37 · C: — · W: 36

- **[components/dashboard/KpiAnalysisPanel.tsx:1](../components/dashboard/KpiAnalysisPanel.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 112

- **[components/dashboard/NextBestActions.tsx:1](../components/dashboard/NextBestActions.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 23, 160 · C: — · W: 110

- **[components/dashboard/company-comparison.tsx:1](../components/dashboard/company-comparison.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 68, 210, 342, 347 · C: — · W: 208

- **[components/inbox/QualityActionBrief.tsx:1](../components/inbox/QualityActionBrief.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 20, 57, 61 · C: 12, 34 · W: 61

- **[components/jobs/checkpoint-recovery.tsx:1](../components/jobs/checkpoint-recovery.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 18

- **[components/policy-radar/ActionPlanPanel.tsx:1](../components/policy-radar/ActionPlanPanel.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 121

- **[components/policy-radar/AddPolicyItemDialog.tsx:1](../components/policy-radar/AddPolicyItemDialog.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 57

- **[components/policy-radar/PolicyDetailPanel.tsx:1](../components/policy-radar/PolicyDetailPanel.tsx#L1)** — service / helper; trace caller before enable. A: — · B: — · C: — · W: 39

- **[components/search/SearchTermsTab.tsx:1](../components/search/SearchTermsTab.tsx#L1)** — service / helper; trace caller before enable. A: — · B: 58, 74, 78, 220, 237 · C: 289, 366 · W: 219, 236


Snapshot HEAD metadata: `ce1f330b80828e037ead9545489f40879a933d49`. HEAD không chứng minh working copy hay deployment hiện tại.

- **[lib/measure/google-goal-fix.ts:1](../lib/measure/google-goal-fix.ts#L1)** — measurement service; control/write/undo evidence lines: 36, 42, 43, 75, 76, 101, 105, 106, 112, 125, 140, 144, 145, 152, 161, 163, 164. Runtime UNKNOWN.

- **[lib/measure/gtm-fix.ts:1](../lib/measure/gtm-fix.ts#L1)** — measurement service; control/write/undo evidence lines: 29, 34, 95, 102, 103, 110, 122, 124, 127, 128, 131, 138, 142, 145, 150, 154, 172, 176, 177, 180, 182, 184, 185, 186. Runtime UNKNOWN.

- **[lib/measure/gtm-api.ts:1](../lib/measure/gtm-api.ts#L1)** — measurement service; control/write/undo evidence lines: 72, 83, 87, 149. Runtime UNKNOWN.
