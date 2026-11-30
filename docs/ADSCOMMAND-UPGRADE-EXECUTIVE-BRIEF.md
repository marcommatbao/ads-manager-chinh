# Đề xuất nâng cấp AdsCommand: vận hành Google + Meta có kiểm soát

**Dành cho:** người quản lý marketing và người quyết định nguồn lực.
**Ngày:** 28/11/2026. **Trạng thái:** đề xuất sau nghiên cứu, chưa triển khai, chưa đo hiệu quả kinh doanh.
**Hướng đã thống nhất:** Google + Meta; nhân sự có quyền duyệt trước khi tool áp dụng thay đổi.

## 1. Điều cần quyết định

Đề xuất nâng cấp AdsCommand theo một quy trình khép kín:

**Phát hiện vấn đề/cơ hội → xem dữ liệu và lý do → duyệt thay đổi → xác minh đã thực hiện → theo dõi kết quả.**

Không đề xuất mua/cài nguyên sáu bộ công cụ hoặc giao AI tự quản ngân sách. Ưu tiên tận dụng connectors, X-quang, Inbox, báo cáo, Keyword Planner và các module đang có.

## 2. Đã tham khảo bên nào, học gì và nâng cấp gì?

| Nguồn | Bài học chọn lọc | Nâng cấp cụ thể cho AdsCommand | Giá trị kỳ vọng, cần đo |
|---|---|---|---|
| **Noti / agent-ads** | Kiểm chất lượng dữ liệu trước; phân tích–kiểm soát–thực thi; tuần tra và hậu kiểm | Việc hôm nay có bằng chứng, cảnh báo đúng lúc, người duyệt, lịch sử và báo cáo kết quả | Giảm thời gian kiểm tài khoản và giảm đề xuất sai vì thiếu dữ liệu |
| **OpenAdKit** | Công cụ có input/output rõ, nội dung quảng cáo có kiểm tra ràng buộc | Kiểm tra draft tiêu đề/mô tả, profile dịch vụ và bản duyệt có version | Giảm lỗi format và giảm công sửa nội dung thủ công |
| **Sivi skills** | Brief có cấu trúc, asset/placement và biến thể thiết kế | Chuẩn hóa đầu vào creative để có thể nối nhà cung cấp thiết kế về sau | Giảm thất lạc yêu cầu; chưa cần tích hợp dịch vụ ngay |
| **marketing-skills** | Bộ câu hỏi cho CPA, pacing, bất thường, fatigue và landing page | Chẩn đoán có checklist, nguồn và dữ liệu còn thiếu; không chỉ một điểm số chung | Giúp người vận hành tìm nguyên nhân để kiểm nhanh hơn |
| **google-ads-meta-ads-mcp / Ryze** | Danh mục thao tác đa nền tảng và phân biệt đọc/đề xuất/ghi | Chuẩn hóa danh mục quyền và thao tác Google + Meta trong tool hiện có | Dễ kiểm soát ai được làm gì; không phải thay connector bằng remote MCP |
| **claude-seo** | Kiểm thử lấy đủ các trang dữ liệu; đánh giá landing page có bằng chứng và phần chưa kiểm | Keyword suggestions đầy đủ hơn, minh bạch khi dữ liệu thiếu; review thông điệp quảng cáo–trang đích | Tránh quyết định từ dữ liệu bị cắt hoặc trang đích không khớp dịch vụ |

Đây là **bài học thiết kế và đề xuất hiện thực độc lập**, không phải tuyên bố đã tích hợp hoặc đối thủ đã chứng minh ROI. Noti là nguồn tham khảo quy trình nổi bật, nhưng snapshot GitHub chủ yếu là prompt/workflow và CLI runner, không cung cấp mã MCP server để kiểm chứng toàn bộ safety.

## 3. Ví dụ giá trị đầu tiên: mở rộng từ khóa Google Ads đang chạy

Khi một Search campaign hiển thị “bị giới hạn bởi lượng tìm kiếm”, AdsCommand cần giúp trả lời:

1. Có thực sự thiếu độ phủ truy vấn, hay còn bị ngân sách, thứ hạng, phủ định, policy hoặc đo lường?
2. Với đúng dịch vụ, vị trí/ngôn ngữ và ad group, những từ nào đã có khách tìm và những từ nào mới chỉ là ý tưởng?
3. Từ nào đã tồn tại, đang tạm dừng, bị phủ định hoặc chưa có landing page phù hợp?
4. Nhân sự chọn từ, xem lý do/số liệu rồi export hoặc duyệt bổ sung.
5. Tool xác minh đã thêm đúng đích; theo dõi hiển thị, chi phí và chất lượng chuyển đổi sau đó.

**Không coi thêm nhiều từ khóa là thành công.** Cần xem độ phủ phù hợp cùng chi phí/chuyển đổi; thêm từ không phù hợp có thể làm ngân sách phân tán. PMax dùng search themes riêng, không sao chép cơ chế keyword của Search. Meta được nâng cấp cùng workflow vận hành, không có keyword expansion tương đương Search.

## 4. Những gì chưa nên làm

- Không mặc định cho AI tăng tiền, đổi bid, bật/tắt hoặc tạo campaign tự động.
- Không coi prompt “hãy an toàn” là lớp bảo vệ thay cho quyền và kiểm tra trong server.
- Không dùng chỉ số AI đoán làm lượng tìm kiếm, competition, tiết kiệm hoặc ROAS.
- Không mua/cài MCP chỉ vì công bố “250+ tools”: repo Ryze khảo sát là tài liệu/kết nối hosted, không có mã xử lý server để tái sử dụng.
- Không triển khai cả bộ SEO hoặc thiết kế mới khi workflow quảng cáo hiện tại chưa nối xong.
- Không copy nguyên repo/prompt khi chưa rõ license. Noti chưa thấy grant rõ; marketing-skills có tuyên bố MIT nhưng thiếu artifact license đầy đủ; một số nội dung FLOW trong claude-seo là CC BY 4.0 riêng.

## 5. Thứ tự đề xuất và đầu ra từng mốc

| Mốc | Giao được gì | Điều kiện chuyển bước |
|---|---|---|
| **1 — Nền tin cậy** | Danh mục quyền/đường ghi, nguồn dữ liệu và kết nối có trạng thái thật | Biết rõ luồng nào đang được bảo vệ, nguồn nào thiếu, không nhận nhầm save thành kết nối thành công |
| **2 — Việc hôm nay Google + Meta** | Danh sách việc có lý do, nguồn, người xử lý và link tới đúng màn | Người vận hành dùng được end-to-end; chưa có quyền ghi mới |
| **3 — Keyword discovery** | Danh sách keyword theo dịch vụ/campaign/ad group, đối chiếu hiện hữu và xuất file | Không bịa số, không cắt âm thầm dữ liệu, tách Search/PMax |
| **4 — Cảnh báo và báo cáo khép kín** | Theo dõi job/thông báo, baseline và kết quả; báo cáo tuần tái lập được | Không spam/trùng, thiếu dữ liệu không báo tốt, biết việc nào chưa xác minh |
| **5 — Duyệt rồi áp dụng** | Một số thao tác Google/Meta được duyệt, kiểm trước, ghi và đọc lại | Test quyền, chống lặp, timeout, crash, dừng khẩn và hoàn tác đạt cho từng loại việc |
| **Sau đó — Creative/landing** | Brief/review chuẩn, kiểm thông điệp và trang đích; cân nhắc dịch vụ thiết kế | Có nhu cầu, owner, nguồn lực và điều kiện dữ liệu/quyền sử dụng phù hợp |

Ước lượng sơ bộ phần lõi: **25–43 ngày công kỹ thuật**, chưa phải cam kết lịch, chưa gồm chờ quyền/ops/UAT và rủi ro phát sinh. Re-estimate sau audit đầu. Các ước lượng keyword và roadmap cũ có phần giao nhau, **không cộng chồng**. Có thể giao phần chỉ đọc trước thay vì đợi toàn bộ.

## 6. Cách chứng minh giá trị với quản lý

Trước pilot, đo hiện trạng rồi mới chốt ngưỡng kỳ vọng:

- Thời gian kiểm account, tổng hợp cơ hội và làm báo cáo.
- Tỷ lệ đề xuất có dữ liệu dùng được, được chấp nhận hoặc bị bỏ; lý do bỏ và cảnh báo sai.
- Số job lỗi/chậm, thông báo trùng, thao tác chưa xác minh và thời gian đối soát.
- Với keyword: độ phủ truy vấn phù hợp, impressions/clicks, chi phí không chuyển đổi và chất lượng chuyển đổi/CPA/ROAS từ nguồn đúng.

Theo dõi vận hành ở mốc 3/7 ngày; hiệu quả quảng cáo cần đủ mẫu và attribution lag, có thể xem 14/28 ngày. Thay đổi ngân sách, nội dung, tracking hoặc mùa vụ phải được ghi nhận. Before/after đơn thuần không chứng minh tính nhân quả. **Chưa có căn cứ hứa giảm X% chi phí hoặc tăng Y% doanh thu.**

## 7. Nội dung có thể dùng khi trao đổi với sếp

> Em đã khảo sát sáu repository, trong đó đọc kỹ cách Noti tổ chức quy trình quảng cáo. Điểm đáng học không phải thêm thật nhiều AI agent, mà là kiểm dữ liệu trước khi đề xuất, có người kiểm soát thay đổi và theo dõi sau khi làm. AdsCommand đã có nhiều module cần thiết; em đề xuất nối chúng thành quy trình chung cho Google và Meta. Hạng mục cụ thể đầu tiên là khai thác từ khóa theo dịch vụ và chiến dịch đang chạy, có đối chiếu keyword hiện hữu, phủ định và dữ liệu Google. Các thao tác thay đổi vẫn phải được duyệt rồi hệ thống mới áp dụng và xác minh. Kế hoạch có mốc giao phần chỉ đọc trước, kiểm thử quyền/chống ghi lặp trước khi mở writes, và đo hiệu quả pilot; chưa đưa ra cam kết ROI khi chưa có dữ liệu.

## 8. Cần thống nhất khi giao triển khai

1. Người phụ trách nghiệp vụ và người có quyền duyệt; action tiền có yêu cầu người duyệt khác người đề xuất hay không.
2. Một phạm vi pilot Google và một phạm vi Meta: company/account/service/goal rõ, không gửi credential qua chat.
3. Nguồn lực, mốc mong muốn và kênh thông báo chuẩn của team.
4. Bộ chỉ số baseline và tiêu chí tiếp tục/dừng pilot.

Chi tiết: [plan đầy đủ](ADSCOMMAND-GITHUB-UPGRADE-PLAN.md), [ma trận nguồn](ADSCOMMAND-GITHUB-RESEARCH.md), [review Noti](NOTI-AGENT-ADS-STATIC-REVIEW.md).
