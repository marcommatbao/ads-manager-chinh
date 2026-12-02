# S2 — MCP Google budget/undo: offline write boundary

Baseline: `249743b`; audit ngày 02/12/2026. Phạm vi chỉ supervised MCP Google daily budget và `dm:` budget undo. Đây là bằng chứng offline, **không phải all-app governance hoặc M2 hoàn tất**. Không kích hoạt S3/policy/automation. Không provider call, runtime/secret/data read, services/build/deploy/commit/push; mọi dữ liệu test là synthetic/temp. Không chạy `tests/fixtures` hoặc live probes. `.claude/` giữ nguyên.

## Qualified boundary và legacy trace

IN = đủ bằng chứng offline cho hành vi ghi cụ thể nêu ở dòng đó, không phải live qualification. OUT = capability mới bị chặn bởi source gate cụ thể. EXCEPTION = đường legacy nằm ngoài qualification; **unqualified**, không có owner/expiry/risk acceptance đã xác minh. EXCEPTION không có nghĩa đã được cấp ngoại lệ vận hành. Owner bên dưới là module chịu trách nhiệm đề xuất, cần main xác nhận trước milestone triển khai.

| Nhãn | Đường và exact source anchors tại baseline | Kết luận / owner cần xác nhận |
|---|---|---|
| IN (offline) | `app/api/mcp/route.ts:18` → `lib/mcp/auth.ts:12` → `lib/mcp/store.ts:73`; callback `lib/mcp/tools/write.ts:117`, `:199`, `:210`, `:264`, `:268` → `lib/campaigns/mutations.ts:124`, `:144` | Fresh request resolve key/member; propose/confirm/TTL/key/user/company, fingerprint, transactional daily reservation và setter RBAC/binding; ±30%/24h được kiểm lại khi apply. Owner: MCP/campaigns. Approval vẫn explicit conversation + exact confirm; string không chứng minh trusted human event. |
| IN (offline) | `lib/mcp/tools/write.ts:188`, `:300`, `:314`, `:357`, `:384`, `:388`, `:390` → cùng setter | Chỉ Google `dm:` daily-budget inverse có expected binding/readback deadline/linkage này. Immediate inverse không dùng forward cooldown, vẫn chịu quyền/company/key/cap và claim. History chỉ đánh undone sau readback; unknown không replay. Owner: MCP/decision memory. |
| IN (local claim only) | `lib/mcp/proposal-claims.ts:107`, `:118`, `:123`, `:127`, `:130`; `tests/mcp-proposal-claims.test.ts` | Hai OS process dùng cùng SQLite chỉ một claimant; submitted/unknown tồn tại qua reopen/process exit. Không chứng minh mọi replica runtime dùng cùng inode/mount; không chứng minh toàn callback/provider execution giữa hai process. |
| OUT (source blocked) | `lib/automation/approval-store.ts:65` → `EXECUTION_COORDINATION_UNVERIFIED`; `lib/supervised-keywords/runtime.ts:23`, `lib/supervised-meta/runtime.ts:29` → null gate | Không mở stored approval / supervised runtime capability. Không sửa hard guard/token semantics. Owner: automation/runtime. |
| EXCEPTION (unqualified) | `app/api/google/campaigns/[id]/budget/route.ts:18` → `lib/campaigns/mutations.ts:124`, `:144` | UI direct budget dùng setter ownership/RBAC nhưng không đi MCP proposal/claim/cap/cooldown. Owner: campaigns. |
| EXCEPTION (unqualified) | `app/api/writes/undo/route.ts:32`, `:38`, `:58`, `:73`, `:78` → budget PATCH trên | Generic UI undo kiểm current amount + process-local inFlight, gọi route và mark history; không có durable MCP claim, approved resource binding/readback S1. Owner: writes/campaigns. |
| EXCEPTION (unqualified) | `app/api/google/pmax/apply-budget/route.ts:32`, `:120` | Recommendation POST có session/budget RBAC, direct `campaignBudgets.update`; ngoài MCP claim. Owner: Google PMax. |
| EXCEPTION (unqualified) | `app/api/improvements/apply/route.ts:62`, `:136`, `:313`, `:387`, `:469`, `:504`; `app/api/cron/improvements-auto-apply/route.ts:117`; `lib/auto-apply-runner.ts:135` | UI single/bulk, undo và cron/internal cùng `applyOne`; budget update/inverse trực tiếp, không được coordinator MCP bao phủ. Route RBAC không tự bảo vệ exported internal sink. Owner: Improvements. |
| EXCEPTION (unqualified) | `app/api/automation/google/budget-optimizer/route.ts:87`, `:235`; `lib/jobs/registry.ts:375`, `:388` | Cron-auth/job guard → direct mutate campaign budget. `manual_only` là scheduling metadata, không phải sink deny. Owner: automation/Google. |
| EXCEPTION (unqualified) | `lib/mcp/tools/write.ts:403` → `lib/write-guard.ts:67`; `app/api/write-log/route.ts:27`; `lib/mcp/tools/write.ts:405` → `lib/case/service.ts:316`, `:323` → `lib/case/execute-google.ts:354` | Generic stored inverse/case undo khác typed `dm:` budget undo. MCP wrapper claim không cấp typed resource/readback qualification cho inverse bất kỳ; UI callers ngoài claim. Owner: write-guard/cases. |
| EXCEPTION (unqualified scheduling) | `docker-entrypoint.sh:95`, `:103`, `:136`; `lib/jobs/source-lease.ts:7` | Improvements cron và tick không tự vào cùng execution authority. Source lease allowlist chỉ measure_monitor/write_outcomes/weekly_report, không phải global mutation exclusion. Owner: jobs/ops. |

Không mở rộng audit sang mọi launch/status/Meta/GTM sink. Chưa có owner sign-off/expiry cho EXCEPTION nên không thể đóng full M2.

## Existing vs added coverage

Tái sử dụng năm suite hiện có; baseline của đúng selection này là **66 ca** (không cộng/chuyển thành claim về “69 S1” trước đây).

- Existing: resource/account reassignment, ownership/reference/link drift, original missing binding, changed current budget, expected fingerprint kiểm lại ở setter; stale readback/history/network/deadline và late response; used proposal/no replay; undo verified/uncertain linkage.
- Existing claims: malformed/expired/used/changed owner/revision/payload; transactional cap + legacy audit count; crash submitted, unknown restart/migration giữ quota; hai native OS process cùng claim và process thứ ba vẫn blocked. Không sao chép những tests này.
- Added `tests/google-budget-pilot.test.ts`: **15 ca** ở callback thật — 9 budget admission negatives (role/company/read-key/switch/cap/expired/used/amount/confirm), 4 undo negatives (role/company/read-key/atomic reservation cap), 1 cap siết trong fingerprint read trước transactional admission, 1 stale forward proposal sau inverse khớp lại fingerprint vẫn bị cooldown chặn. Dùng permissions thật thay mock luôn-true; Google customer và history mocked, fetch fail-closed.
- Added `tests/mcp-proposal-claims.test.ts`: **1 ca** real create/revoke/find/auth key bằng synthetic temp store, member/login domain mocked; revoked key bị 401 trước member lookup/claim. Đây là fresh authentication coverage, không phải in-flight revocation proof.

Không phát hiện defect cần đổi production code trong các kịch bản đã kiểm. Giả thuyết cooldown bypass bị bác bỏ bởi `applyProposal` tại `lib/mcp/tools/write.ts:264`; rejection xảy ra sau claim nên claim unknown/quota vẫn được giữ, response yêu cầu reconciliation dù test chứng minh chưa gọi provider.

## Verification

Lệnh offline, không dùng npm build hay full-suite discovery:

```sh
./node_modules/.bin/vitest run tests/google-budget-pilot.test.ts tests/mcp-proposal-claims.test.ts
# Pass 62 (lượt trước khi thêm ca auth cuối; không cộng vào lượt dưới).
./node_modules/.bin/vitest run tests/google-budget-pilot.test.ts tests/mcp-proposal-claims.test.ts tests/mcp-undo-reconciliation.test.ts tests/mcp-undo-migration.test.ts tests/mcp-undo-observation-route.test.ts
# Pass 82 / 5 files = 66 existing + 16 added.
./node_modules/.bin/tsc --noEmit --incremental false
./node_modules/.bin/eslint tests/google-budget-pilot.test.ts tests/mcp-proposal-claims.test.ts
```

Vitest có warning Vite config native/CJS và Node experimental SQLite; không có test failure. Typecheck và lint đều exit 0, không diagnostic. `git diff --check` cũng pass. Trong lúc audit xuất hiện untracked `lib/automation/bounded-policy.ts` từ công việc khác; không sửa, không đưa vào scope S2 hoặc coi là S3 được audit.

## Top 3 gaps trước milestone kế tiếp

1. **Legacy authority chưa thống nhất.** Những EXCEPTION trên có thể ghi riêng; owner/main phải chốt từng IN/OUT/accepted exception có giới hạn/thời hạn và qualification, không blanket migrate hay tuyên bố global safety từ suite này.
2. **Coordination và revoke còn giới hạn.** Same-proposal SQLite dedupe không là per-resource exclusion giữa các proposal/key/legacy writer; read/check/write không có provider CAS (`lib/campaigns/mutations.ts:132`). Auth resolve mỗi request, không re-resolve revoked key/member trong claim callback (`lib/mcp/tools/write.ts:213` chỉ dùng ctx). Revocation in-flight/kill/aggregate budget authority phải thiết kế và test ở S3 trước automatic activation; không hứa cancel request đang gửi.
3. **Runtime/S1 acceptance còn gate.** Migration observation thật chưa chạy; cần operator xác minh canonical runtime/mount/shared SQLite/replica/lock/backup và migration bảo toàn claim/quota trước full S1 closure. Offline restart test không thay runtime attestation hoặc provider consent. Canonical user-supplied: `adscommand-chinh.vibe.tinhgon.xyz`; Coolify `ads-manager.mk.dev.matbao.ai` cố ý stopped, không restart. Redeploy chỉ milestone gộp sau này; pilot đã dùng hết không cấp quyền mới.
