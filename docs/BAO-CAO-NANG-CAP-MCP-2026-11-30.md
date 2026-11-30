# Báo cáo nâng cấp AdsCommand và ứng dụng MCP trên Claude

Ngày báo cáo: 30/11/2026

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
