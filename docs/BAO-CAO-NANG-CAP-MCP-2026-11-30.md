# Báo cáo nâng cấp AdsCommand và ứng dụng MCP trên Claude

Ngày lập: 30/11/2026. Cập nhật kết quả: 01/12/2026.

## Cập nhật nghiệm thu đến 01/12/2026

**Mức bằng chứng:** các lượt chạy ADS live dưới đây do người dùng cung cấp từ Claude đã kết nối ADS; agent trong workspace chưa gọi lại độc lập các giao dịch đó. Test mã nguồn và kiểm tra HTTP công khai được thực hiện riêng, không thay thế bằng chứng provider live. Các mục lịch sử bên dưới phản ánh thời điểm 30/11; bảng cập nhật này là trạng thái mới hơn.

| Hạng mục | Kết quả cập nhật | Giá trị / giới hạn |
|---|---|---|
| Kết nối và báo cáo | Claude đã đọc được Google/Meta cho MBC/MBI; tác vụ báo cáo đầu ngày có lịch và lịch sử trong ảnh | Tổng hợp và ưu tiên việc từ hội thoại; chưa đo số giờ tiết kiệm hoặc độ sẵn sàng liên tục |
| Công cụ MCP | Website chẩn đoán26 công cụ; Claude sau đó thấy và gọi được hai công cụ discovery | Đã vượt qua tình trạng connector chỉ thấy24 công cụ; chưa có độ đo uptime/SLA |
| Discovery Search live | Tạo/đọc lại phiên14b9b472-9618-4c21-a16c-097eb44fc081 revision1;29 ứng viên, trả10 | Xác minh đúng account/campaign/adgroup; chỉ lưu phân tích nội bộ, không sửa Ads |
| Bộ đếm và chẩn đoán | userProvided2 + autoAdded16 = totalPlanned18, requested18, processed0; đọc lại khớp | Làm rõ đầu vào; Planner chủ động bị chặn bởi nhiều ngôn ngữ và vùng loại trừ |
| Keyword Planner | PLANNER_MULTIPLE_LANGUAGES và PLANNER_EXCLUDED_LOCATIONS_UNSUPPORTED được xác nhận trong kết quả live | Chưa có dữ liệu lịch sử/đường Planner thành công; không coi là lỗi token |
| Meta sau restart | Đã sửa và kiểm thử ưu tiên cấu hình Admin hợp lệ, giữ fallback và không đổi ưu tiên dịch vụ khác | Chưa có kết quả Meta post-restart riêng để nghiệm thu bền vững; cần volume và khóa mã hóa còn nguyên |
| Bảo vệ ngân sách Google | Đã thêm kiểm tra account/resource, explicitlyShared=false, referenceCount1, đúng một campaign liên kết, chặn unknown/shared và fingerprint trước apply/undo | Giảm rủi ro ảnh hưởng ngân sách chung; không cung cấp khóa nguyên tử ở phía Google trước writer bên ngoài |
| Pilot ghi Google Ads | 01/12, campaign23952748028:300000→285000→300000 VND/ngày, giữ ENABLED,2 lần ghi | Đạt một vòng chỉnh sửa có giám sát theo báo cáo live; không chứng minh uplift/ROI hoặc tự tối ưu toàn bộ |
| Hoàn tác | Trả needs_reconciliation, không gửi lặp; đọc độc lập xác nhận300000 và lịch sử hoàn tác | Kết quả khôi phục đạt theo đối soát; đường API chưa tự trả verified cho undo |
| Cảnh báo bảo mật host | Host từng báo3 khóa bị lộ; chi tiết chưa truy cập được qua MCP hiện tại | Chưa đóng cảnh báo, cần xác minh/thu hồi đúng khóa; quét chữ ký tệp hiện tại không thay thế kiểm tra lịch sử/artifact |

### Chi tiết pilot Google Ads ngày 01/12/2026

- Company/account: MBC /2190685994.
- Campaign:23952748028 — MBC - Search - Vibe Hosting - 18/6/2026.
- Budget resource: customers/2190685994/campaignBudgets/15653829776.
- Phạm vi duyệt: giảm5% rồi hoàn tác ngay, không đổi trạng thái/targeting/từ khóa/adgroup/campaign khác. Campaign test24262144266 đã bị loại khỏi phạm vi trước khi có đề xuất.

| Bước (giờ Việt Nam) | Proposal / change ID | Kết quả |
|---|---|---|
| 08:50:50 kiểm tra | — |300000; ENABLED; ownership an toàn; còn20 lần ghi |
| 08:51:16 dry-run | prop_oPkDagECHAf2 | passed;300000→285000; warning null |
| 08:51:30 apply | dm:dm_mx41jp9j_001 | applied true/readback_verified;08:51:37 đọc285000 |
| 08:51:44 đề xuất hoàn tác | prop_377INHQCosHJ |285000→300000, chưa có thay đổi chen ngang được quan sát |
| 08:52:01 apply hoàn tác | dm:dm_mx41kd84_002 | needs_reconciliation; không gửi lại |
| 08:52:07 đối soát | cùng budget resource |300000, ENABLED; lịch sử lần giảm có undoneAt và undoable false |

Bản ghi khôi phục mới vẫn undoable=true; **không hoàn tác nó trong pilot này**, vì sẽ quay về285000. Pilot không đo tác động phân phối ngắn hạn và không tạo khoản tiết kiệm tháng: ngân sách cuối cùng đã về ban đầu. Chưa có bằng chứng để tuyên bố toàn bộ tài khoản không thay đổi ngoài phạm vi chỉ từ việc đọc một campaign.

### Các lượt kiểm thử mã nguồn (không cộng dồn thành tổng ca duy nhất)

| Phạm vi | Kết quả ghi nhận |
|---|---|
| Ưu tiên Meta sau restart và hồi quy liên quan |112 đạt; TypeScript/lint đạt |
| Discovery diagnostics/bộ đếm/schema và tương thích phiên cũ |106 đạt; TypeScript/lint đạt |
| Hiển thị description schema trong diagnostics |30 đạt; TypeScript/lint đạt |
| Bảo vệ ngân sách và pilot/undo |51 đạt; TypeScript/lint đạt |

Các suite có ca trùng nhau; không cộng112+106+30+51 thành số test duy nhất. Đây là test local/fixture, không phải số lần thử trên tài khoản thật. Không có kết quả full regression/build mới sau pilot được khẳng định trong cập nhật này.

### Kế hoạch tiếp theo — đề xuất, chưa tự bật

Kế hoạch kỹ thuật đầy đủ đã rà soát: [MCP — vận hành tự động có giới hạn](MCP-BOUNDED-AUTOMATION-PLAN.md), gồm S0–S6, authority/lifecycle phía server,19 nhóm kiểm thử và rollout/rollback. Ưu tiên gói S1 xác minh sau hoàn tác; S0 bảo mật/vận hành xử lý song song.

| Thứ tự | Công việc | Điều kiện hoàn tất |
|---|---|---|
| 1 | Hoàn thiện readback sau undo và đối soát bền vững | Đúng account/resource/value mới trả verified; lỗi/chậm giữ uncertain; không resend; có dấu vết và test restart/replay |
| Song song, trước mở rộng quyền | Đóng3 cảnh báo khóa bí mật, xác minh storage/replica/khôi phục cấu hình | Có bằng chứng xử lý đúng khóa, không tự xoay khóa mã hóa; test token Meta sau restart bằng quyền hợp lệ |
| 2 | Xác minh dry-run, quyền, hết hạn, đổi trạng thái và chống thực thi lặp | Test âm bằng fixture/staging đã xác nhận đích; không gây lỗi cố ý trên campaign live |
| 3 | Bổ sung chính sách tự động qua Admin | Allowlist account/campaign/action; trần tuyệt đối/%/ngày, tần suất, nguồn dữ liệu/độ trễ, quota, kill switch và audit; không hardcode pilot thành chính sách |
| 4 | Chạy shadow theo lịch | Chỉ ghi nhận quyết định sẽ làm, chưa ghi Ads; đề xuất theo dõi7 ngày là tiêu chí cần thống nhất, không phải kết quả đã đạt |
| 5 | Mở bounded-auto phạm vi nhỏ | Chỉ sau khi cơ chế phê duyệt/chính sách server được thiết kế và duyệt; không bỏ bước xác nhận hiện hữu bằng prompt; có rollback và giám sát |
| 6 | Đo hiệu quả vận hành và kinh doanh | Đo thời gian thao tác thực, lỗi/đối soát, chất lượng đề xuất; CPA/ROAS dùng nguồn và cửa sổ phù hợp, không suy causal uplift từ một pilot |

**Khuyến nghị:** làm bước1 trước, xử lý bảo mật/vận hành song song. Pilot hiện chỉ cấp phép một vòng đã kết thúc, không cấp quyền viết mới hoặc tự động liên tục. MCP là giao diện thao tác; scheduler và policy server mới quyết định lịch/quyền tự động.

### Tin nhắn cập nhật ngắn cho sếp

Đã đưa AdsCommand vào sử dụng qua Claude/MCP cho báo cáo đầu ngày, phân tích và khám phá từ khóa. Ngày01/12 đã hoàn tất pilot chỉnh ngân sách Google Ads có kiểm soát: xác minh ngân sách riêng, chạy thử, giảm5%, đọc lại và khôi phục mức ban đầu; campaign giữ trạng thái hoạt động. Bước tiếp theo là hoàn thiện tự xác minh sau hoàn tác, đóng các vấn đề bảo mật/vận hành và xây chính sách tự động có giới hạn trước khi cho hệ thống tự chỉnh theo lịch. Chưa có số liệu để khẳng định tăng ROI hoặc tiết kiệm thời gian cụ thể.


## Tóm tắt

Sau đợt nghiên cứu Noti và các nguồn GitHub, AdsCommand được nâng cấp theo hướng trợ lý vận hành quảng cáo có bằng chứng: minh bạch nguồn dữ liệu, hỗ trợ khám phá từ khóa, lưu lịch sử phân tích và mở rộng thao tác qua MCP với cơ chế duyệt, chống thực thi lặp và kiểm tra kết quả.

Đã kết nối AdsCommand với Claude qua MCP và sử dụng tác vụ theo lịch để tổng hợp báo cáo đầu ngày. Giá trị hiện tại là hỗ trợ giảm thao tác thủ công và tăng khả năng kiểm soát; chưa có số liệu đo lường để khẳng định mức tiết kiệm thời gian, tăng ROI hoặc tự tối ưu hoàn toàn.

## 1. Học hỏi từ nguồn nào và nâng cấp được gì?

| Nguồn nghiên cứu | Bài học | Áp dụng vào AdsCommand | Giá trị mang lại |
|---|---|---|---|
| Noti — thông tin sản phẩm công khai | Quy trình theo dõi → phát hiện vấn đề → đề xuất → duyệt → thực hiện → đo lại; giám sát định kỳ và giới hạn thao tác | Bổ sung nguồn dữ liệu cho đề xuất, cấu hình giám sát, lịch sử xử lý và quy trình đề xuất có duyệt | Tiến từ dashboard xem số liệu sang hỗ trợ vận hành, vẫn giữ quyền quyết định của người phụ trách |
| Opteo/google-ads-api và SDK chính thức Google Ads | Truy vấn, xác thực, xử lý lỗi và kiểm tra đúng tài khoản/campaign/ad group | Phát triển khám phá từ khóa Search, đối chiếu từ khóa phủ định, lưu phiên phân tích và xuất CSV theo lựa chọn | Giảm công thu thập, sàng lọc; gắn đề xuất với đúng đối tượng quảng cáo |
| SDK Meta | Cấu trúc đối tượng quảng cáo, quan hệ tài khoản–campaign–ad set và lỗi token/quyền | Cải thiện kiểm tra kết nối đúng tài khoản, phân biệt đã lưu cấu hình với kết nối thành công; bổ sung đọc trạng thái trước thao tác | Giảm báo kết nối thành công giả và hỗ trợ tìm đúng nguyên nhân lỗi |
| Marketing Skills trên GitHub | Checklist phân tích quảng cáo, creative, đo lường và thử nghiệm | Bổ sung tài liệu/checklist; bước đầu ghi nhận thử nghiệm và thể hiện giới hạn của nhận định | Phân tích có cấu trúc, tránh kết luận thiếu căn cứ; tài liệu tham khảo không đồng nghĩa mọi checklist đã tích hợp tự động |
| Trigger.dev | Định danh lượt chạy, lưu trạng thái, tránh chạy trùng và đối soát kết quả chưa rõ | Tham khảo để cải thiện quản lý lượt chạy một số job; bổ sung chống thực thi lặp cho đề xuất MCP. Không cài Trigger.dev vào hệ thống | Giảm nguy cơ chạy/gửi trùng khi lỗi mạng, hỗ trợ truy vết và đối soát |
| Google Data Layer Helper và Meridian | Phân biệt tracking với kết quả kinh doanh; biến động chỉ số với hiệu quả thực sự do thay đổi | Áp dụng ở nguyên tắc kiểm tra và báo cáo; chưa tích hợp thư viện hoặc mô hình MMM | Không coi “tag đã bắn” là nền tảng đã nhận chuyển đổi; không khẳng định tăng ROI khi chưa đủ bằng chứng |

**Phạm vi tham khảo:** Noti được nghiên cứu từ thông tin sản phẩm công khai, không sao chép mã nguồn, prompt hay nội dung độc quyền. Các dự án GitHub là nguồn học hỏi; không phải tất cả đều được cài vào sản phẩm.

## 2. Ứng dụng MCP trên Claude trong công việc

MCP là cầu nối để Claude gọi các chức năng được AdsCommand cung cấp. Lịch chạy trên Claude khởi động tác vụ định kỳ; MCP không tự tạo lịch.

| Khả năng | Nội dung | Bằng chứng / giới hạn |
|---|---|---|
| Báo cáo đầu ngày theo lịch | Kiểm tra quảng cáo hằng ngày lúc 8:02, tổng hợp Meta và Google theo MBC–MBI | Hình người dùng cung cấp thể hiện tác vụ Active, lịch sử nhiều lượt chạy và báo cáo ngày 30/11. Không tự chứng nhận độ đúng của mọi số liệu trong báo cáo |
| Tổng hợp chi phí và hiệu suất | Tổng hợp chi tiêu, chuyển đổi nền tảng báo cáo, CPA, ROAS và so sánh với mục tiêu khi có dữ liệu | Giúp nắm nhanh tình hình; chuyển đổi nền tảng không đồng nghĩa đơn hàng thực đã đối soát hoặc mức hoàn thành toàn bộ KPI kinh doanh |
| Xác định việc cần ưu tiên | Chỉ ra chiến dịch vượt ngưỡng chi phí, ít chuyển đổi, có dấu hiệu lãng phí hoặc đạt hiệu suất tốt theo kỳ dữ liệu | Hỗ trợ ưu tiên kiểm tra; chưa tự chứng minh chiến dịch nào chắc chắn nên tăng ngân sách |
| Phân tích nguyên nhân | Tra cứu X-quang Search/PMax/Meta: từ khóa tốn tiền, cụm tìm kiếm, mất hiển thị do ngân sách/thứ hạng và cảnh báo | Hỗ trợ xây dựng phương án xử lý có căn cứ; cần lưu ý nguồn cũ, thiếu dữ liệu và khác biệt attribution |
| Chuẩn bị điều chỉnh ngân sách, bật/tạm dừng | Công cụ MCP hỗ trợ đề xuất và thực thi khi đủ quyền, điều kiện và được người phụ trách duyệt | Có thể thao tác từ hội thoại thay vì mở giao diện tool cho chức năng được hỗ trợ. Hình đính kèm chỉ minh họa đề xuất/chạy thử, chưa chứng minh thay đổi ngân sách thành công |
| Khám phá từ khóa | Mã nguồn đã bổ sung công cụ khám phá và đọc lại phiên phân tích; lưu kết quả nội bộ, không tự sửa Ads | Cần xác nhận công cụ mới xuất hiện và hoạt động trên đúng connector đang sử dụng |
| Theo dõi việc và lịch sử | Tra cứu hồ sơ cải thiện, lịch sử thay đổi và kết quả đo lại khi đã có dữ liệu | Hỗ trợ bàn giao và truy lại quyết định; kết quả trước–sau không tự chứng minh quan hệ nhân quả |

**Mức tự động hóa:** đã có minh họa tác vụ tổng hợp báo cáo chạy theo lịch. Thay đổi quảng cáo vẫn cần kiểm soát quyền, điều kiện và phê duyệt. Chế độ “Auto” của tác vụ Claude không đồng nghĩa được tự do tăng/giảm ngân sách.

## 3. Hình minh chứng nên gửi kèm

1. **Cấu hình tác vụ “Kiểm tra quảng cáo mỗi sáng”:** lịch hằng ngày lúc 8:02, trạng thái Active và lịch sử lượt chạy.
2. **Báo cáo đầu ngày:** tổng hợp chi phí, hiệu suất và danh sách việc ưu tiên.
3. **Pilot đề xuất tạm dừng ad set Meta:** minh họa thao tác qua MCP; giữ rõ dòng “chưa gọi apply_change”, không mô tả là đã thực thi.
4. **Chi tiết đề xuất:** có thể để phụ lục. Con số giảm ngân sách dự kiến không phải khoản tiết kiệm đã đạt.

Trước khi gửi, cắt ô nhập chat, vùng trắng và cảnh báo dung lượng máy; che ID nội bộ nếu không cần. Giữ cảnh báo dữ liệu cũ và trạng thái chưa thực thi. Ảnh gửi riêng kèm báo cáo, chưa được nhúng vào file này.

## 4. Trạng thái và bước tiếp theo

- Các nâng cấp có triển khai và bằng chứng kiểm thử được ghi nhận trong mã nguồn; không đồng nghĩa mọi phần đã được xác minh trên website thật.
- Người dùng thông báo đã redeploy. Kiểm tra công khai sau thông báo trên đúng website https://adscommand-chinh.vibe.tinhgon.xyz/: `/api/health` trả 200 ở cả 3 lượt, tổng thời gian khoảng 178–243 ms; runtime báo `startedAt=2026-11-30T07:54:10.163Z` (14:54:10 giờ Việt Nam). Trang gốc chuyển 307 về đăng nhập; `/login` trả 200 khoảng 224 ms. Không còn tái hiện timeout TLS của lượt kiểm tra trước.
- `/api/mcp` trả 401 khi không xác thực, phù hợp ranh giới bảo vệ endpoint. Lượt đầu khoảng 4,14 giây; 3 lượt tiếp theo khoảng 147–238 ms. Chưa xác định nguyên nhân lượt đầu chậm. Đây không phải bằng chứng connector đã xác thực hoạt động hay xác nhận chính xác commit được deploy.
- Chưa đo dashboard sau đăng nhập, API dữ liệu quảng cáo hoặc Core Web Vitals; kết quả trên chỉ chứng minh khả năng truy cập và phản hồi công khai tại thời điểm đo.
- Xác minh khả năng đọc dữ liệu và thao tác được phép trên connector đang dùng; không dùng kết quả chạy thử để tuyên bố đã thay đổi quảng cáo.
- Đo thời gian vận hành, chất lượng báo cáo và kết quả thực tế trước khi báo mức tiết kiệm hoặc tăng trưởng.

## Tin nhắn ngắn có thể gửi kèm

Em gửi báo cáo nâng cấp AdsCommand sau đợt nghiên cứu Noti và các nguồn GitHub. Các cải thiện chính gồm minh bạch nguồn dữ liệu, khám phá từ khóa, lưu lịch sử và tăng kiểm soát tác vụ. Hiện đã kết nối Claude qua MCP để hỗ trợ báo cáo quảng cáo đầu ngày theo lịch, tổng hợp chi phí/hiệu suất và đề xuất việc cần xử lý. Hệ thống có công cụ hỗ trợ thay đổi quảng cáo từ hội thoại trong phạm vi cho phép, nhưng vẫn giữ bước duyệt và kiểm tra, chưa vận hành tự tối ưu hoàn toàn. Em gửi kèm hình lịch chạy, báo cáo và đề xuất chạy thử để minh họa việc sử dụng thực tế.

## Tài liệu đối chiếu nội bộ

- [Nguồn nghiên cứu và giấy phép](ADSCOMMAND-RESEARCH-SOURCES.md)
- [Nhật ký triển khai](ADSCOMMAND-IMPLEMENTATION-LOG.md)
- [Điều kiện hoàn tất và giới hạn](COMPLETION-GATES.md)
