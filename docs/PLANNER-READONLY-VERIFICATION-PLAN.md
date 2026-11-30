# Kế hoạch xác minh Keyword Planner chỉ đọc Google Ads

## Context

- Đích duy nhất: `https://adscommand-chinh.vibe.tinhgon.xyz/api/mcp`; không dùng Coolify hay endpoint thay thế.
- Phạm vi nghiệp vụ: Google Ads, company `MBC`, customer `2190685994`, campaign `24313955251`, ad group `199403500023`.
- Người dùng báo connector ADS đã refresh nhưng vẫn 24 tools, thiếu `discover_search_keywords`; chưa có lần gọi discovery/session.
- Theo thông tin bàn giao, commit `e1445e4` đã push main và build được báo tốt. Chưa kiểm chứng commit/artifact đang phục vụ URL trên.
- Bằng chứng người dùng trước đó cho thấy đọc entity và readiness thành công; không chứng minh quyền Planner, discovery, lưu session hoặc ghi Ads.
- Kế hoạch dựa trên đúng 10 file được chỉ định: `CLAUDE.md`, `AGENTS.md`, `lib/mcp/server.ts`, `app/api/mcp/route.ts`, `lib/mcp/tools/discovery.ts`, `lib/keyword-discovery/planner.ts`, `lib/keyword-discovery/provider.ts`, `lib/keyword-discovery/context.ts`, `tests/mcp-discovery.test.ts`, `docs/MCP-KEYWORD-DISCOVERY.md`.
- Native Sol đọc 10 file được giao; main đối chứng thêm ba module read/write/launch, schema/access/session/service và Planner tests. Main đã chạy `tests/mcp-discovery.test.ts`: **17 PASS/0 failed**; GitHub main được đối chiếu là `e1445e4b16a064fe7bf870bd57c8e684ab0846dd`. Đây là bằng chứng local/remote source, không phải deployed-ref hoặc live tools/list.

> **Block hiện tại — main đã quan sát:** Vibe MCP hiện không có visibility vào project. Chưa thể tự đối chiếu repo/branch/commit/build của deployment. Cần owner/operator có quyền cung cấp metadata đã che thông tin nhạy cảm hoặc quyền đọc project phù hợp; không yêu cầu secret trong chat, không reset tài khoản.

## Goal

Xác định nguyên nhân thiếu tool theo bằng chứng và xác minh một lượt Planner có giới hạn trên đúng target hiện hữu. Bàn giao báo cáo đủ để trưởng marketing phân biệt: dữ liệu quan sát Ads, ước lượng lịch sử Planner, dữ liệu thiếu và giới hạn sử dụng. Chưa gọi là accepted trước khi có bằng chứng live đã xác thực.

## Constraints

- Lượt hiện tại chỉ viết tài liệu này: không network, test/build, sửa implementation, deploy, commit, đọc `.env`, secret hay dữ liệu nghiệp vụ.
- Các thao tác bên dưới là kế hoạch cho lượt thực thi được giao sau; không phải báo cáo đã thực hiện.
- Không mutation Google Ads, propose/apply, thay ngân sách, keyword, targeting, campaign hoặc ad group; không tạo target mới.
- Giữ nguyên account, key, OAuth grant, dữ liệu và session có sẵn. Không gửi token/header/raw provider payload vào chat hoặc báo cáo.
- Không coi “readiness tốt”, 24 tools, build xanh, HTTP 200 hay MCP `isError` vắng mặt là Planner thành công.
- Chỉ dùng quyền hiện hữu. Lỗi visibility/RBAC phải ghi đúng lớp chặn; không đổi tool để né quyền.

## Scope A–E

| Lớp | Phạm vi | Điều kiện qua cổng |
| --- | --- | --- |
| A | Nguồn Vibe và artifact live | Đối chiếu đúng app/URL, repo, branch, SHA, build và artifact |
| B | MCP registration và danh tính endpoint | `tools/list` đã xác thực khớp manifest tên/schema cố định |
| C | Quyền và context Google Ads | Đúng company/customer/parent/SEARCH và targeting hỗ trợ Planner |
| D | Planner có giới hạn và session | Một discovery được cho phép, chứng minh Planner source, đọc lại session |
| E | Chất lượng bằng chứng và bàn giao | Không giả zero/success, báo cáo rõ partial/null/error và quyết định |

## Audit Before Build

### A. Pin nguồn trước khi nghĩ tới rebuild

1. Operator kiểm tra metadata Vibe của chính URL đích: project/app identity, repo URL thực tế, branch, source SHA, build ID/thời gian, artifact/image identity và deployment đang active.
2. SHA phải là `e1445e4` hoặc descendant có chứa thay đổi discovery. Với descendant, kiểm tra ancestry và nội dung/import liên quan; ancestry đơn thuần không loại trừ việc revert.
3. Đối chiếu build log/artifact với chính SHA đó, không lấy build xanh của deployment khác làm bằng chứng. Không mặc định repo GitHub hoặc branch hiển thị trong UI là nguồn Vibe đang build.
4. Kiểm tra chuỗi import trong artifact tương ứng: route → `buildMcpServer` → `registerDiscoveryTools` → module discovery. Source có file nhưng artifact cũ/khác không đủ.
5. Nếu visibility còn bị chặn, kết luận A = BLOCKED; vẫn có thể thu bằng chứng B khi có quyền hợp lệ nhưng không tuyên bố đã pin live ref. Chỉ đề xuất build/deploy sau khi có chênh lệch xác định; lượt này không thực hiện.

### B. Fingerprint registration, endpoint, rồi mới xét cache

Source đã đọc cho thấy thứ tự đăng ký là `registerReadTools`, `registerDiscoveryTools`, `registerWriteTools`, `registerLaunchTools`. Discovery được gọi vô điều kiện trong `buildMcpServer`; `requireCo` và `authorizeDiscovery` nằm trong handler lúc gọi, không lọc danh sách discovery theo role/key mode. Không suy từ đó rằng mọi role được phép thực thi.

Tập tên discovery kỳ vọng cố định, so sánh phân biệt hoa/thường:

```text
discover_search_keywords
get_keyword_discovery_session
```

| Tên | Handler thực tế | Annotation cần đối chiếu |
| --- | --- | --- |
| `discover_search_keywords` | `createSession(...)` sau parse/company/module authorization | `readOnlyHint:false`, `destructiveHint:false`, `openWorldHint:true` |
| `get_keyword_discovery_session` | `verifySession(...)`, trả projection giới hạn | `readOnlyHint:true`, `destructiveHint:false`, `openWorldHint:true` |

Main đã trích registration literal tại source hiện tại: **15 read + 6 write + 3 launch + 2 discovery = 26 tool**, không trùng tên. Bản `d1a3e69` chưa gọi registerDiscoveryTools, phù hợp fingerprint24 trước discovery. Đây là bằng chứng source chứ không là kết luận runtime đang chạy bản nào.

Manifest kỳ vọng:
```text
get_write_readiness, get_entity_state, list_companies,
get_campaign_performance, get_channel_briefing, get_campaigns_over_target,
get_today_inbox, list_cases, get_case, google_search_xray, google_pmax_xray,
meta_xray, meta_creative_truth, get_change_history, get_playbook,
propose_campaign_status, propose_budget_change, propose_negative_keywords,
propose_case_actions, propose_undo, apply_change,
meta_launch_assets, meta_page_posts, propose_new_meta_campaign,
discover_search_keywords, get_keyword_discovery_session
```
So sánh theo tập tên/schema, không chỉ tổng26. Số24 live phù hợp bản cũ nhưng có thể do endpoint/artifact/cache; chưa gán root cause khi thiếu raw tools/list có xác thực.

Thực hiện theo thứ tự:

1. Kiểm tra client ADS đang trỏ đúng URL đầy đủ, transport và credential/principal/company phù hợp; ghi identity đã che thông tin nhạy cảm.
2. Đối chiếu OAuth protected-resource/resource audience và server identity với chính endpoint trên; không nhầm connector/account hoặc resource cũ. Chỉ đọc metadata cần thiết, không chép token vào chat.
3. Trên cùng endpoint với cùng danh tính xác thực, chạy MCP initialize và raw `tools/list` theo protocol được hỗ trợ; theo hết cursor nếu có. Ghi thời gian, HTTP/MCP status, server name/version, tập tên/schema và correlation ID an toàn.
4. Source khai báo server `adscommand`, version `1.0.0`; version này không fingerprint được SHA. Route tạo server mỗi request, transport không giữ session MCP; phân biệt với discovery session lưu local.
5. So sánh chính xác tập live `L` với manifest `E`: xuất `E−L`, `L−E`, tên trùng và schema khác biệt. Hai tool discovery phải có mặt. Tổng 24 không chứng minh đúng/sai artifact vì nhiều tập tên khác nhau có cùng số phần tử.
6. Raw list thiếu tool: điều tra A/import/route/auth/resource trước; không đổ lỗi cache. Raw list đúng nhưng UI vẫn thiếu: đối chiếu principal/schema support rồi mới refresh metadata/cache connector theo cơ chế hỗ trợ.
7. Không reinstall connector trước khi có raw list đã xác thực. Không reset account/key/OAuth để thử vận may. Sau refresh, đọc lại cùng endpoint và so tập tên, không chỉ chụp số lượng.

### C. Gate Planner và context

- Xác thực binding hiện tại company MBC → customer `2190685994`; không cho caller tự thay customer bằng tham số ngoài schema.
- Đọc target xác nhận đúng campaign/ad group/parent, không REMOVED, channel SEARCH. Không lấy entity read cũ thay bằng chứng context hiện tại.
- Ghi currency và timezone thực tế; không giả VND hoặc Asia/Ho_Chi_Minh. Không đổi micros thành tiền theo currency khác.
- Context hiện tại yêu cầu geo dương có 1–10 mục, không geo exclusion, đúng một language, network xác định và targeting complete. Không tự thêm geo/language mặc định hoặc nới targeting để qua gate.
- Network phải phản ánh `GOOGLE_SEARCH` hoặc `GOOGLE_SEARCH_AND_PARTNERS` từ campaign. Provider map mọi giá trị khác sang partners, nên phải chặn unknown trước provider, không coi fallback là context hợp lệ.
- Planner còn yêu cầu currency có giá trị, language/locations/network hợp lệ. Context unsupported phải báo unavailable/partial và lý do, không tiếp tục như thành công.
- Pipeline hiện đã được main đối chứng: seeds[] lấy seed từ positive inventory, tổng tối đa20; không lấy seed từ observations. Seed người dùng tối đa3 vẫn có thể được auto-fill bằng inventory tới20. Vì vậy chọn **contract hiện hữu tối đa20 effective seeds/request** cho lần thử; không hứa giới hạn3 khi code không enforce. Nếu cần giới hạn3 tuyệt đối, phải thêm tùy chọn maxEffectiveSeeds được kiểm thử trước lượt live, không tự cắt/đổi pipeline trong lượt plan.
- Provider đang cấu hình `autoPaginate:false`, timeout 15 giây, `retry:null`; page size Planner 100. Kiểm tra quota trước lượt thử, không loop/retry tự động. Route có giới hạn 60 request/phút/key; quota Google riêng vẫn cần kiểm tra.

## ONE Design Choice

Chọn đường hiện hữu `discover_search_keywords` rồi `get_keyword_discovery_session`, không xây thêm tool trong lượt xác minh. “Chỉ đọc” ở đây nghĩa là không ghi Google Ads; discovery **có ghi session phân tích local**, không side-effect-free. Route còn có thể cập nhật metadata sử dụng key; session read có thể xác minh provider access.

Trước call ghi rõ phạm vi local persistence/retention. Lượt hiện tại user yêu cầu plan nên không gọi live. Khi user giao thực thi trong cùng phạm vi không ghi Ads, dùng đường session hiện hữu đã mô tả, không hỏi duyệt lại từng tool. Chỉ hỏi nếu user giới hạn không được lưu cục bộ hoặc mở rộng phạm vi dữ liệu. `capabilities.readOnly:true, apply:false` không phủ nhận local write; annotation discovery là `readOnlyHint:false`.

Nếu người dùng yêu cầu tuyệt đối không lưu session, dừng đường hiện hữu. Tách backlog cho một đường Planner read ephemeral riêng, có thiết kế/kiểm thử/ủy quyền độc lập; chưa có bằng chứng nó tồn tại. Không âm thầm sửa pipeline hay xóa session để giả lập không persistence.

## Test Plan

### Lượt live đầu được cho phép

Sau khi A/B/C qua cổng và đồng ý lưu local, gọi tool `discover_search_keywords` trên endpoint duy nhất với arguments chính xác:

```json
{
  "company": "MBC",
  "campaignId": "24313955251",
  "targetId": "199403500023",
  "from": "2026-11-01",
  "to": "2026-11-29",
  "limit": 20,
  "seeds": []
}
```

- Effective seeds do pipeline tự chọn từ positive inventory tối đa20, requested/processed phải hiện đúng; không âm thầm tuyên bố chỉ3. Nếu inventory không có positive seed và đầu vào[], kết quả NO_SEEDS là skip, không Planner failure.
- Một lượt fallback dùng1–3 seed **thực của dịch vụ đã xác nhận** chỉ khi NO_SEEDS; auto-fill hiện vẫn có thể tới20 nếu inventory có seed. Không dùng fallback để retry provider/quota/permission error.
- Ví dụ minh họa cú pháp seed: `"dịch vụ A"`, `"dịch vụ B"`; đây không phải đề xuất từ khóa hay khuyến nghị đầu tư. Không dùng làm seed thật nếu chưa xác nhận dịch vụ của target.
- Ghi `sessionId`, revision, readAt, context, seed counts, sources/planner quality/reasons, candidates, counts/truncated và limitations. Sau đó gọi `get_keyword_discovery_session` với company MBC, `id`/revision thật vừa nhận, `limit:20`; không invent ID hoặc đọc session của người khác.
- Phân biệt cửa sổ observed `2026-11-01..29` với historical Planner: request Planner hiện không truyền khoảng ngày này. Không gắn avg monthly searches/bid lịch sử vào hiệu quả quan sát tháng 11.

### Ma trận kiểm thử và acceptance theo lớp

| Lớp / phép kiểm | Bằng chứng đo được | Đạt / xử lý khi chưa đạt |
| --- | --- | --- |
| A: provenance | URL, repo/branch/SHA/build/artifact liên kết được | Đúng ref có code; thiếu visibility = BLOCKED |
| B: raw registration | Tập `L`, manifest `E`, diff và schema | Không thiếu/thừa/trùng so với manifest đã pin; hai discovery có mặt |
| B: quyền | Test role/company/key mode hiện hữu | List không mất discovery do role; execution vẫn deny đúng quyền |
| C: binding/context | 1 target đúng customer/parent/SEARCH; geo/language/network/currency | Unknown/unsupported chặn Planner, không sửa target |
| D: seed/quota | Effective seeds1–20 theo code hiện hữu, requested/processed và lượt gọi hữu hạn | Không quá 20; không Planner call khi no seed; không retry bão |
| D: provider | Planner source, timestamp, processed và response hợp lệ | `NO_SEEDS`/`PLANNER_UNAVAILABLE`/unsupported không được tính Planner pass |
| D: bounded output | Returned ≤20, total/truncated và session revision | Đọc lại đúng session; local persistence đã được đồng ý |
| E: chất lượng | Null/partial/provenance, historical và observed tách biệt | Không biến unavailable thành zero, không cộng close variants thành demand riêng |
| E: an toàn | Capability apply:false, projection và lịch sử thao tác | Không mutation Ads, không leak credential/binding/actor/raw exception |

Test source đề xuất cho lượt được giao sau, không chạy trong kế hoạch này:

- `tests/mcp-discovery.test.ts` mock session IO/read/write/launch registration: main rerun17 PASS chứng minh bridge registration/validation/projection, không chứng minh toàn manifest, live route/provider/persistence. Các tổng test lịch sử49 PASS trong docs không thay được raw tools/list live.
- Bổ sung integration test full registration đã thực hiện trong `tests/mcp-registration.test.ts`: main2 PASS, exact26 tool names/schema/annotations qua route/server/all4 registrars với provider/authIO mocks. Kết quả làm source gate PASS, không chứng minh live deployment. Các ca quyền execution/negative/provider trong các bước sau vẫn phải được kiểm riêng.
- Planner/provider fixtures: valid results, empty results hợp lệ, unknown shape, quota/permission/timeout, null metrics, micros/currency, pagination token/cap, geo exclusion/multiple languages/network unknown, 0/3/20/21 seeds.
- Session tests: create/read revision, expiry/stale/archive, binding change, store unavailable, không lộ trường nội bộ. Không coi test mocked session là kiểm thử lưu thật.
- Chỉ thực thi negative/provider fixtures trên test/staging đã xác định và được giao; không cố gây quota hoặc quyền lỗi trên tài khoản live.

### Lỗi provider và tiêu chí thành công thực

`planner.ts` bắt mọi exception và trả `PLANNER_UNAVAILABLE`, rows rỗng, processed 0. Nó có thể che sự khác nhau giữa permission/quota/timeout/shape; discovery vẫn có thể trả session không lỗi nhờ nguồn khác. Không suy đoán nguyên nhân từ mã chung và không coi candidates có dữ liệu là Planner thành công.

Khi gặp unavailable, ghi gate D chưa đạt; lấy metadata lỗi đã sanitize theo correlation từ operator nếu có quyền, không thu raw payload/secret. Backlog có thể thêm phân loại lỗi an toàn, không thay catch trong lượt này. Response hợp lệ nhưng results rỗng chỉ chứng minh đọc Planner thành công khi có nguồn/correlation xác nhận; không chứng minh demand bằng 0 hay có từ khóa hữu ích.

Planner hiện luôn đánh dấu kết quả hợp lệ là partial với `PLANNER_PAGINATION_UNVERIFIED`, `HISTORICAL_CLOSE_VARIANTS_NOT_UNIQUE_DEMAND`, `PLANNER_LOCATION_OPTIONS_NOT_EQUIVALENT`; có thể thêm `PLANNER_CAP`. Giữ nguyên cảnh báo, không yêu cầu quality complete giả tạo. Historical null và observed null phải giữ null; zero chỉ được dùng khi provider có giá trị zero được xác minh.

## Phased backlog — chưa phải thay đổi đã thực hiện

Ước lượng ngày công sơ bộ sau khi có quyền/bằng chứng, không phải cam kết thời hạn; main chốt sau audit.

| Pha | File hiện hữu / mới đề xuất | Kết quả | Dự kiến |
| --- | --- | --- | --- |
| 0 | Tài liệu này; metadata Vibe do operator cung cấp | Gỡ block visibility, pin nguồn | 0,5–1 ngày |
| 1 | `lib/mcp/server.ts`, `app/api/mcp/route.ts`, các module tools; mới đề xuất `tests/mcp-registration.test.ts` | Manifest và raw list diff; chỉ sửa nếu tìm thấy lỗi | 0,5–1 ngày |
| 2 | `context.ts`, `provider.ts`, `planner.ts` trong `lib/keyword-discovery/`; mới đề xuất `tests/keyword-planner-verification.test.ts` | Gate fixtures, phân loại lỗi an toàn nếu cần | 1–2 ngày |
| 3 | `tests/mcp-discovery.test.ts`, `docs/MCP-KEYWORD-DISCOVERY.md`; mới đề xuất `docs/PLANNER-VERIFICATION-REPORT.md` | Lượt live được phép, báo cáo marketing | 0,5–1 ngày |
| Tùy chọn | Thiết kế ephemeral riêng, tên file chốt sau | Chỉ khi người dùng yêu cầu không lưu local | Chưa ước lượng |

Build/deploy nếu cần là công việc riêng sau audit, trên đúng Vibe app; không thao tác Coolify. Mọi file trên là phạm vi đề xuất cho main rà lại, không phải quyền sửa đã được cấp ở lượt này.

## Rollback và bảo toàn

Dừng ngay lượt thử khi sai endpoint/binding/quyền, nguồn unavailable hoặc quota bị giới hạn; lưu bằng chứng đã sanitize và không retry tự động. Không reset account/key/OAuth, không xóa session/DB/volume hoặc dữ liệu sẵn có. Với session xác minh, ghi ID phục vụ audit và áp dụng retention hiện hữu đã kiểm tra; không tự xóa để che tác dụng phụ.

Nếu lượt triển khai tương lai cần rollback, operator dùng artifact đã biết tốt trên cùng app Vibe sau khi kiểm tra tương thích schema/session; giữ nguyên keys và dữ liệu. Rollback source không đồng nghĩa rollback dữ liệu, không dùng migration phá hủy trong kế hoạch này.

## Success Criteria và báo cáo trưởng marketing

- A/B: có bằng chứng live đã xác thực gắn với đúng nguồn, manifest và hai discovery tools; UI 24 tools được giải thích bằng diff cụ thể, không bằng giả thuyết cache.
- C/D: đúng target, effective seeds tối đa20 theo contract hiện hữu, quota được tôn trọng, một lượt đọc Planner hợp lệ có provenance và đọc lại đúng session/revision; local write đã được thông báo.
- E: báo cáo ghi nguồn/thời điểm/currency/timezone, kỳ observed, historical riêng, số candidate trả/tổng/truncated, seed counts, partial/null/limitations và trạng thái từng gate.
- Báo cáo phân biệt “connector entity read đã có bằng chứng”, “Planner read đã/chưa xác minh”, “dữ liệu đủ/chưa đủ cho đánh giá”; không khuyến nghị đầu tư từ seed minh họa hoặc historical đơn lẻ, không suy quyền ghi Ads.
- Nếu chỉ pass transport/registration hoặc chỉ có inventory/observed, ghi PARTIAL/BLOCKED tương ứng. Chỉ gọi **ACCEPTED** khi có đầy đủ bằng chứng live đã xác thực theo các cổng trên; hiện tại **CHƯA ACCEPTED**.
