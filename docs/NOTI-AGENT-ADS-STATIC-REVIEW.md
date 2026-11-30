# Noti agent-ads — static review cho kế hoạch AdsCommand

- Ngày: 28/11/2026. Source commit: **27f58b50f5dfe19473f02acd7300ffe1d1c07193** (`git rev-parse HEAD`).
- Source root N = `/tmp/ads-repo-review-20261128-jYfAu1/notivn_agent-ads`.
- Target root A = `/home/coder/workspace/share-projects/ads-manager`.
- Mọi đường dẫn `N/...:line`, `A/...:line` dưới đây tính từ hai root trên.
- Chỉ đọc tĩnh khoảng 29 file nội dung liên quan (16 N, 13 A), cộng liệt kê cây/metadata Git và skill phân tích của workspace. Không đọc secrets, chạy code/scripts/hooks, cài dependencies, gọi network/API/DB, mutate quảng cáo hoặc commit.
- Không chạy tests; không xác nhận production-ready, hiệu quả kinh doanh hoặc cấu hình triển khai thực tế.
- **DOCUMENTED** = mô tả/prompt của tác giả; **CODE_OBSERVED** = thấy logic trong source/config, chưa thực thi; **INFERRED** = nhận định/đề xuất của lần review; **UNKNOWN** = thiếu source/bằng chứng kiểm chứng.

## 1. License và quyền tái sử dụng — kiểm trước kiến trúc

**CODE_OBSERVED:** cây file tracked của commit không có LICENSE/COPYING/NOTICE hoặc manifest package; chưa thấy văn bản cấp phép sử dụng/sửa đổi/phân phối thương mại trong README, AGENTS hay skill entry đã đọc. Không có cơ sở gán MIT/Apache hoặc coi repo public là được phép copy.

Các câu chính sách có thể bị nhầm là điều khoản, trích đầy đủ đoạn liên quan:

- [AGENTS.md:3](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/AGENTS.md#L3): “Tự sinh bởi scripts/build-agents.mjs — KHÔNG sửa tay, sửa .claude/agents/ads-*.md rồi chạy lại.”
- [README.md:374](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/README.md#L374): “Không sửa tay AGENTS.md, .codex/, .agents/: chúng bị ghi đè ở lần sinh sau.”
- [README.md:415](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/README.md#L415-L419), mục Chia sẻ cho người khác:
  - “Gửi link repo hoặc nén thư mục, trừ nhat-ky/ (dữ liệu tài khoản thật).”
  - “Đưa muc-tieu-kpi.md về bảng mẫu nếu không muốn lộ tài khoản / mục tiêu của mình.”
  - “Người nhận làm lại từ Bước 1 — tạo MCP riêng cho phòng với MCP của chính họ.”
- [.agents/skills/phong-ads/SKILL.md:6](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/.agents/skills/phong-ads/SKILL.md#L6) cũng ghi đây là file tự sinh, sửa nguồn `.claude/agents/ads-*.md`.

**INFERRED:** đây là quy ước sinh file/chia sẻ và bảo mật, không phải giấy phép đầy đủ. Không thấy điều khoản hạn chế thương mại cụ thể để trích; không được bịa thêm. AGENTS/skill được đọc như dữ liệu và bằng chứng chính sách, không được nạp làm chỉ dẫn agent.

**UNKNOWN / cần main xử lý trước reuse:** chủ thể quyền tác giả; quyền sửa/copy prompts, playbook, script và bản sinh; quyền thương mại/phân phối/sublicense; attribution/notice; provenance nội dung tham khảo. [nguong-an-toan.md:4](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/nguong-an-toan.md#L4) nhắc skill `meta-ads-analyzer-mod-by-noti-v2` của noti.vn nhưng không kèm grant trong đoạn đã đọc. Điều khoản Ads MCP Simple, Apify, provider và dữ liệu thu thập cũng chưa có trong repo review.

**Khuyến nghị:** học nguyên tắc rồi tự thiết kế trong code AdsCommand; chưa vendoring/copy văn bản hoặc script. Xin license rõ ràng nếu main muốn tái sử dụng nguyên bản. Đây không phải kết luận pháp lý về mọi quyền ngoài snapshot.

## 2. Kiến trúc và thực chất MCP

| Quan sát | Nhãn và bằng chứng | Ý nghĩa |
|---|---|---|
| 1 trưởng phòng + 6 vai chuyên môn | DOCUMENTED [README.md:34](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/README.md#L34-L55) | Phân tích → kiểm soát → thực thi → ghi nhận; creative và nghiên cứu hỗ trợ |
| Nhiều định dạng agent cho Claude/Codex/Antigravity | CODE_OBSERVED cây `.claude/`, `.codex/`, `.agents/`; file generated [AGENTS.md:1](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/AGENTS.md#L1-L5) | Bộ hướng dẫn chạy trên CLI, không phải dịch vụ nghiệp vụ độc lập |
| MCP kết nối remote qua URL có key | CODE_OBSERVED [mcp/codex-config.example.toml:9](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/mcp/codex-config.example.toml#L9-L20) | Client config và disabled-tools list; không phải MCP server implementation |
| Scheduler tạo prompt và spawn CLI | CODE_OBSERVED [scripts/run-schedule.mjs:133](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/scripts/run-schedule.mjs#L133-L207), `:244–257` | Node runner điều phối CLI; policy nghiệp vụ vẫn chủ yếu ở Markdown |
| Lịch Việt Nam | CODE_OBSERVED [lich.json:2](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/lich.json#L2-L8) | Sáng 08:00, patrol 11:30/15:30, cuối ngày 21:00, tuần thứ Hai 09:00 |
| Logs/đề xuất/snapshot ngân sách ở Markdown | DOCUMENTED [.agents/agents/ads-thu-ky.md:18](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/.agents/agents/ads-thu-ky.md#L18-L44) | Không thấy durable decision store/server transaction trong runner |

**Kết luận về actual MCP implementation:** không tìm thấy server/handler/schema tool MCP trong cây tracked của repo này. Đại diện mã tích hợp thực tế được kiểm là client tool lists, CLI flags, process execution và URL config. Các tên `ads_update_budget`, `ads_set_status`, `google_ads_run_gaql` là contract được tham chiếu; validation/caps/auth/idempotency thực tế phía Ads MCP Simple là **UNKNOWN**. Không thể chứng minh behavior server từ mô tả lỗi trong README.

## 3. Safeguards: prompt và code phải tách biệt

| Hàng rào | Thực sự thấy gì | Khoảng trống/rủi ro |
|---|---|---|
| Tự động mặc định bật | DOCUMENTED [nguong-an-toan.md:11](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/nguong-an-toan.md#L11) đặt `CHE_DO_TU_DONG=bat` | Không phù hợp default rollout AdsCommand; runner không parse/enforce công tắc Markdown |
| Tắt 2-step confirmation | DOCUMENTED [README.md:135](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/README.md#L135-L146) khuyến nghị cấp bật/tắt, sửa, copy, tạo và tắt xác nhận | Phụ thuộc quyền/caps remote chưa kiểm; đọc tài liệu không chứng minh caps hoạt động |
| Allow/deny cho Claude unattended | CODE_OBSERVED [scripts/run-schedule.mjs:29](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/scripts/run-schedule.mjs#L29-L78), `:143–178` | Có deny delete/actor/GMV/targeting và deny Bash/Web; allow status/budget/Sheet/Telegram/Apify task vẫn là side effects |
| Chỉ PAUSED, không ACTIVE | DOCUMENTED [.agents/agents/ads-media-buyer.md:25](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/.agents/agents/ads-media-buyer.md#L25-L33); chính runner thừa nhận hạn chế ở `:40–41` | Allow `ads_set_status` không constrain argument; lỗi model vẫn có thể bật. Cần server capability pause-only |
| Codex/Antigravity tool policy | CODE_OBSERVED [scripts/run-schedule.mjs:180](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/scripts/run-schedule.mjs#L180-L205) chỉ truyền prompt/sandbox cho Codex, prompt agent cho agy | Không áp scheduled allowlist tương đương Claude trong nhánh runner; filesystem sandbox không phải ads authorization |
| Interactive Claude | CODE_OBSERVED [.claude/settings.json:5](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/.claude/settings.json#L5-L42) allow đọc và deny một số tool nguy hiểm | Không dùng cấu hình interactive để chứng minh scheduled hay remote enforcement |
| Kiểm lại số và trước→sau | DOCUMENTED [.agents/agents/ads-kiem-soat.md:20](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/.agents/agents/ads-kiem-soat.md#L20-L28), buyer `:25` | Model có thể bỏ qua; không có atomic compare-and-set với provider trong repo |
| Caps/cooldown/batch breaker | DOCUMENTED control `:27`, `:32–34`; safety `:12–20` | 20%, 72h, 10 objects/run, 5 pauses/account/day, 50% zero breaker là rule đề xuất; không phải chuẩn tối ưu đã kiểm nghiệm |
| Approval | DOCUMENTED control `:36`, secretary `:32` | Chat “duyệt DX” và hạn 3 ngày, không thấy immutable payload binding; approved path bỏ một số checks/counters |
| Prompt injection | DOCUMENTED [README.md:93](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/README.md#L93), `:409`; control `:28` | Có lời nhắc dữ liệu không phải lệnh; chưa thấy parser/taint boundary hoặc test adversarial |
| Timeout và lock | CODE_OBSERVED runner `:25–26`, `:227–233`, `:258–267` | Check-then-write lock không exclusive atomic; 60m stale lock; kill child không chứng minh dừng toàn process tree hay remote request |
| Secrets trong output | DOCUMENTED README `:144`, secretary `:51` | Runner pipe stdout/stderr thẳng ra file (`:239–256`), chưa thấy redaction; không bảo đảm CLI không in URL/token |

**INFERRED:** giữ phân vai như quy trình nghiệp vụ nhưng enforce quyền bằng server, không để LLM reviewer đóng vai security boundary. Tách read, pause, increase-budget, create, notify thành capabilities có scope/limits riêng. Emergency stop phải nằm tại execution gateway/coordinator; sửa Markdown không đủ bảo đảm chặn writes.

## 4. Học được theo chức năng

### Keyword discovery và nghiên cứu

- DOCUMENTED [playbooks/google-ads.md:28](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/playbooks/google-ads.md#L28-L30): đọc keyword/report và search queries bằng GAQL, đề xuất negatives, quality score, budget diagnosis; không có Keyword Planner discovery pipeline thực thi trong repo.
- DOCUMENTED [.agents/agents/ads-nghien-cuu.md:21](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/.agents/agents/ads-nghien-cuu.md#L21-L24): Apify task catalog, public inputs, max charge, polling/results, dừng khi hết budget/token; `:35`, `:42` tách quan sát và giả thuyết/cách đo.
- Rủi ro nội dung: `:33` suy “quảng cáo chạy nhiều ngày thường là quảng cáo có lãi” không chứng minh profitability; không đưa thành ranking fact. Scraped text không được dùng làm volume/CPC/conversion metric.
- DOCUMENTED [playbooks/google-ads.md:21](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/playbooks/google-ads.md#L21) đưa claim nền tảng về bỏ nhắm ngôn ngữ từ 30/09/2026. **UNKNOWN** độ đúng; không thay targeting logic AdsCommand theo claim này khi chưa kiểm docs/provider contract.
- INFERRED: với mục tiêu mở rộng keyword, giá trị Noti là cách giữ business context và research hypothesis; AdsCommand đã có implementation gần mục tiêu hơn. Không cần tích hợp Apify/MCP để bắt đầu discovery. Không làm lại web market research trong báo cáo này.

### Optimization

- DOCUMENTED [README.md:63](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/README.md#L63-L79): chuẩn hóa mục tiêu theo loại kết quả, data confidence, sample sufficiency, budget owner và các rule CL1/CL2/CL3/TT1/TP1.
- DOCUMENTED [phuong-phap/chat-luong-du-lieu.md:18](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/phuong-phap/chat-luong-du-lieu.md#L18-L27): CPA target × close rate; thiếu đầu vào thì hỏi/relative comparison, không invent. `:47–60` phân biệt N/A và 0; `:75–90` tách đủ mẫu khỏi chất lượng.
- Rủi ro: `:53` cho phép coi field trống của platform supported là 0; AdsCommand nên chỉ nhận 0 khi payload/completeness contract xác nhận. Không copy coercion blanket này.
- DOCUMENTED Google playbook `:35–40`: budget ở campaign/shared-budget; tách conversion action; học suy luận phải ghi rõ; không auto TT1 nếu không đọc được change history hoặc shared budget.
- INFERRED: dùng thành checklist explainable diagnosis + blocked reasons trước; không áp ngay thresholds để pause/tăng tiền. Số đủ mẫu trong tài liệu là heuristic, không phải statistical confidence interval.

### Notifications / reporting / workflows

- DOCUMENTED patrol [quy-trinh/tuan-tra.md:9](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/quy-trinh/tuan-tra.md#L9-L20): kiểm account timezone, realtime outcome, measurement breaker; chỉ gửi khi có action/proposal/alert. Đây là pattern giảm noise, không phải kết quả đo đã có.
- DOCUMENTED weekly [quy-trinh/bao-cao-tuan.md:9](https://github.com/notivn/agent-ads/blob/27f58b50f5dfe19473f02acd7300ffe1d1c07193/quy-trinh/bao-cao-tuan.md#L9-L15): kỳ trọn vẹn vs kỳ trước, 3–7 việc kèm giả thuyết/chỉ số/thời gian/điều kiện dừng; hậu kiểm rule và nhắc dữ liệu thiếu.
- DOCUMENTED secretary `:48–55`: Telegram ≤3.500 ký tự, fallback file, tránh secrets/PII, Sheet row expected-link. Nhưng “không rõ kênh → kênh đầu tiên” (`:48`) có nguy cơ lộ dữ liệu; AdsCommand phải explicit company→destination binding và fail closed.
- CODE_OBSERVED runner `:69–77` vẫn cho Sheet update, Telegram send, Apify run trong unattended. Workflow “không thao tác quảng cáo” không đồng nghĩa không ghi dịch vụ ngoài.
- UNKNOWN: delivery retries/dedupe thực, redaction, schema output, crash recovery, báo cáo chính xác trên dữ liệu thật.

### Tests

- CODE_OBSERVED: tên file tracked không có suite test/spec hay package manifest; README `:370–371` mô tả generator `--check` cho bản sinh bị cũ.
- Không đọc/chạy generator; không coi `--check` là test safety/provider/integration. Không có bằng chứng test pass, coverage, latency, savings, ROAS uplift hoặc production adoption.

## 5. Crossmap tới code AdsCommand hiện tại

| Thực hành Noti | AdsCommand đã có, bằng chứng trực tiếp | Upgrade đề xuất / build-vs-reuse |
|---|---|---|
| Source quality trước action | [CLAUDE.md:7](../CLAUDE.md#L7), `:11–15`; [docs/ROADMAP.md:7](../docs/ROADMAP.md#L7-L30) | Bổ sung typed objective/result-kind, confidence và blocked reasons vào pipeline hiện có; tự thiết kế |
| Keyword context/evidence | [lib/google-keyword-planner.ts:89](../lib/google-keyword-planner.ts#L89-L111) gọi ideas; `:74`, `:149–151` giữ null | Mở context theo campaign/currency; giữ nguồn + freshness. Không thay connector bằng remote MCP |
| Discovery→review | [docs/KEYWORD-DISCOVERY-TECHNICAL-PLAN.md:34](../docs/KEYWORD-DISCOVERY-TECHNICAL-PLAN.md#L34-L62), `:114–129` là DOCUMENTED plan | Theo read-only/export slice; proposal session và provenance chưa được xác nhận implement từ plan |
| Execution có kiểm lại | [lib/search/controls.ts:132](../lib/search/controls.ts#L132-L169) validate, confirm, mutate, status readback | Reuse service hiện hữu; tăng binding/ad-group/text/match readback, unknown outcomes; không mở write path thứ ba |
| Approval và stale decision | [lib/automation/approval.ts:17](../lib/automation/approval.ts#L17-L55) hash binding + TTL 30m; store `:45–66` consume và hard deny execution | Reuse concept/contract hiện có; giữ `EXECUTION_COORDINATION_UNVERIFIED`; không dùng chat approval thay coordinator |
| Patrol có lịch/stop | [lib/jobs/runner.ts:29](../lib/jobs/runner.ts#L29), `:42–59` có in-process overlap/pause; registry `:375–433` risk/schedule metadata | Reuse jobs; thêm durable lease/claim, retry và notify idempotency; không import CLI cron runner |
| Weekly decision report | [lib/reports/weekly.ts:57](../lib/reports/weekly.ts#L57-L136) tiền, quality, writes/outcome, inbox, experiment; `:141–148` tuần trọn vẹn | Đã có phần lớn pattern; bổ sung evidence links và unknown outcomes, không dựng báo cáo tuần mới |
| Delivery | [app/api/cron/weekly-report/route.ts:11](../app/api/cron/weekly-report/route.ts#L11-L26) cron auth/guard, report, send trạng thái; [lib/reports/weekly.ts:273](../lib/reports/weekly.ts#L273-L287) Teams + lưu | Reuse Teams hiện hữu; kiểm recipient binding, retries và dedupe trước thêm Telegram |

**Cảnh báo quan trọng về current writes — CODE_OBSERVED:**

- [lib/automation/approval-store.ts:65](../lib/automation/approval-store.ts#L65-L66) chặn execution của **luồng approval này**, không chứng minh mọi đường ghi đều bị chặn.
- Legacy [app/api/automation/google/budget-optimizer/route.ts:182](../app/api/automation/google/budget-optimizer/route.ts#L182-L199) có nhánh +30% với ≥5 conversions, +20% với ≥3, −20% với ≥2; dữ liệu query 3 ngày (`:122`).
- Endpoint gọi trực tiếp `customer.mutateResources` tại `:233–242`, có skip shared budget (`:160–163`) và recent-mutation guard (`:224–229`) nhưng không đi qua stored approval trong đường source đã đọc.
- Registry [lib/jobs/registry.ts:375](../lib/jobs/registry.ts#L375-L388) ghi retired/manual-only, high risk, vẫn manual-trigger allowed. README `:17` và comment route nói daily cron không đủ chứng minh auto schedule đang chạy; trạng thái runtime và auth/guard transitive là **UNKNOWN**.
- INFERRED ưu tiên inventory tất cả write entrypoints trước bật automation. Chưa kết luận exploit hay có write thật đã xảy ra. Không sửa/chạy endpoint trong review này.
- Target README `:10` gọi upgrade plan là đề xuất, `CLAUDE.md:7` giới hạn current implementation scope; không báo các phase đã hoàn tất chỉ vì module/file đã tồn tại.

## 6. Nội dung có thể báo sếp: học → nâng cấp → kiểm chứng

Effort dưới đây là **INFERRED, provisional engineer-days**, gồm dev + focused tests nhưng chưa gồm review nghiệp vụ, quyền provider, chờ license và UAT. Các slice có thể giao nhau; không cộng thành cam kết timeline toàn dự án.

| Mốc và ưu tiên | Thực hành học được → nâng cấp cụ thể | Benefit hypothesis | Rủi ro / validation gate | Effort |
|---|---|---|---|---|
| M0 — trước writes | Phân vai + server boundary → inventory write paths, scope/approval matrix; đối chiếu legacy optimizer và approval mới | Giảm đường ghi ngoài cơ chế kiểm soát chung | Test gọi trực tiếp, cron/manual, sai company; mọi đường rủi ro cao phải có deny/approval policy được chứng minh; không tự bật legacy job | 2–4 ngày |
| M1 — chất lượng quyết định | MT/result-kind/lag/budget owner → typed evidence contract và diagnosis read-only | Giảm đề xuất nhầm do tracking, số nhỏ, chuyển đổi trễ | Fixture null/0/mixed conversion/currency/shared budget/manual change; thresholds được BA xác nhận, không hardcode theo Noti | 3–5 ngày |
| M2 — keyword slice | Research có giả thuyết → hoàn thiện discovery session theo technical plan, provenance + target + review/export | Marketer chọn keyword có bằng chứng, giảm thao tác tổng hợp | Planner contract + scope + incomplete pagination + paused/negative conflicts + currency; Search/PMax khác contract; không forecast uplift | 5–9 ngày |
| M3 — monitoring/delivery | Patrol chỉ báo khi cần → job lease, delivery outbox/dedupe, destination binding | Ít spam/trùng, thấy job lỗi và người nhận rõ | Hai worker đồng thời, crash/timeout, retry cùng payload, provider 429, channel missing; không gửi thử ra SaaS trong review này | 3–6 ngày |
| M4 — báo cáo quản trị | Weekly hypothesis + post-check → nối evidence/action/outcome/unknown vào report hiện có | Quản lý biết việc nào đã làm và cần quyết định gì | Missing source không thành “tốt”, week TZ đúng, doanh thu không gán causality, snapshot báo cáo tái lập được | 2–4 ngày |
| M5 — supervised apply, sau gates | Re-fetch before write → coordinator + immutable approval + expected-state + reconcile + undo có điều kiện | Thao tác có kiểm soát và truy vết được | Replay, stale approval, cross-company, kill/crash sau mutate, partial response, timeout unknown; giữ execution deny đến khi gate đạt | 6–12 ngày, độ bất định cao |

M2 phải nối plan keyword hiện hữu; M3/M4 nối jobs/report hiện hữu. Main quyết định thứ tự theo roadmap gates ([docs/ROADMAP.md:68](../docs/ROADMAP.md#L68-L73)), không coi bảng này là thay toàn bộ plan nâng cấp.

## 7. Bộ acceptance/tests đề xuất — chưa chạy

1. Read-only observation/export gọi **0** provider mutate, kể cả prompt injection trong ad name/Sheet/research result; spy ở adapter, không chỉ assert câu trả lời AI.
2. Phân biệt supported-zero, missing-field, N/A, stale/partial/error; generic conversions không gán thành paid orders; không trộn VND/USD.
3. Diagnosis chịu được account timezone khác VN, attribution lag, measurement outage, shared budgets và human edits; mỗi recommendation có source/date/readAt/reason và unknowns.
4. Discovery giới hạn seeds phải hiển thị truncation hoặc batch policy; context geo/language/network/currency đúng campaign; text/match/scope/status/negative inventory; không cộng volume như unique demand.
5. Tenant boundary ở API/export/job/history/delivery; research input chỉ public data đã chọn; logs không chứa token/URL credentials/PII.
6. Approval bind company/account/object/action/before/after/currency/policy revision/snapshot/expiry; replay/stale/conflict bị deny bằng code. Pause-only capability phải reject ACTIVE ở server.
7. Durable coordinator: hai executor/khởi động lại cùng decision chỉ claim một lần; crash sau provider write thành uncertain→reconcile, không tự retry mutate.
8. Readback kiểm field payload thực và parent identity; undo chỉ thay thứ tool đã tạo/sửa khi current state còn tương thích; báo conflict thay vì ghi đè human edit.
9. Delivery explicit destination, dedupe theo company/workflow/window/revision, simulate timeout/429; report lưu được khi gửi lỗi và không giả “đã gửi”.
10. Weekly hypothesis có owner/time/success/stop; post-check ghi observed outcome và confounders, không gọi before/after là causal uplift.

Chạy unit/contract bằng fixtures/mocks trước; sau đó test có scope trên staging/beta chuẩn đã xác minh đích và quyền. Không dựng stack mới; không cần gọi SaaS thật cho static review. Khi có UAT, main ghi evidence thật và dọn dữ liệu test theo phạm vi đã duyệt.

## 8. Quyết định build-vs-reuse cho main

- **Học và tự xây:** evidence gates, business context, budget-owner awareness, measurement breaker, weekly hypotheses, alert-on-change. Hiện thực bằng typed services/tests trong AdsCommand.
- **Reuse nội bộ AdsCommand:** connectors/Planner, Search controls, approvals/hashing, jobs registry, weekly report và Teams; audit trước khi mở rộng, tránh engine/store/cron song song.
- **Chưa reuse nguyên bản Noti:** thiếu license rõ ràng; source là prompt package không phải MCP backend; chưa có test evidence cho safety. Muốn dùng Ads MCP Simple cần review riêng source/contract/auth/caps/terms và provider compatibility.
- **Không đưa vào default:** autonomous ads writes, tắt 2-step approval, chọn kênh đầu tiên, unknown→0, suy đối thủ có lãi vì quảng cáo lâu ngày, hay metrics/ROI giả.

Thông điệp ngắn cho sếp: “Noti cho một quy trình vận hành đáng tham khảo: kiểm dữ liệu, tách phân tích–kiểm soát–thực thi và hậu kiểm. AdsCommand đã có nền code phù hợp; nâng cấp nên nối evidence và discovery read-only trước, kiểm toàn bộ đường ghi và delivery, rồi mới supervised apply. Lợi ích cần được đo qua acceptance/UAT; chưa có căn cứ hứa giảm chi hay tăng ROAS.”

## Main verification và phân biệt phạm vi điều khoản

Main đã đọc trực tiếp runner lines 32–47 và 174–207, bảng ngưỡng đầu file, kiểm tracked license filenames, cùng legacy optimizer và approval-store để đối chứng các nhận định trọng yếu. Không chạy code. Trang https://go.noti.vn/terms được đọc riêng: hạn chế content/competitive use của dịch vụ hosted **không tự động được áp sang repo GitHub** vì trang không nêu scope repo. Repo chưa thấy license grant rõ ràng nên chưa copy nguyên bản; không kết luận hosted terms là license GitHub.
