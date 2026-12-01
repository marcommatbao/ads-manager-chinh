# AdsCommand — Implementation log

## 2026-11-30 — Google budget pilot ownership safeguards

- Authorized pilot target supersedes earlier test campaign: MBC/customer2190685994/campaign23952748028, keep ENABLED and all other settings unchanged;300000→285000→undo300000 VND only after fresh private-budget checks. No actual provider action performed here; ADS authenticated connector unavailable in this workspace.
- Google state now exposes exact amount/currency/account/budget resource and ownership evidence. Budget writes/validation require explicitly_shared=false, reference_count=1 and bounded linked-campaign query matching exactly the target; unknown/shared/scoped mismatch fails closed. Proposal/apply/undo fingerprints bind ownership/resource/value; history carries new binding. Existing status mutation behavior retained. Legacy Google budget history without binding cannot use MCP undo; operator review required rather than guessing.
- Main independently verified **51 PASS/0 failed/0 skipped**, focused ESLint0 after fixing5 test-only explicit-any errors, TypeScript0/diff-check clean. Tests cover immediate undo despite regular24h proposal cooldown, reassignment/unknown/shared rejection, fresh readback and no status-enable calls. No production build/full regression/live GAQL acceptance. Provider-side atomic lock is not supplied; coordinate external writers. Undo response remains submitted/needs reconciliation: live pilot must independently read back300000 before completion.

## 2026-11-30 — Discovery Planner context and seed diagnostics

- User supplied successful live Claude discovery create/readback, with Planner blocked and ambiguous requested18 for2 user seeds. Added distinct targeting reasons for missing/excess included locations, missing/multiple languages, exclusions and unknown network, preserving aggregate reasons and all existing Planner guards. No language splitting, exclusion dropping or provider calls introduced.
- New snapshots distinguish deduplicated userProvided/autoAdded from legacy requested=total planned and processed=successful Planner inputs. MCP includes definitions/totalPlanned; UI labels the counts and treats legacy origins as unknown. Optional persisted fields preserve legacy reopen/export. Schema explicitly describes targetId as ad-group ID, inventory seed expansion and output-only limit.
- Main independently verified **106 PASS/0 failed/0 skipped** across focused discovery/MCP suites, including2+16=18/processed0/no Planner call for multi-language/exclusion fixture, serialized descriptions and legacy compatibility; focused lint0/diff-check clean. TypeScript verification and final recheck completed exit0. No production build, browser acceptance or live provider probe in this patch.

## 2026-11-30 — Authenticated runtime MCP registration diagnostics

- Added Super-Admin-only, password-change-gated `/api/settings/claude/diagnostics` and settings button. Uses actual `buildMcpServer` with SDK in-memory transport and `listTools`, no duplicate manifest, persisted key, provider calls or tool execution. Response is no-store and excludes identity/credentials. This measures current server registration, not external `/api/mcp` authentication/transport, Claude cache, exact deployed SHA or provider readiness.
- Worker ended `codex_turn_failed` after artifacts. Main reviewed and independently verified **29 PASS/0 failed/0 skipped** diagnostics/registration/discovery tests, TypeScript exit0, focused ESLint exit0 and diff-check clean. No production build or browser acceptance performed. Live inspection requires deploying this source and pressing diagnostics as authenticated Super Admin. No claim missing tools resolved yet.

## 2026-11-30 — Meta saved credentials take precedence after restart

- User requests persistent Admin Meta credential priority after manual redeploy. Valid decoded saved Meta fields now override matching infrastructure fields at startup; absent fields retain infrastructure fallback. Invalid/masked/non-string/decryption-failed snapshots do not partially replace the credential group. Other provider precedence, including Google, is unchanged.
- Settings metadata distinguishes current startup mismatch from restart precedence; saving still does not certify authentication. Updated VI/EN wording. Durable operation still requires the settings volume and original encryption key; no key rotation, provider mutation or runtime configuration change performed.
- Main independently ran targeted Meta/Google/MCP suites: **112 PASS / 0 failed / 0 skipped**. Includes real fresh Node child startup after repeated encrypted saves, invalid/missing/wrong-key snapshots, and full 26-tool MCP registration contract. TypeScript exit0, focused ESLint exit0, diff-check clean. No full production build or live authenticated MCP test in this verification.
- Public post-redeploy check: health200 startedAt2026-11-30T08:44:23.662Z, login200, MCP unauth401; OAuth discovery references canonical Vibe host. Host management project remains unavailable through current MCP, and ADS connector is not exposed here. Exact deployed commit, live26-tool manifest and three host secret warnings remain unverified. This source patch requires a subsequent deploy.

## 2026-11-30 — Vibe v41 Containerization timeout

- User screenshot v41 shows host build killed after12min at Containerization; not a confirmed compile/auth error. Vibe management get_build_logs exact project/version41 returns PROJECT_NOT_FOUND, so hosted detailed phase root cause unknown.
- Existing .dockerignore excludes deps/artifact/env/data/docs/tests; no blanket remove-dependency claim. Prior local logs explicitly show Google settings dynamic existsSync whole-project tracing warning. Native Sol patch marked4 runtime credential read/existence accesses turbopackIgnore; worker ended codex_turn_failed after artifacts, main reviewed/kept behavior unchanged.
- Main added container build phase runner (typegen/full tsc/Next own validation/sanitizer), safe timing/exit/memory-limit markers no env args. Docker invokes runner. Focused tracing/phase/artifact+credential suite **46 PASS/0 failed**, lint0/GAQL0. Measured real sequential build running, no speedup/hosted success claimed until evidence.
- No resources/TTL changes, no ignoreBuildErrors, no token/data/Ads mutations, no redeploy loop.


## 2026-11-30 — Meta admin replacement and trustworthy connection test

- User asks which credential to change/admin support and continue Planner/limited keyword pilot. Main confirms admin Super Admin Meta Access Token field, same adAccount4109242709312785; no need rotate AppSecret/AppID/pixel/page/encryption solely for190/460. No credential value supplied/changed here.
- Fixed root settings persistence: encrypted atomic write before env changes; failure returns error preserves previous runtime/file; masked no-op, token validation, source/restartConflict metadata without token/hash. Preserve Meta env-first startup; infrastructure token can still win after restart, conflict explicitly surfaced rather than global precedence flip.
- Fixed Meta test endpoint: GET ignores URL credentials, POST body only, header auth, 8sec bound/no retry, /me success insufficient; exact adaccount ID/status/currency required, fixed sanitized error output. UI no longer marks Facebook authenticated after save; savedUntested/conflict i18n.
- Focused combined53 PASS; full regression **1087 PASS/0 failed/71 skipped**. Route/test lint0; Settings page pre-existing OAuth effect lint error/unused warnings verified in HEAD, no suppression. Initial type test string[] defect fixed as const; final typecheck exit0/log empty. No Ads mutations/Planner live/credential changes/deploy.


## 2026-11-30 — User runtime logs identify Meta revoked session

- User supplied startup logs Ready/settings key names loaded/checks0 and NBA dry_run, not source SHA or proof whole app read-only. At04:30Z structured Meta190/subcode460 errors confirm invalidated-session category; subsequent prior pilot does not attest current token validity. No token/Google credential replacement or job stop performed.
- Added structured classifier, safe MCP reconnect_required diagnostics, Meta checker auth-header request/fixed messages/account binding. No global retry/transport rewrite; upstream plain Error may still lose code/subcode, then unknown rather than guessing from message.
- Main focused auth/MCP/registration **46 PASS/0 failed**, lint0/GAQL0; full regression **1051 PASS/0 failed/71 skipped**, TypeScript exit0. Planner live remains blocked on authenticated tools/list/deployed revision visibility; runtime log alone does not prove discovery deployed. User told secure admin Meta reconnect is required, not retry or encryption reset.


## 2026-11-30 — Successful live Google reads → keyword discovery MCP bridge

- User supplied intended Vibe ADS connector successful campaign and adgroup reads: account2190685994/campaign24313955251/adgroup199403500023, ENABLED/VND. Readiness local gates open; not provider-write proof. Earlier Coolify bootstrap invalid_client does not describe current Vibe connection. No credential replacement or further live mutation.
- Added bounded MCP discover_search_keywords and get_keyword_discovery_session using existing schema/tenant/module authorization/create/verify sessions. Analysis persists local data (annotation not readOnly); no Ads mutations, no approval/selection/write capability. Public projection excludes binding/actor/selectedIds and caps50 candidates, keeps null/source quality/truncation/archived state.
- Main focused bridge/connector/error suite **49 PASS/0 failed**, TypeScript exit0/lint0/GAQL0. Full regression **1032 PASS/0 failed/71 skipped** (1103 cases). Production build started after tests; no live Planner check claimed and patch not deployed.


## 2026-11-30 — After user manual Vibe Host redeploy

- User reported manual redeploy done. Main public host checks: health200/new startedAt; keyword-discovery GET and policy APIs401 without login; MCP401. Confirms health/auth boundaries and compatible new-route presence, not exact deployed commit or authenticated Google success.
- Vibe management MCP still lists0 projects. ADS connector not exposed as tool to this Claude Code session. No cookie/session extraction or credential overwrite; no repeated Meta pilot. Actual provider diagnosis on Vibe remains to be obtained through authorized connector/admin.
- Next narrow improvement: fixed structured provider read diagnostics for invalid_client/invalid_grant/permission_denied/unknown, no raw provider/config/request fields, preserve Meta613 timing and no retry. Native Sol ended codex_turn_failed after artifacts; main **42 tests PASS/0 failed** MCP/read/claim/error suites, lint0/GAQL0. Full regression **1015 PASS/0 failed/71 skipped** (1086 cases), TypeScript exit0. Patch source validated, not deployed; no build required to assert live auth cause and no credential values changed.


## 2026-11-28 — R0 static audit only

Authorization: user giao thực thi plan nâng cấp và cài skill/MCP nếu thực sự cần. Main giao worker nhánh này **chỉ R0 audit** trong `/home/coder/workspace/share-projects/ads-manager`, tạo inventory và log; giới hạn worker không thu hẹp ủy quyền triển khai của user cho main. Worker keyword khác sở hữu implementation. Không cài external skills/MCP vì các slice đầu chưa cần.

- Đã đọc local AGENTS.md, CLAUDE.md, plan GitHub upgrade, source register và GitHub research/license matrix; khảo sát source tracked theo route/service categories, actual startup code và dependency declarations.
- Đã tạo [WRITE-CAPABILITY-INVENTORY.md](WRITE-CAPABILITY-INVENTORY.md): bản đồ Google/Meta UI/API/internal/MCP/cron/legacy/undo/conversion, evidence file:line, binding/approval/preflight/reliability gaps, schedule source vs runtime, license/install decision, rollout gates và remediation backlog.
- Chỉ chạy lệnh static local: `rg`, `git ls-files`, `git rev-parse HEAD`, đọc source chọn lọc và Python tạo docs. Một số `rg` dùng đường dẫn giả định không tồn tại trả exit 2; đã chuyển sang tracked-file enumeration. Không dùng lỗi đó làm evidence capability vắng mặt. Output dài từng bị tool truncate; register được dựng trực tiếp từ file tracked bằng bộ lọc giới hạn và có giới hạn phương pháp công khai.
- Không chạy tests/lint/build/provider probes/browser/runtime verification. Không báo PASS hay runtime coverage. Không sửa application source, plan cũ, credentials/settings, git index; không commit/branch/deploy hoặc ghi prod/business data. Không install dependency.

## Kết luận và quyết định R0

**CODE_OBSERVED:** đường ghi không chỉ approval store mới: direct campaign/keyword/launch/Improvements, controls, MCP, NBA/cron và measurement delivery vẫn là surface cần migration/explicit exception. Guard `EXECUTION_COORDINATION_UNVERIFIED` giữ nguyên và không chứng minh mọi ghi của app bị khóa. Startup source nối crond + tick; registry manual/retired không là proof runtime.

**Bổ sung measurement:** GTM validate có side effect tạo/xóa workspace; wrapper retry POST/PUT sau network/429/5xx cần unknown-outcome review (`lib/measure/gtm-api.ts:83`, `:87`). Không gọi luồng này.

**Dependency:** không cần cài bên thứ ba cho R0 hoặc initial read-only slices theo code dependencies hiện có; không đổi SDK/version. Upstream copy có license blockers (Noti/marketing-skills thiếu license artifact rõ, Meta custom license, FLOW attribution và exact path/transitive/NOTICE review). Không copy upstream, không blocker license để hoàn thành hai docs.

**UNKNOWN / actual blockers cho enable mới:** canonical image/commit/schedule/flags/replicas/account scopes chưa xác minh; trusted human approval ingestion và action-specific durable claim chưa được chứng minh end-to-end; internal/direct legacy coverage và unknown-outcome handling cần tests main; pilot owner/company/account/action/caps chưa chốt; upstream reuse exact paths chưa qua license gate. Đây là blockers của rollout, không phải lý do dừng tạo docs. Không cần token/secret hoặc dữ liệu thật để hoàn thiện audit tĩnh.

## Main cần verify trước nhận và rollout

1. Đối chiếu lại các dòng trọng yếu: budget optimizer GET/auth/mutate; applyOne exported/callers; Search controls rebuilt proposal + status readback; Meta pause validation/log/readback; MCP apply-before-markUsed; approval hard guard vs standalone adapter; startup tick dispatch/manual optimizer.
2. Rà appendix candidate để trace delegate đầy đủ: GET có side effect, Meta POST batch đọc, measurement/GTM/conversion, local workflow stores và internal calls; không gán mọi POST thành provider write. Kiểm các alias/dynamic dispatch/file chưa tracked ngoài bộ lọc nếu scope main cần exhaustive source coverage.
3. Tự chạy focused tests và canonical staging/runtime checks theo gate matrix; không kế thừa PASS lịch sử. Ghi runtime redacted evidence mà không in crontab token hoặc settings secrets.
4. Tích hợp với worker keyword sau khi worker đó ổn định; R0 không chứng nhận implementation keyword hoặc credential hotfix của người khác.

Không có `needs_main_action` để tạo docs; **needs_main_action** cho verification/tests, quyết định pilot và mọi enable/deploy/production action. Không thực hiện các hành động đó trong R0.

## 2026-11-28 — R1 incremental source disclosure (main)

- Đã thêm `lib/inbox/source-observation.ts` và panel `components/inbox/RecommendationSource.tsx`; `buildInbox` gắn provenance cho đề xuất Search/Meta từ chính `collectedAt`, `range`, lỗi nguồn đã normalize.
- Không dùng thời điểm build làm thời điểm thu thập, không khẳng định nguồn đầy đủ; partial/unknown giữ rõ, không persist raw errors. Conversions được ghi là nền tảng báo, chưa đối soát doanh thu/đơn thực.
- UI Việc hôm nay dùng panel chỉ đọc, token hiện hữu và i18n vi/en; wording đề xuất chờ BA review. Snapshot cũ không có metadata vẫn đọc tương thích; cần lần build hợp lệ sau rollout để có provenance mới.
- Tests: main chạy 6 file Inbox bằng Vitest JSON reporter, **66 tests PASS / 0 failed / 0 skipped**; artifact `/tmp/ads-implementation-20261128/inbox-results.json`. ESLint các tệp R1 exit 0. Đây là local/unit-route/static-render evidence, chưa browser/runtime/provider verification.
- Chưa hoàn tất toàn R1: chưa mở rộng mọi domain, objective/lag policy hoặc toàn bộ account-level binding. Không gọi buildInbox thật, API provider hoặc gửi notification; tests dùng mocks/temp storage. Không mở quyền ghi hoặc sửa đường legacy.
- R2 đang do native Sol triển khai riêng; lần gọi đầu bị wrapper từ chối `invalid_timeout`, usage rỗng, chưa chạy worker; main đã retry với timeout hợp lệ 1200 giây.
- Main đối chứng source audit ở MCP apply-before-markUsed, GTM retry và validate-workspace side effects, startup cron và tick fallback. Chưa gọi các đường này.
- Đích beta hiện phải ưu tiên `docs/DEPLOY.md` cập nhật 27/11: Coolify app `s4ys4p3oy0byc8x99k68hsgk`, URL `https://ads-manager.mk.dev.matbao.ai`. `docs/BETA-RUNTIME-VERIFICATION.md` còn ghi URL Vibe Host cũ; không dùng nó để chọn đích. Chưa deploy/khởi động dịch vụ hoặc probe runtime; metadata trong docs không tự chứng minh staging isolation hiện tại.
- Verification bổ sung: TypeScript `--noEmit --incremental false` exit 0, log rỗng. Full regression snapshot **685 PASS / 0 failed / 71 skipped** (756 cases; JSON reporter); sau snapshot này thêm 2 ca nguồn metadata, focused source suite **10/10 PASS**. Không cộng các lần chạy thành một tổng suite giả. GAQL date-convention check PASS. Chưa bao gồm keyword worker hoàn tất; cần rerun integration sau khi nhận mã.

## 2026-11-28 — R2 first vertical slice and integration

- Native Sol đã triển khai panel Search terms → read-only discovery API → context/inventory/observed/campaign negatives/Planner → candidate engine → selected-only CSV. Chi tiết và phần deferred ở `KEYWORD-DISCOVERY-IMPLEMENTATION.md`.
- Không có apply controls, durable session/cache/checkpoint, ad-group picker, service-profile fit scoring, PMax discovery hoặc shared/account negatives đầy đủ; không báo toàn bộ R2 đã hoàn tất. API xác minh target parent/account/channel và dữ liệu thiếu/partial rõ ràng.
- Main đối chứng provider bridge với installed SDK `service.js` (`loadService`, `callHeaders`), access/context/collect/planner/candidate/export/UI. Chưa có live Google RPC proof; cần smoke read sau xác minh target trước release.
- Keyword focused tests **17 PASS / 0 failed / 0 skipped** trên 9 file. Integrated TypeScript exit 0. Lint ban đầu phát hiện `Date.now()` render impurity đã có trong HEAD SearchTermsTab; main thay bằng thời điểm state khởi tạo ổn định, lint keyword sau đó exit 0; không tắt rule.
- Inbox persisted-source API integration + source tests **16 PASS / 0 failed** (bao gồm scoped GET không provider IO), không cộng vào số test full snapshot cũ.
- Chromium trước đó thiếu shared libraries. Main cài `playwright install-deps chromium` thành công; browser launch và Vietnamese render smoke đạt. Đây chỉ là toolchain readiness, chưa là app UI acceptance.
- Full integrated regression và production build được main khởi chạy; không deploy hoặc mở writes. Không thêm external skill/MCP, không thay connectors/settings credentials của task khác, không commit/push.
- Lượt integrated regression: **704 PASS / 1 timeout / 71 skipped**. Timeout là ca `actual competing OS processes serialize revoke versus claim with exactly one winner` ở ngưỡng mặc định 5 giây khi build chạy đồng thời; chưa suy là lỗi logic hay đã đạt. Main chạy lại coordinator với deadline process-test 30 giây để kiểm assertion, giữ nguyên test source và ghi kết quả riêng khi hoàn tất.
- Actual-component VI/EN render + Inbox scoped API/source suite **18 PASS / 0 failed**; chưa phải browser acceptance. Đã thêm `tests/keyword-discovery-ui.test.tsx`.
- Coordinator chạy lại riêng với process-test deadline 30 giây: **27 PASS / 0 failed**; ca race 8 vòng hoàn tất ~2478 ms. Đây là recheck riêng, không thay kết quả failed full snapshot trước đó thành xanh. Không sửa/tắt assertions coordinator.
- Production build exit 0. Browser kiểm chính standalone artifact, runtime tạm riêng không `.env`/data thật, env sanitize và TEST-only random keys; watchdog 600 giây. Form/permission-error/no-apply/no-page-overflow đạt tại 375/768/1280px. Screenshot và JSON nằm trong `/tmp/ads-implementation-20261128/`; helper đã dừng server, main kiểm không còn tiến trình runtime tương ứng. Không tạo route preview hoặc beta mới. Đây là fixture UI proof, không Google connectivity/keyword quality proof; chưa kiểm result-table/download tương tác hoặc live provider.
- Final focused feature suite **36 PASS / 0 failed / 0 skipped**, gồm keyword/SDK-mock/route/export, actual-component VI/EN render và persisted Inbox API/source. Thêm deny password-change-required và payload cố nhét apply/actor; không provider access.
- Full regression chạy lại riêng sau build/browser với timeout mặc định: **708 PASS / 0 failed / 71 skipped** (779 cases, 157 files), exit 0; artifact `/tmp/ads-implementation-20261128/final-idle-regression.json`. Không sửa timeout global hoặc skip test để pass. Giữ lại failed snapshot trước đó cho truy vết.
- Kết quả hiện tại là hoàn thành **R0 static audit + R1 source disclosure incremental + R2 first read-only vertical slice**, không phải toàn bộ roadmap. Chưa deploy/live provider read smoke; R3 durable monitoring, các deferred R2 và R4 supervised execution tiếp tục theo gate. Không skill/MCP external mới cần cài; installed Chromium libs chỉ phục vụ test.

## 2026-11-28 — R2 next slice: scoped ad-group picker (local verification complete)

- User giao tiếp tục bước tiếp theo. Main giao native Sol thay manual ad-group ID bằng selector từ endpoint đọc có company/module/account/campaign/Search checks; giữ POST membership verification và shared read admission. Không mở write/deploy/MCP mới hoặc đụng phần credential task khác.
- Baseline trước patch: **20 PASS / 0 failed / 0 skipped** cho discovery test files + actual-component UI; artifact `/tmp/ads-r2-selector/baseline.json`. Browser Chromium sẵn sàng, không cần cài thêm thư viện.
- Main review: endpoint target kiểm role/company/module trước provider, xác minh parent/customer/Search, IDs dạng chuỗi, enabled/paused và cap 500; POST vẫn kiểm lại membership. UI explicit selection, abort/ignore stale target response, reset target/results/selections. Target GET và discovery POST dùng chung 3 starts/min/account/process; normal flow dùng 2, không có distributed guarantee.
- Main focused suite **34 PASS / 0 failed / 0 skipped**, TypeScript exit 0/log rỗng, focused ESLint và GAQL convention check đạt. Chưa có live provider proof.
- Main full regression chạy riêng trước build: **722 PASS / 0 failed / 71 skipped** (793 cases), artifact `/tmp/ads-r2-selector/full-tests.json`; giữ ngưỡng timeout mặc định. Production build sau test **exit 0**.
- Browser standalone artifact **PASS tại 375/768/1280px**: chọn campaign → danh sách group đúng fixture → không tự chọn đầu tiên → chọn group → khám phá → bảng kết quả → CSV chỉ dòng đã chọn, không chứa dòng chưa chọn → đổi campaign xóa result/selection và group rỗng bị disable; không page horizontal overflow. Thiếu quyền target GET → alert và disable discovery. Artifact `/tmp/ads-r2-selector/browser-results.json`, screenshots cùng thư mục. Dữ liệu TEST ONLY, outbound browser requests bị chặn, không provider credentials. Runtime watchdog 600 giây, helper đã dừng và main xác nhận không còn tiến trình server tương ứng. Không route preview/beta mới.
- Chưa browser-test có kiểm soát race phản hồi chậm, full keyboard/screen-reader hoặc mọi partial/quota case; abort/active guard được source review và endpoint behavior có unit tests. Chưa live provider smoke/deploy; không mở writes/commit/push. Deferred session/history/cache/full negatives/PMax/supervised execution giữ nguyên.

## 2026-11-28 — User yêu cầu hoàn thiện toàn bộ R trước deploy (đang thực hiện)

- User giao làm các R còn lại rồi mới deploy; chọn staging dự án cho pilot. Không deploy từng phần trái điều kiện này, không suy app staging đồng nghĩa Ads sandbox. Source/metadata xác nhận canonical Coolify healthy, repository/domain đúng, labels staging/autostop12h; storage mapping/account test chưa được xác minh runtime. Không gửi lệnh deploy/restart/provider writes.
- R2: durable sessions/revisions/history/current-binding cache/server export đã có code; main **49 tests PASS**, sau shared/account negatives collector **55 PASS**. Current binding chưa có monotonic revocation epoch, mkdir lock recovery cần quiescent operator; không gọi hoàn tất whole R2.
- Main thêm shared negative collector theo SDK v23 `customer_negative_criterion.negative_keyword_list.shared_set`, resource scope validation/cap/explicit partial; chỉ contract/fixture tests, chưa live GAQL proof. Planner cache giữ current context verification và export đọc snapshot server.
- R3 workers hai lượt kết thúc `codex_turn_failed` sau khi ghi artifact. Main giữ artifact, không báo worker success; initial tests **13 PASS**, admin-mode **17 PASS**, quality follow-up native Sol hoàn thành và main tests **24 PASS**. Strict config fail-closed/version/drift/server audit, i18n, migration mode và duplicate guards được bổ sung. Main sửa lint effect-load và public-view projection, focused lint exit0; runtime/source-run lease và operator reconciliation vẫn còn.
- R4 native Sol đang xây action-specific Google exact-keyword approval/execution/undo authority. Runtime gate fail closed vì chưa có attestation; budget hard guard nguyên. Chưa Meta pilot/UI integration/runtime proof.
- R5: main thay domain/URL heuristic bằng company-scoped HTTPS evidence unknown-content, thêm not_checked UI; PMax review CSV tách themes/keyword và không xuất offTopic/per-theme performance như sự thật. Focused creative/PMax tests **28 PASS**. Full experiment registry chưa hoàn thiện.
- Dependency production audit: 0 HIGH/CRITICAL, 14 MODERATE. Checkpoint TypeScript khi R4 còn viết có implicit-any test errors; chưa coi mã cuối typecheck đạt. Tiếp tục verify sau worker hoàn tất.
- Xem `COMPLETION-GATES.md` để theo dõi đúng phần còn lại. Chưa commit/push/đổi cấu hình production hoặc deploy.

### R4/R5 worker handoff và main verification tiếp nối

- R4 native Sol hoàn tất code và báo tự chạy checks dù main assignment dành verification cho main; main không dùng report làm acceptance, đã chạy độc lập **93 tests PASS/0 failed** (`r4-main-tests.json`). Runtime gate còn null, budget guard giữ, không live RPC/deploy. Đang tích hợp UI/policy riêng; Meta pilot chưa có.
- R5 experiments worker kết thúc `codex_turn_failed`, artifact code/UI/tests/docs còn nguyên. Main test **12 PASS**, sau registered-company guard thêm test → **13 PASS/0 failed**. Main sửa effect reset bằng keyed remount, lint đạt. Dữ liệu manual user_reported, assignment unverified, causalClaim false; chưa browser/runtime evidence.
- Full regression checkpoint giữa đợt **869 PASS/0 failed/71 skipped**, 940 cases/174 files; chưa gồm mã cuối UI/source-lease/experiments. Không gọi snapshot này là release-final.
- R3 source-run lease worker và R4 UI worker đã trả mã. Main tích hợp/review: ba job read-only allowlist có durable claim/token-fenced finish/expiry uncertain, protected catchup bị chặn thay receipt trước dispatch; còn recovery/protected catchup thật chưa hoàn tất.
- R4 UI/policy integration ban đầu **98 PASS/4 failed**: 3 policy test lỗi ESM alias require fallback trong RBAC; main chuyển permissions/registry imports tĩnh, giữ semantics; 1 Button markup test đổi regex vẫn bắt disabled. Chạy lại R4+lease+access **116 PASS/0 failed**. Focused lint đạt, integrated TypeScript checkpoint exit0 (trước final import cleanup); full regression mới đang chạy.
- Experiments actual-component vi/en/unreviewed checks: tổng **16 PASS/0 failed**. Không có browser/live source proof, không coi descriptive-only là causal uplift.
- Chưa deploy theo điều kiện user hoàn thiện hết trước. Remaining Meta action/pilot/storage attestation/operator recovery/browser sessions phải xử lý, không tự mở gate.

### User giao tiếp tục khắc phục toàn bộ phần thiếu

- Build integrated trước Meta final exit0. Browser standalone fixture **375/768/1280 PASS** cho save revision/server export/dirty disabled/runtime blocked; extended recheck history reopen và conflict recovery cũng PASS. Lượt extended đầu fail selector nhãn rút gọn, sửa test thành nhãn thật rồi chạy lại; không sửa app vì selector. Mọi runtime tạm dừng sau test, không beta/route mới.
- Meta worker completion 14 files có 23 assertions PASS nhưng HTTP suite setup failed thiếu companyIds mock, lint refs/Date.now render. Recovery worker `codex_turn_failed` sau artifact; main recheck **38 PASS/0 failed**, lint đạt; current reader xác minh scope nhưng complete=false và runtime mapping null, conditional write adapter chưa operational. Không nói R4 Meta hoàn tất.
- R3 protected catchup/reconciliation worker và R2 admin TTL/archive worker đang làm độc lập. TTL không được revive expired approval, archive không xóa evidence/claims; recovery không unlock bằng client boolean.
- Main focused stable-modules lint exit0. Chưa release-final tests/build/browser/security/runtime mount/test-account verification; chưa commit/push/deploy.
- Extended built-browser history/reopen/conflict recheck PASS tại 375/768/1280; initial run failed shortened button selector, recheck exact current label passed. Fixture servers stopped. Meta recovered tests **38 PASS**, lint0; artifact sanitizer+Meta focused **40 PASS** after tuple type fixes.
- R3 final catchup/reconciliation worker `codex_turn_failed` after artifacts; main **52 PASS**, lint0. Scheduled occurrence claim/outcome and immutable human reconciliation audit present; no client-boolean lease release or auto resend. Safe source recovery still outstanding.
- Main found generated standalone-root `.env` and data present (names only inspected); added `scripts/sanitize-standalone.mjs` + build finalizer + tests ensuring source preserved/symlink refuse. Ran generated artifact cleanup removed2, runtime-only roots absent afterward; original source data/env untouched. Direct next build bypass documented. Not full recursive secret scan.
- R2 admin TTL/archive worker hoàn thành; main R2+R4 tests **165 PASS/0 failed**, TTL expiry pinned/archive evidence retained/cache excluded/selection denied. Main fixed initial policy-load lint without suppression. Full recovery regression **972 PASS/0 failed/71 skipped** (1043 cases), TypeScript exit0 và focused lint0.
- Final `npm run build` **exit0**, artifact sanitizer kiểm root env/data/.claude absent. Admin monitoring save + human reconciliation browser **375/768/1280 PASS**, no overflow, fixture server stopped. Archive final-browser **375/768/1280 PASS**: confirmation locks row/save and hides approval; preserves evidence, reopen/conflict/export behavior. Server stopped. Không provider/notification thật. Chưa release readiness vì runtime/pilot/recovery còn gate.

## 2026-11-30 — Resume and release dependency closure

- User asks continue unfinished journey; prior finish/commit/push/deploy authorization remains. Canonical Coolify healthy, one replica, source GitHub main. Vibe Host account project listing q=ads empty; not used as evidence same app deployed there.
- Corrected storage API envelope: `persistent_storages` contains existing volume mounted `/app/data`; earlier reading data=[] was wrong. Configured mount verified; actual lock/filesystem/restart drill not performed.
- Focused current MCP/source-run suite **44 PASS/0 failed**. Credential dependency review identified legacy GET `connected` alias removed; main restored alias alongside `configured`, explicit presence-only semantics, regression **40 PASS/0 failed**. New sessions require `effectiveGoogleEnv`, so release must include reviewed credential dependency rather than commit a missing export.
- Narrow native Sol recovery assessment delivered `R3-RECOVERY-DESIGN.md`: Node core/current short SQLite leases do not prove handler lifetime exclusion. No unsafe unlock added. Exact-image inherited flock/lifecycle rollout remains required, not solved by PID/deadline/client flags.
- Main builds explicit source/docs/test path allowlist, excludes `.claude/worktrees`, data/env/keys; high-specificity credential pattern scan of candidates finds no matching signatures (not full secret/security clearance). Full tests **997 PASS/0 failed/71 skipped** (1068 cases), TypeScript exit0/log empty, credential alias focused tests40 PASS. Source-only progress commit may be saved without claiming full-R runtime completion; no deploy while whole-R gates remain.

## Pilot Meta deployed connector → follow-up upgrade

- User reported deployed connector pause/undo completed; main independent GET verifies exact account `4109242709312785`, campaign `120252872171050736`, adset `120252872171060736`, status/effective ACTIVE. Intermediate mutations/change IDs are user-reported, not fetched by main. Scope and evidence in `PILOT-AUTHORIZATION.md`; no repeat live pause.
- User requests continue check/upgrade according plan. Main delegates native Sol (1) read-only write readiness/current entity-state/account/parent metadata + structured rate-limit semantics; (2) one-time durable proposal claim to close apply-before-markUsed gap, no network transaction/no retry uncertain. Two file scopes isolated; main owns apply-handler integration after results.
- No connector tool ADS exposed to this Claude Code session; screenshot connection belongs to different Claude surface. Connector host health200/MCP unauth401 previously verified. Do not claim this session performed deployed connector writes or that legacy pilot attests new R4.
- Full baseline regression **972 PASS/0 failed/71 skipped** before follow-up integration. Readiness worker ended `codex_turn_failed` after artifacts; main focused read/status/summary suite13 PASS, then claim + actual apply callback integration **24 PASS/0 failed**. Main integrated durable claim before provider, status/budget readback only verified on match, other kinds submitted/applied=null/needs_reconciliation, timeout retains claim/no replay. Final full regression **996 PASS/0 failed/71 skipped** (1067 cases), TypeScript exit0/log empty, focused lint0 after unused-variable cleanup. MCP instructions updated to read-only state tools and forbid uncertain replay/guessed retry delay. Build sau tests **exit0**; sanitizer completed, root `.env/.env.local/data/.claude` absent in standalone, diff-check0. No runtime/env/access change, install, commit/push/deploy yet; existing user authorization remains for finish then release after gates.
