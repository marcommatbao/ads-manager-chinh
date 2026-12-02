# AdsCommand — MCP → server-enforced bounded automation

Ngày: 01/12/2026. Baseline mã: `6bf8d90`. Trạng thái: **KẾ HOẠCH ĐÃ RÀ SOÁT — chưa triển khai, không cấp quyền ghi hoặc bật tự động**.

## Tóm tắt điều hành

- **Đã đạt:** báo cáo theo lịch trên Claude, đọc dữ liệu qua MCP, discovery tạo/đọc lại phiên và một pilot ngân sách Google có giám sát, khôi phục đúng giá trị theo bằng chứng người dùng cung cấp.
- **Làm tiếp đầu tiên:** S1 — xác minh kết quả sau hoàn tác và lưu đối soát bền vững. Không lặp pilot thật để thay thế kiểm thử các tình huống lỗi.
- **Chạy song song:** S0 — xác minh ba cảnh báo khóa bí mật, runtime/storage và token Meta sau restart. Thiếu quyền host được ghi là blocker của nghiệm thu, không chặn sửa/test offline.
- **Sau đó:** S2 kiểm thử an toàn → S3 chính sách Admin có authority phía server → S4 shadow không ghi Ads → S5 canary tự động giới hạn sau khi được cấp quyền mới. S6 đo lường bắt đầu từ baseline, không đợi hết mới thu thập.
- **Không làm:** full-auto, tự tăng ngân sách bằng prompt, tự tái gửi lệnh chưa rõ kết quả, bỏ vùng loại trừ để ép Planner chạy, hoặc coi quyền pilot cũ là quyền ghi định kỳ.
- **Bàn giao mỗi giai đoạn:** mã nguồn + test + bằng chứng + runbook + trạng thái chặn; chỉ mở giai đoạn tiếp khi đạt điều kiện tương ứng.

### Gói triển khai đầu tiên đề xuất — S1

1. Chuẩn hóa mô tả kết quả mong đợi cho Google budget undo: original change, account/campaign/budget resource, currency, restore value và trạng thái liên quan.
2. Đọc lại có giới hạn sau một lần gửi; không gửi lại mutation khi đọc chưa khớp/timeout.
3. Lưu quan sát, trạng thái uncertain và liên kết forward/inverse để phục hồi qua restart; chỉ đánh dấu khôi phục đã xác minh khi đủ bằng chứng.
4. Kiểm thử fixture: thành công, chậm, lỗi đọc, lỗi history sau gửi, restart, cạnh tranh và không undo-of-undo tự động.
5. Chạy test/typecheck/lint/build an toàn và kiểm thử staging đúng đích trước khi xin nghiệm thu live. Không cần thêm quyền ghi live chỉ để bắt đầu gói code/test này.


## 1. Context

Đây là roadmap tiếp theo cho AdsCommand, không thay toàn bộ roadmap marketing. Tài liệu đối chiếu gồm `AGENTS.md`, `CLAUDE.md`, phần cập nhật mới nhất của `BAO-CAO-NANG-CAP-MCP-2026-11-30.md`, các phần constraints/scope/audit/design/roadmap của `ADSCOMMAND-GITHUB-UPGRADE-PLAN.md`, phần đầu inventory, completion gates và R3 recovery design; source anchors ở mục 5. Kết quả ngày 01/12 ưu tiên hơn các trạng thái lịch sử mâu thuẫn. Báo cáo và plan là tài liệu tiến độ, không phải authority cho provider writes.

Mini-Spec Playbook v2: hai đường gốc `projects/angimom/MINI_SPEC_PLAYBOOK.md` và `projects/audit-ads/MINI_SPEC_PLAYBOOK.md` không khả dụng theo đầu vào; dùng **skeleton được ghi lại trong yêu cầu**, không tuyên bố đã đọc hai file đó. Các mục Context, Goal, Constraints, Scope A–E, Audit Before Build, ONE Design Choice, Test Plan, Success Criteria, rollout/rollback/report bên dưới là cấu trúc áp dụng.

### Baseline và mức bằng chứng

| Hạng mục | Bằng chứng hiện có | Khoảng trống / hệ quả |
|---|---|---|
| MCP/discovery | User cung cấp kết quả live thấy 26 tools, discovery create/read revision 1 thành công; 29 candidates, trả 10 | Không phải uptime/SLA hay chứng nhận mọi tool write |
| Planner | Live bị chặn bởi 2 languages và 17 excluded locations; `PLANNER_MULTIPLE_LANGUAGES`, `PLANNER_EXCLUDED_LOCATIONS_UNSUPPORTED` | Chưa có success history/metrics; không sửa targeting cho Planner chạy được; backlog riêng |
| Pilot Google 01/12 | MBC/account `2190685994`, campaign `23952748028`, budget `customers/2190685994/campaignBudgets/15653829776`: 300000 → 285000 → 300000 VND/ngày; giữ ENABLED; **2 writes** | User-supplied live evidence, không phải agent gọi độc lập trong lượt này. Quyền pilot đã dùng hết; không phải recurring permission |
| Undo pilot | API trả `needs_reconciliation`, không resend; đọc lại độc lập và history do user cung cấp xác nhận 300000, original entry có undoneAt | Khôi phục được theo đối soát; API chưa tự verified. Entry restore còn undoable không là lệnh undo-of-undo |
| Target cũ | Campaign `24262144266` đã bị hủy khỏi scope | Không dùng lại làm test/canary mặc định |
| Google budget guard | Source kiểm account/resource/currency, explicitlyShared=false, referenceCount=1, đúng một campaign liên kết, fingerprint trước apply/undo | Không có provider CAS; external writer có thể chen giữa read/check/write |
| Meta startup | Source đã sửa Admin saved credentials precedence, giữ fallback và ưu tiên dịch vụ khác | Chưa nghiệm thu live post-restart với volume và encryption key giữ nguyên; không coi code/test là durability proof |
| Host secrets | Báo cáo host có 3 warnings; chi tiết chưa biết, chưa đóng | Cần owner host/security xử lý đúng đối tượng; scan current tree không chứng minh historical artifacts sạch |
| Runtime/source authority | Workspace này không có live ADS authorization; host MCP từng `PROJECT_NOT_FOUND`/ads list rỗng | Không chẩn đoán ngược thành Ads account không tồn tại; không có runtime attestation mới ở đây |
| Scheduled Claude report | Có lịch báo cáo và ảnh history theo user | Là reporting workflow; không cấp server automatic mutation authority |
| Tests lịch sử | Report ghi 112/106/30/51 pass theo các suite khác nhau | Có trùng; không cộng thành tổng, không coi full regression sau pilot đã chạy |

## 2. Goal — một câu

Chuyển AdsCommand từ thao tác MCP có giám sát sang khả năng tự động giới hạn do server thực thi, chỉ kích hoạt từng action trong scope owner duyệt sau khi authority, persistence, reconciliation và vận hành được kiểm chứng.

## 3. Constraints

1. Lượt này chỉ tạo tài liệu này: không code/UI, test/build, secret reads, provider calls, config/runtime writes, deployment, commit hoặc push. Các lệnh/check dưới đây là công việc tương lai, không phải kết quả đã chạy.
2. Giữ Next.js 16/React 19/TypeScript modular monolith, connectors/jobs/stores hiện có; không thêm agent platform, SDK hay UI library không cần thiết. Trước code Next phải đọc guide phù hợp trong `node_modules/next/dist/docs/`.
3. `CLAUDE.md` hiện loại automatic campaign mutation khỏi scope triển khai đang ghi nhận. Roadmap này đề xuất scope tương lai; main/owner phải cập nhật scope công việc khi giao implementation, không dùng plan để tự mở ghi.
4. MCP `apply_change` vẫn yêu cầu explicit user approval trong conversation và `confirm="XAC NHAN"`. Không sửa description/prompt, boolean hay client token để giả standing authorization; confirm string tự nó cũng không là trusted human event. Capability standing policy riêng phải được server xác thực và nghiệm thu trước khi dùng.
5. Readiness là điều kiện kỹ thuật, không là provider consent hoặc quyền kinh doanh. Thiếu owner, scope, action, currency, cap, thời hạn, attestation hoặc consent → deny. Không kế thừa 5%/300000/20 writes từ pilot thành policy.
6. Business rules quản trị qua Admin versioned policy, không hidden env knobs. Provider hard safety constants/protocol limits vẫn là code được review; policy chỉ được siết thêm, không vô hiệu hóa chúng.
7. Không đổi missing/unknown/stale thành zero. Không dùng campaign name làm bằng chứng độc lập đủ mạnh cho company/account authority mới. Không gửi credentials/prompts/raw provider payload vào ledger.
8. Một beta chuẩn dùng chung/app; không dựng backend/DB/worker khác để thử. Staging phải xác minh endpoint + actual DB/schema/volume/account, không dựa domain/label. Provider sandbox/test account phải được chỉ định rõ; không giả định provider có sandbox đủ mọi action.
9. Preview tối đa 4h (`mb.env=preview`, `mb.owner`, `mb.autostop=4`, `restart: "no"`); staging mặc định 12h (`mb.env=staging`, `mb.owner`, `restart: "no"`), CPU/RAM theo chính sách. Dev process có watchdog/lệnh dừng. Scheduler không tạo quyền 24/7, không tự gia hạn hay gắn longrun; ngoại lệ cần phê duyệt vận hành riêng.
10. Không tháo guard `EXECUTION_COORDINATION_UNVERIFIED` hay các null runtime gates bằng config. Không tuyên bố legacy surfaces đã được coordinator mới bảo vệ khi chưa trace/migrate từng sink.

## 4. Scope A–E

Các nhãn A–E giữ nhóm nghiệp vụ của roadmap trước để giới hạn việc làm, không là năm hệ thống cần xây lại.

| Nhóm | Scope roadmap này | Ngoài scope / liên kết backlog |
|---|---|---|
| A — Nguồn và hồ sơ nghiệp vụ | Secrets/runtime/storage attestation; authoritative company/account mapping; currency/timezone, freshness/lag/coverage gates | Planner success path và profile enrichment riêng; không đoán conversions=orders |
| B — Chẩn đoán và cơ hội | Dùng proposal/evidence hiện có làm đầu vào chuẩn hóa, hash và reject dữ liệu không đủ | Không xây lại discovery/Inbox hoặc cho LLM tự chọn ngân sách |
| C — Workflow vận hành | Scheduled shadow, scoped occurrences, notification/audit/reconciliation queues, ownership và kill switch | Claude recurring report không biến thành execution scheduler; không xây kênh chat mới |
| D — Duyệt và thực thi | Undo verification, durable lifecycle, server authority/standing policy, quotas/idempotency, action adapters và tiny gated canary | Không full-auto, không enable budget hiện tại, không blanket migrate mọi action một lần |
| E — Hỗ trợ nội dung và đo kết quả | Operational metrics, proposal quality và business measurement handoff | Creative/landing/experiments và causal outcome attribution là backlog riêng; không ROI claim từ pilot |

## 5. Audit Before Build

### 5.1 Exact source anchors đã kiểm tra

Dòng là mốc ở working copy baseline; rebase phải kiểm lại. Các file mới ở mục 7 là **proposed**, không nhầm với mã đã tồn tại.

| Mốc | Điều quan sát được và việc phải tận dụng |
|---|---|
| `lib/mcp/tools/write.ts:30`, `:193`, `:207`, `:220`, `:299`, `:336` | ASK explicit approval; apply kiểm gates/fingerprint rồi claim trước applyProposal. Readback hiện chỉ status/budget, không undo; undo dm delegate mutation rồi update history. S1 phải thêm typed undo verification, không xây đường ghi thứ ba |
| `lib/mcp/proposal-claims.ts:10`, `:49`, `:72`, `:106`, `:115` | SQLite claim `submitted/verified/unknown`, full immutable proposal hash, transaction cap, không release/replay API. JSON proposal cross-store race còn được comment thừa nhận; submitted ở đây là reservation trước I/O, không chắc đã gửi |
| `lib/mcp/proposals.ts:13`, `:90`, `:100`, `:116` | TTL 15 phút, confirm, markUsed, budget guard/cooldown. Không thay hard constants bằng policy bypass |
| `lib/campaigns/mutations.ts:65`, `:99`, `:125`, `:131`, `:145` | Ownership query + fingerprint; validate_only riêng; budget update thật và log; comment xác nhận không provider CAS |
| `lib/writes/undo.ts:46` | planUndo kiểm expected-current; không thay bằng cached undoable boolean |
| `lib/automation/approval-store.ts:58`, `:65`, `:100` | execute vẫn hard-blocked; observation chỉ ghi nhận, không giải phóng quyền/quota |
| `lib/automation/execution-coordinator.ts:129`, `:145`, `:176`, `:193`, `:204`, `:259`, `:285` | Policy/source/authorization registry, revoke, transaction consume+claim+budget reservation, immutable outcomes. Chưa chứng minh trusted standing-policy ingestion hay runtime shared storage |
| `lib/automation/execution-reservations.ts:11`, `lib/automation/reconciliation.ts:18` | Single-process JSON reservation không thay shared transactional coordinator; equality không chứng minh ai ghi, reconciliation không release quota |
| `lib/automation/policy.ts:31`, `:117`, `:131`, `:156`; `app/api/automation/policy/route.ts:7` | Default off/draft, draft-save bắt version và audit intent; limits projection không tự authorize. Route super_admin không đủ standing-policy lifecycle |
| `lib/supervised-keywords/runtime.ts:19`; `lib/supervised-meta/runtime.ts:20` | Gate async null; Meta knownTarget/account mapping/discover chưa operational. Không dùng legacy pilot để chứng nhận adapter mới |
| `instrumentation.node.ts:48`, `:67`; `lib/settings/saved-credentials.ts:11`, `:54`, `:73`; `lib/connect/meta-runtime.ts:62` | Startup decrypt checks, saved Admin precedence, gateway runtime branch. Audit exact configured mode; chưa xác minh deployment/restart |
| `lib/jobs/source-lease.ts:7`, `:38`; `lib/jobs/runner.ts:44`; `lib/jobs/tick.ts:12`, `:44` | Protected source allowlist chỉ measure_monitor/write_outcomes/weekly_report, durable admission khác lifetime exclusion. Không tự bao phủ auto-mutation jobs |
| `docker-entrypoint.sh:89`, `:94`, `:95`, `:103`, `:136`, `:152` | Main cron/AB/improvements/tick, crond có thể fail mà app vẫn chạy; launcher chưa chứng minh inherited lock |
| `app/api/automation/google/budget-optimizer/route.ts:86`, `:235` | Cron auth/job guard và direct provider mutate; registry/manual_only không đồng nghĩa route không thể chạy |
| `app/(dashboard)/settings/automation/page.tsx:14`; `components/settings/KeywordExecutionPolicyPanel.tsx`; `components/ui/button.tsx`; `lib/i18n/messages/vi/settings.ts` | Admin automation đã chứa legacy auto-apply/discovery/execution panels; reuse tokens/components/i18n, trình bày authority từng capability |
| `vitest.config.ts:6`; `package.json` scripts | Default test config chưa tách live/fixture toàn diện. Phải kiểm discovery/test side effects trước full safe run |

### 5.2 Audit deliverables trước build/activation

- Main lập runtime attestation redacted: canonical app/repo/stack/owner, image SHA, service entrypoints, replica count, scheduler bên trong/bên ngoài, data mount và filesystem, cùng lock inode, SQLite/WAL/backup permissions, heartbeat/timezone. Không in env/token/crontab có bearer.
- Security owner lấy đúng 3 host warning IDs + artifact/history scope; phân loại/thu hồi/rotate đúng credentials theo quyền, evidence closure và kiểm connector hậu xử lý. Không rotate encryption key của settings tùy tiện; bảo toàn khả năng giải mã, không chép secret vào report. Nếu host RBAC chặn thì ghi đúng blocker, không coi warning đã giải quyết.
- Reconcile inventory cũ với HEAD: từng UI/API/MCP/internal/bulk/cron/manual/recover → sink → actor/tenant/account/action → authority → quota → readback → undo → runtime owner. Mỗi dòng có IN (migrate), OUT (blocked cho scope mới), hoặc EXCEPTION (legacy độc lập có owner, giới hạn, thời hạn, rủi ro được chấp nhận). Không im lặng tắt legacy.
- Đặc biệt trace status/budget UI, Search/PMax controls, audit auto-fix, Improvements applyOne/bulk/cron, cases, launch, generic undo, Meta rules/pause/budget/audiences/CAPI, GTM/conversion settings. Không coi POST/validate là thuần read khi helper có side effects; GTM validate có thể tạo/xóa workspace. Test direct sink/internal caller, không chỉ UI.
- Kiểm canonical beta hiện có qua README/deploy record và app registry/Coolify khi có quyền. Chưa biết owner/target thì không deploy stack khác. Việc planning không bị chặn bởi việc chưa có runtime access.

## 6. ONE Design Choice

**Mở rộng authority/coordinator hiện có thành lớp server admission theo từng action; giữ supervised MCP và thêm standing-policy capability riêng, dùng chung durable lifecycle và action-specific adapters.** Không tạo autonomous client hoặc coordinator song song.

```text
Existing evidence/proposal → typed immutable decision + current source binding
  ├─ MCP supervised: explicit approval hiện hữu, không đổi contract
  └─ scheduler: server-issued standing-policy grant đã human approve
        ↓ current permission/policy/revocation/kill/source/action checks
  atomic authorization consume + occurrence dedupe + quota reservation + claim
        ↓ action-specific preflight → submission intent → provider once
  readback / receipt → verified OR uncertain → read-only reconciliation
        ↓ append-only audit + human review / separately authorized safe inverse
```

### 6.1 Authority và Admin configuration contract

Tái sử dụng draft policy hiện có; thêm schema migration và human-only approval/revoke ingress, không đổi draft POST thành enable. Đề xuất endpoint mới dưới `/api/automation/policy/approve` và `/revoke`, tên chính xác chốt khi implementation; chưa tồn tại. Human session được server resolve lại, tenant/RBAC, must-change-password, CSRF/origin theo auth hiện hành, expected revision, lý do và audit bắt buộc. Body không được tự gán approver/owner hay trạng thái approved. MCP key, cron token, imported JSON, LLM và scheduler không được approve/edit/renew policy. Business owner chốt limits; admin kỹ thuật không được tự đặt consent thay owner. Quy tắc hai người cho money actions cần owner quyết định trước activation.

Policy version bất biến sau approve; edit tạo draft revision mới, không sửa grant đã cấp. Version mới/revoke/expiry làm pending decisions mất hiệu lực; server lưu current epoch/revocation và kiểm trong transaction admission, kiểm lại sát submission. Không claim atomic revoke đối với provider request đã in-flight: revoke chặn admission mới, đánh dấu in-flight để readback/reconcile; không cancel giả hay resend. Revocation/kill phải hoạt động cả khi UI không mở và sau restart. Permission user/connector bị thu hồi thì deny execution, giữ claims, giao read-only reconcile cho identity còn quyền; không tự nâng quyền.

| Nhóm policy bắt buộc trước activation | Contract |
|---|---|
| Identity/authority | Policy ID/revision/hash, tenant/company, owner + human approver IDs/times/reason, provider-consent reference, validFrom/expiresAt/revokedAt, authorized executor identity và schedule ID |
| Scope | Explicit account/entity/parent/action allowlists; deny/protected lists thắng allow; thiếu allowlist deny. Không wildcard mặc định, không cho scheduler chọn company từ client body |
| Action | Action schema/version, immutable diff, expected-current + source hash, allowed direction và action-specific restrictions. Budget/status/negative/undo là quyền khác nhau; resume/launch/bulk không kế thừa pause permission |
| Money | Account currency từ nguồn, integer minor-unit scale, Google micros conversion an toàn/overflow check; floor/ceiling, per-change absolute và %, aggregate absolute deltas per run/day; không net decrease với increase để né trần; không FX ngầm |
| Rate/quota | Write attempts/items per action/run/day/account/company; cooldown, max in-flight, reservation strategy; timezone/day boundary và rolling-window anti-burst do owner chọn. Unknown/claimed tính vào quota |
| Source quality | Min sample/window, freshness/max age, coverage, attribution lag, confidence và permitted source; owner đặt số cụ thể; stale/missing/partial ngoài chuẩn deny |
| Schedule | Cadence/timezone/quiet hours, source occurrence identity, maximum lateness, no catch-up mutation mặc định, run TTL ≤ runtime TTL; duplicate tick/manual/restart cùng occurrence chỉ admission một lần |
| Kill/audit | Global + company + capability + policy kill, reason/actor/time, retained audit/receipts, alert destination và người xử lý uncertain |

Các con số draft mặc định trong source không là approved business limits. Activation yêu cầu owner điền **giá trị cụ thể cho mọi trường áp dụng**, gồm zero rõ ràng nếu deny; unknown không dùng fallback để ghi. Kill/technical readiness là lớp bổ sung, không thay authority. Admin UI chỉ là editor/observer; direct API/internal calls vẫn phải bị server từ chối.

### 6.2 Lifecycle, atomicity và crash windows

Lifecycle mục tiêu là contract cần map/migrate, không tuyên bố schema hiện có đã có đủ states. Giữ nguyên legacy IDs/hash/claims; không relabel lịch sử làm bằng chứng mới.

| State / transition | Bằng chứng và xử lý |
|---|---|
| `prepared` → `blocked/expired/revoked` hoặc `claimed` | Prepared là normalized immutable diff/source/policy revision, chưa quyền gửi. Admission transaction kiểm current authority + consume grant/decision + unique occurrence/idempotency + quota reservation + claim. Failed transaction không gửi |
| `claimed` → `submitted` | Append durable submission intent ngay trước I/O; submitted nghĩa **có thể đã gửi**, không phải accepted. Recheck local kill/revoke/preconditions trước intent; không giữ SQLite transaction qua network |
| `claimed` sau crash | Không biết có I/O hay chưa nếu marker không chứng minh được; bảo thủ thành uncertain, giữ quota/claim. Không tự reclaim theo TTL/PID/deadline |
| `submitted` → `verified` | Provider response/receipt gắn action + authoritative readback đúng account/parent/resource/currency/approved fields, timestamp hợp lệ. HTTP 200/accepted hoặc equality đơn lẻ không đủ causal proof |
| `submitted` → `uncertain` | Timeout, delayed/mismatch readback, partial batch, auth mất, log/storage failure sau gửi hoặc crash trước settle. Không replay, không giảm quota, không cho proposal khác né claim trên cùng scope đang unresolved |
| `uncertain` → `reconciled` | Read-only observation append với evidence/source/time/reviewer, classified confirmed-applied / confirmed-not-applied / external-conflict / still-unknown. Không sửa lịch sử thành success tùy tiện; still-unknown giữ pending. Reconciled không tự tái cấp authority hoặc resend |
| `verified/reconciled-applied` → inverse `prepared` | Inverse là action mới, bind original execution + exact before/after + account/resource/parent + expected-current + policy/approval riêng; tự động compensation chỉ khi policy riêng explicitly cho phép và adapter đã qualified |
| inverse verified → original `undone` | Chỉ đánh original undone khi restore readback verified; undo response uncertain giữ link pending, có thể đối soát tiếp. Restore entry không tự là instruction đảo lần nữa |

Current MCP claim `submitted` trước apply phải map thành “potentially submitted”, không suy thành đã gửi. `unknown` map uncertain; các quota cũ có thể double count với legacy audit theo source: giữ bảo thủ, migration không trừ nếu không chứng minh trùng. Idempotency bind policy version + schedule/occurrence + account/resource/action + diff hash; key khác không cho repeat cùng quyết định. Existing permanent claim không được xóa/release để retry. Reconciliation có thể xác nhận không áp dụng nhưng muốn thử mới vẫn cần quyết định/authority mới và owner review; không tự release quota lịch sử.

Target transaction phải nằm trong cùng verified store cho authorization, revocation epoch, claims, reservations và occurrence dedupe. JSON approval/policy + SQLite hiện không tự tạo cross-store atomicity: đề xuất nhập approved snapshot/current authority vào coordinator bằng trusted transaction, JSON giữ projection/compatibility; không hai writable sources of truth. Append intent/outcomes với sequence/schema version, hash và redacted evidence references. Unknown legacy quota hoặc schema/currency không đọc được → deny.

Crash sau provider accept trước history/markUsed/settle vẫn uncertain và non-replayable. Logging failure không đổi kết quả thành retryable. Definitive pre-send validation denial có thể terminal rejected nhưng claim/reservation đã có không tự thu hồi trong phiên bản đầu; owner thấy conservative usage. Không hứa exactly-once provider side effect; bảo đảm local at-most-one admission và không tự replay unknown.

### 6.3 Action-specific verification / inverse

S1 ưu tiên Google daily-budget undo của dm history: persist restore target và original change ID ngay khi prepare; verify exact company/account/campaign/budget resource/currency/amount, safe ownership và unchanged relevant status. Chuẩn hóa Google ENABLED/ACTIVE ở typed adapter, không so string tùy ý. Đọc sau undo dùng expected restore, không generic `summary.before` của forward action. Persist receipt/observations và link history kể cả khi history update fail; tránh trạng thái `undoneAt` bị hiểu thành verified trước readback.

Không dùng cached undoable/boolean trong process làm quyền. Mỗi inverse re-read original + current + external conflict, fingerprint/revision, action permission và reservation. Không tự undo restore entry; không hoàn tác spend/learning đã phát sinh. Generic guard/case/launch undo chưa có đầy đủ proof phải trả unsupported-verification/uncertain và giữ supervised; không ép API luôn true. Partial batch có per-item ledger, không retry cả batch.

Google shared-budget guard giữ nguyên và test unknown/shared/reference drift. Không provider CAS nên local lock không chặn Ads UI/external automations; yêu cầu owner phối hợp writers, preflight sát gửi, readback và conflict halt. Nếu không thể chứng minh scope không có writer cạnh tranh hoặc action có risk vượt mức chấp nhận, budget auto tiếp tục blocked. Meta cần authoritative account/parent mapping, CBO/ABO/effective-status/last-active safety và provider-specific receipts; không inherit Google qualification.

### 6.4 Runtime, scheduler và recovery

Single canonical executor là topology khởi đầu đề xuất, chỉ chấp nhận khi attested exact image/mount; nhiều replica có SQLite file khác nhau hoặc filesystem locking chưa xác minh → auto deny. Shared SQLite file không tự chứng minh locks đúng trên network filesystem. Multi-host cần thiết kế transactional authority riêng trước mở rộng; không bật bằng env bypass.

Source jobs (`measure_monitor`, `write_outcomes`, `weekly_report`) có lease riêng, **không gộp** với mutation authority. R3 offline recovery giữ thiết kế inherited lifetime flock của actual app process, same lock inode/mount, kiểm su-exec/descendants/exact Alpine image, controlled quiescence cho legacy writers, backup nhất quán; không HTTP unlock hay TTL unlock. Chưa có drill thì recovery vẫn unavailable. Source/report recovery không authorize mutation hoặc replay occurrence. Notification deferred delivery có ledger/ownership riêng; duplicate delivery khác duplicate provider write.

Automation schedule đăng ký explicit action/scope, due occurrence, expiry, heartbeat và deployment lifetime; cron auth chỉ xác thực job identity. Tick fallback, entrypoint, manual và catch-up phải dedupe; không catch-up writes sau downtime nếu không có policy explicit và fresh decision. 7-day shadow có thể gồm nhiều phiên staging 12h do người vận hành khởi động hợp lệ, ghi gaps; không giữ beta sống trái TTL để đủ số ngày.

## 7. Roadmap ưu tiên, dependencies và file work

Không có cơ sở capacity đủ để hứa giờ/ngày implementation; chỉ stage ordering và exit milestones. Main chia task/estimate sau audit, theo owner và độ lớn thực; không đặt KPI tùy ý. S0 song song S1/S2; mọi activation phụ thuộc S0. S3 draft/design có thể bắt đầu khi S1/S2 đang làm, nhưng gate acceptance không được vượt.

| Stage | Work packages / file dự kiến | Dependency và exit milestone |
|---|---|---|
| **S0 — secrets/runtime/persistence attestation** | Main + security/ops owner: redacted warning register/closure, canonical beta/replicas/mount/lock/schedules/consent; kiểm `instrumentation.node.ts`, `lib/settings/saved-credentials.ts`, `lib/connect/meta-runtime.ts`, Dockerfile/entrypoint và R3 drills | Song song S1; trước S4 evidence runtime và trước mọi write mới. Meta Admin config phải sống qua controlled restart với encryption key/volume nguyên và scoped read hợp lệ; không tự rotate encryption key |
| **S1 — undo/readback + durable uncertain** | `lib/mcp/tools/write.ts`, `lib/mcp/proposal-claims.ts`, `lib/writes/undo.ts`, `lib/campaigns/mutations.ts`; đề xuất mới `lib/mcp/action-verification.ts` để typed readback dùng chung; coordinator/reconciliation bổ sung observations nếu cần | M1: pilot-equivalent fixture undo tự verified khi đủ proof; timeout/crash vẫn uncertain qua restart, không replay. Không ghi lại pilot thật |
| **S2 — negative/race/restart + legacy boundary** | Existing tests MCP claims/coordinator/policy + tests mới action verification; update inventory runtime mapping từng surface, trace `app/api/writes/undo/route.ts`, Improvements, legacy optimizer/cron và source jobs | Sau contract S1, chạy song song S0. M2: bypass/race/caps/revoke/crash matrix đạt, IN/OUT/EXCEPTION có owner; không claim all-app governance |
| **S3 — Admin standing policy authority** | `lib/automation/policy.ts`, `execution-coordinator.ts`, `approval-store.ts`, `reconciliation.ts`; đề xuất `lib/automation/standing-authority.ts`, approve/revoke routes và schema migration có review; Admin automation page/panels/i18n sau backend contract | Thiết kế theo M1/M2; M3: human-only ingestion/version/revocation + atomic claim/caps, deny missing, kill/restart/direct-call tests đạt. Budget hard guard chỉ được thay bằng capability đã verified trong task riêng, không tháo trước |
| **S4 — scheduled shadow** | `lib/jobs/registry.ts`, `tick.ts`, `runner.ts` nối evaluator/policy read-only; đề xuất shadow occurrence/report store; reuse weekly report/observation | M0+M1+M2+M3 và target verified. M4: **đề xuất 7 ngày**, owner chốt trước chạy; zero Ads writes, lưu would-apply/deny/reason, disagreements, stale/gaps/duplicates. Không nói đã quan sát 7 ngày |
| **S5 — tiny bounded-auto canary gated** | Reuse authority/adapters đã qualified; deployment config/evidence do main sở hữu; không tạo execution service khác | M0–M4 accepted + explicit provider consent + owner điền scope/limits/action/expiry + new activation authorization. Chọn một capability/target; budget chỉ candidate nếu riêng qualification đạt, **chưa enable hiện tại**. M5: one admitted action → readback hoặc halt/reconcile; kill/rollback drill đạt, review trước mở rộng |
| **S6 — operational/business measurement** | `lib/reports/weekly.ts`, existing decision/history/outcome readers, redacted operational report; schema/version fixtures nếu bổ sung fields | Baseline instrumentation từ S1/S4; M6 sau canary có denominator/window/source rõ, owner review giá trị/rủi ro. Không mở thêm action theo chỉ số tự suy |

Dependency graph: `S1 → S2 → S3 acceptance`; `(S0 ∧ S1 ∧ S2 ∧ S3) → S4 → S5`; `S6 baseline ← S1/S4`, `S6 outcome ← S5`. S0/M0 có thể chặn activation mà không chặn viết code/test offline đã giao.

Admin UI tương lai dùng tokens/components hiện có, hiển thị scope và effective authority từng capability, không một nút “AI on” chung. Wording **đề xuất, chờ BA duyệt**: “Chỉ đề xuất”, “Chạy quan sát”, “Tự động trong giới hạn”, “Bị chặn”, “Chưa xác minh”, “Cần đối soát”, “Đã xác minh”, “Đã khôi phục”, “Chính sách đã thu hồi”. Keys i18n Việt/Anh, loading/empty/error/forbidden/stale/uncertain states đầy đủ; không hiển thị zero thay missing. Lượt này không implement UI.

## 8. Test Plan — planned, chưa chạy

### Điều kiện và cách chạy an toàn

1. Offline tests dùng fixture/mock provider, data dir tạm riêng, fake time, network denied; restore env và store isolation. Child-process/native SQLite tests phải xác minh chỉ dùng temporary fixtures, không mở actual `data/` hay credentials.
2. Trước full repo safe suite: đọc test discovery/import side effects và scripts; exclude `tests/fixtures/**`, `.claude/**`, generated hydration/browser artifacts, manual local probes và mọi live connector/test không isolated. Không exclude unit tests chỉ vì tên có “fixture”; kiểm nội dung. Current Vitest excludes chưa đủ chứng minh an toàn. Lập exact safe include/exclude manifest main review; kết quả báo rõ exclusions, không gọi là toàn bộ tests khi có live probes chưa chạy.
3. Focused candidates có thật: `tests/mcp-proposal-claims.test.ts`, `tests/execution-coordinator.test.ts`, `tests/automation-policy-store.test.ts`, `tests/automation-policy-route.test.ts`, `tests/automation-execution-guard.test.ts`, `tests/automation-reconciliation.test.ts`, `tests/meta-admin-persistence.test.ts`, `tests/meta-saved-credentials.test.ts`, `tests/jobs-source-lease-guard.test.ts`. Đọc nội dung trước khi chọn; thêm meaningful failure/race tests cho feature mới, không chỉ mirror implementation.
4. Implementation được giao mới chạy focused `npx vitest run <reviewed exact tests>`, rồi full safe suite theo manifest; `npx tsc --noEmit`, `npm run lint`, `npm run build` và browser Admin flow trên final source sau khi xác minh không live I/O. Không coi lệnh đề xuất là PASS; ghi exit/status và failures thật, không cộng suite trùng.
5. Integration/E2E staging: main xác minh actual endpoint/account/DB/volume không production/shared ngoài scope; sandbox provider cụ thể hoặc test account đã được cấp quyền. Không tạo lỗi cố ý trên campaign pilot thật; reset/seed chỉ staging riêng đã xác minh, restore fixtures sau test. Không có sandbox phù hợp thì giữ live acceptance blocked, không thay bằng mock PASS.

### Acceptance matrix tối thiểu

| TC ID | Scenario / stimulus | Observable expected result | Stage |
|---|---|---|---|
| TC-01 | Forward + undo budget, normalized status, correct resource/currency | Exact restore readback → verified; original undone và inverse link nhất quán; không tự undo-of-undo | S1 |
| TC-02 | Undo delayed read/timeout, provider accepted rồi history/settle fail | Durable uncertain qua restart; claim/quota giữ nguyên; 0 resend; observation gắn đúng original | S1 |
| TC-03 | Shared/unknown ownership, referenceCount drift, foreign account/resource/currency, external edit trước inverse | Deny trước mutation hoặc mismatch → conflict/uncertain; không overwrite bằng retry | S1/S2 |
| TC-04 | Dry-run/validation paths status/budget/negative/case/launch/legacy | Không có unintended provider writes; side-effectful validate riêng được inventory/blocked; không tiêu write như success giả | S2 |
| TC-05 | Wrong role/company/key, forged actor, stale session, revoked permission, cross-tenant parent, direct internal/route call | Server deny, no provider mutation; UI hiding không được tính security proof | S2/S3 |
| TC-06 | Expired/revised/revoked policy/proposal/source; request tự gửi approved/owner/confirm bypass | Reject stale/forged authority; draft POST không activate; MCP contract giữ explicit approval | S2/S3 |
| TC-07 | Hai process cùng proposal/occurrence, khác idempotency key cùng decision; cap boundary đồng thời | One admission; atomic consume+reservation; loser không provider call; unknown vẫn tính quota | S2/S3 |
| TC-08 | Kill/revoke trước claim, sau claim trước intent, khi provider in-flight | Chặn bước còn chặn được; in-flight readback/reconcile, không hứa cancel request đã gửi | S3 |
| TC-09 | Crash trước/sau transaction commit, intent, provider accept, readback, markUsed; restart clock skew | No automatic reclaim/replay; audit chỉ evidence thực; quota không reset; clock invalid fail closed | S1–S3 |
| TC-10 | Currency scale/overflow, missing caps, daily boundary/cooldown, aggregate up/down, old claims thiếu reservation | Deny invalid/unknown, không net offset/FX ngầm; conservative quota giữ qua migration | S3 |
| TC-11 | Cron+tick+manual overlap, stale catch-up, app down/TTL expiry | One scoped occurrence; no unauthorized mutation catch-up, heartbeat/gap rõ; không tự bật lại app | S4 |
| TC-12 | Shadow toàn window đã duyệt, partial/stale data và policy deny | Zero Ads writes; would-apply/deny + reasons và missing periods quan sát được, không gọi recommendation là execution | S4 |
| TC-13 | Runtime mount mismatch, independent replica DB, corruption/unsupported schema/lock unavailable | Startup/capability fail closed; audit/claims không xóa; main nhận blocker | S0/S3 |
| TC-14 | Exact Alpine image: live writer/SIGSTOP/descendant/launcher death vs offline recovery và competing startup | Recovery chỉ vào khi inherited lock thực sự tự do; giữ inode; backup/commit/dedupe đúng, không replay source job | S0 |
| TC-15 | Meta Admin credentials hợp lệ qua controlled restart + fallback invalid/absent + gateway mode | Precedence đúng, keys/volume retained, scoped provider read nếu authorized; no token output; other services unchanged | S0 |
| TC-16 | Legacy optimizer/Improvements/generic undo/case/launch và independent protected source jobs | IN qua sink gate; OUT blocked cho capability mới; EXCEPTION có evidence/owner; không false all-app supervised claim | S2 |
| TC-17 | Canary authorized exact scope, provider deny/partial/timeout; manual stop | Caps/allowlists enforced, one attempt budgeted, uncertain halt + human audit, rollback giữ claims | S5 |
| TC-18 | Admin UI states/i18n, direct API approval/revoke và stale editor version | Effective authority khớp server; conflict 409/forbidden đúng; wording BA-approved; thiếu không hiện zero | S3 |
| TC-19 | Additive migration/rollback ở crash boundary, legacy used/unknown/undone entries | Không mất IDs/claims/reservations/history; old binary không replay; corrupt/ambiguous record quarantined deny | S3/S5 |

## 9. Observable Success Criteria

- **M0:** main có signed/redacted runtime + secret closure register, verified canonical target/storage/replicas/scheduler và consent status; unknown không được tô accepted. Meta durability acceptance riêng, không kế thừa Google pilot.
- **M1:** supported undo trả verified chỉ khi typed readback đủ binding; unsupported/timeout honest uncertain; TC-01/02/03/09 evidence qua restart, 0 automatic replay.
- **M2:** per-sink inventory và TC-04/05/06/07/16 có kết quả; legacy exceptions hiện rõ scope/owner/expiry. Tuyên bố chỉ áp dụng surfaces đã qualified.
- **M3:** Admin draft/approve/revoke và server transaction cùng authority store đạt TC-06–10/13/18/19. Missing policy/cap/allowlist deny; existing hard guards không bị fake readiness vô hiệu hóa.
- **M4:** shadow window được owner chốt (đề xuất 7 ngày) có observed coverage/gaps/decisions/reasons, không provider mutations; policy disputes/false positives được review trước canary, không tự đặt pass threshold sau khi thấy số liệu.
- **M5:** owner explicitly activates exact canary action/target/limits/window sau M0–M4, TC-17 đạt, independent readback/history và stop/rollback evidence; không tuyên bố autonomous budget đang enabled từ kế hoạch này.
- **M6:** report có observed operation time với baseline/method, attempts/verified/uncertain counts + denominators, reconciliation latency/pending age, denied/duplicate/admission rate, quota use, stale/missed schedules, operator interventions và proposal acceptance/rejection reasons. Business CPA/ROAS/conversions phải kèm source/window/lag/coverage/confounders; causal uplift cần experiment riêng.

Safety acceptance đòi zero unauthorized/replayed writes trong test/shadow, không là lời hứa mọi lỗi runtime bằng zero. Threshold kinh doanh/latency/cadence do owner quyết định trên baseline trước activation, không tự chế % tiết kiệm hay ROI. Kết quả pilot khôi phục budget không tạo monthly savings.

## 10. Rollout / rollback / report

### Rollout ownership và điều kiện

Main là người review/integrate, chạy migration/deploy/config thật và quyết định mở capability theo quyền user; worker chuẩn bị patch/tests/runbook và trả `needs_main_action` cho production actions. Security/ops owner đóng secret/runtime evidence; business owner duyệt policy/action/limits; BA duyệt wording. Không triển khai từ lượt plan-only này.

Thứ tự: offline/fixture → canonical staging đã xác minh → shadow → owner review → tiny bounded-auto canary mới được cho phép → hold/review, không tự mở rộng. Public deployment phải qua security/Gate 2 theo lifecycle phù hợp; readiness không thay provider consent. Không sửa hay chiếm beta dùng chung cho nhánh cá nhân; phối hợp các test xung đột và giới hạn CPU/RAM/TTL. Báo beta dùng lại, preview nào bật, hạn tắt và lệnh stop/routes cleanup; không để scheduler/preview chạy nền vô hạn.

### Data migration và rollback

1. Inventory actual stores từ constructors/config đã redacted trước migration: MCP JSON proposals, `data/mcp-proposal-claims.sqlite`, automation policy/audit/approvals, `data/automation-execution.sqlite`, JSON reservations, decision-memory/write-log và job-source/delivery ledgers. Không đọc nội dung thật trong task planning; implementation phải xác minh exact names, không suy từ danh sách này.
2. Controlled quiescence mọi **participating và legacy writers**, backup SQLite-consistent và JSON atomic snapshot cùng manifest/schema/hash/ownership; verify restoration trong isolated staging. Không dump credentials vào snapshot report; bảo vệ encrypted settings và giữ encryption key theo quy trình owner.
3. Additive versioned schema migration, giữ original IDs/timestamps/hash/usedAt/undoneAt/permanent claims, unknown states, source occurrences và quota reservations. Imported legacy không đủ binding → quarantined/deny, không manufacture receipt/approved policy. Dry-run migration trên copy staging trước; abort giữ data gốc nếu validation fail.
4. Kill automatic admissions trước rollback; chặn scheduler capability, drain/observe in-flight, readback/reconcile từng uncertain. Existing supervised MCP chỉ tiếp tục khi còn tương thích và được cho phép; không coi rollback là lệnh restore provider value tự động.
5. Rollback code chỉ khi old reader/writer không bỏ qua consumed claims/current policy và schema; nếu không tương thích thì giữ safe-disabled current version, forward-fix. **Không restore DB cũ làm mất claim, không xóa/truncate ledgers/volumes, không down -v/prune**. Giữ audit/reconciliation evidence qua rollback. Provider inverse cần authority riêng + current-state check; external conflict chuyển human review.

### Báo cáo mỗi milestone

Ghi commit/source baseline, code-observed vs fixture-tested vs staging-verified vs user-reported-live, target redacted và authorization window, exact safe test commands/exit codes/exclusions, migration/backup checks, policy version/hash/owner, decisions/admissions/submissions/verified/uncertain/undone counts, unresolved items + next owner, active runtime TTL/stop và rollback readiness. Không cộng tests trùng hoặc gọi deploy readiness là business authorization. Báo rõ tool/RBAC blockers; không nói secret warning đóng khi chưa có host evidence.

## 11. Quyết định còn mở — không chặn việc hoàn thiện kế hoạch

| Cần chốt trước bước phụ thuộc | Người quyết định / gate |
|---|---|
| Chi tiết 3 host warnings, quyền rotate/closure, actual stack/image/mount/replicas/lock identity, Meta runtime mode và restart acceptance | Security/ops + main, S0 |
| Canonical staging endpoint/account/DB/volume và provider sandbox hoặc test target thật được cấp quyền | Main + ops/provider owner, trước integration/live acceptance |
| Action đầu tiên canary; company/account/entity/parent exact IDs, separate provider consent/activation window; không mặc định pilot cũ | Business/provider owner + main, trước S5 |
| Mọi cap/currency/floor/ceiling/%/absolute/count/cooldown/source thresholds, timezone/day boundaries và external-writer coordination | Business owner, S3 approval và trước activation |
| Human-only approver role, separation of duties cho money action, revoke/kill incident owner, policy expiry/renewal và audit retention | Business/security owner, S3 |
| Shadow window/coverage/disagreement acceptance (7 ngày là đề xuất), canary stop thresholds và operational monitoring ownership | Business/ops owner, trước S4/S5 |
| Legacy IN/OUT/EXCEPTION mapping và lịch migrate từng surface; multi-replica/storage hoặc R3 lock drill chưa đạt | Main/module owners, S2/S0; chưa đạt giữ capability liên quan blocked |
| Vietnamese/i18n wording, trạng thái và action-specific consent copy | BA, trước UI acceptance |
| Planner success (2 languages/17 exclusions), creative/landing backlog, attribution/experiment design | BA/business + module owners, backlog riêng, không mở rộng bounded-automation roadmap này |

**Planning result:** đề xuất staged authority mới trên nền hiện có, không recurring consent từ pilot hoặc Claude reports. Chỉ tài liệu này được tạo; không test, provider/runtime/secret access, migration/deploy, commit/push hoặc UI implementation trong lượt này.
