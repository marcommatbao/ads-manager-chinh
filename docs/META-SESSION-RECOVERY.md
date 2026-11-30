# Khôi phục phiên Meta

Meta trả lỗi có cấu trúc `code=190, error_subcode=460` nghĩa là phiên đã bị vô hiệu hóa: diagnostic `session_invalidated`, action `reconnect_required`. Các subcode khác của code 190 chỉ được báo `auth_error`; không suy nguyên nhân từ câu mô tả. Thiếu cấu hình là `missing_config`, lỗi hạn mức 613/HTTP 429 là rate limit riêng. Các đường kiểm tra này không retry lỗi auth.

Phiên/token có thể bị vô hiệu hóa sau một lần pilot thành công. App hoạt động hoặc job heartbeat khỏe chỉ chứng minh tiến trình đang chạy, không chứng minh quyền truy cập nguồn Meta hiện tại.

Quản trị viên có quyền cần mở Settings bảo mật trên đúng host ứng dụng đang dùng (same-origin), kết nối lại Meta hoặc thay credential qua luồng cấu hình bảo mật được triển khai. Không nhập token vào chat, URL, log hoặc tài liệu. Xác nhận quyền tài khoản phù hợp rồi chạy lại kiểm tra connector từ cùng host; chỉ coi nguồn phục hồi sau một lần đọc Meta thành công. Không reset encryption, dừng cron hoặc đổi cấu hình Google để xử lý lỗi phiên Meta.

Phạm vi bản sửa: classifier dùng mã trong root error, `error`, hoặc `response.data.error`; không đọc request/config hay suy từ message. Connector dùng Authorization header và thông báo cố định, không trả message/name/account payload của nhà cung cấp. MCP giữ xử lý hạn mức 613 hiện có.

Giới hạn: `throwIfMetaError` toàn cục hiện có đường ném Error chỉ chứa message, làm mất code/subcode. Khi upstream đã bỏ thông tin có cấu trúc, classifier giữ `unknown`, không đoán 190/460 từ văn bản. Transport/retry toàn cục không được thay đổi trong bản sửa này. Việc xác minh Planner tiếp tục độc lập; không thay Google credential.

Đã thêm `tests/meta-session-invalidated.test.ts` với fake fetch, không cần mạng. Main đã chạy auth/MCP/registration focused suites **46 PASS/0 failed**, focused lint exit0; TypeScript/full regression được ghi riêng sau khi hoàn tất. Không gọi Meta thật, không thay credential/cron hoặc deploy trong bản sửa. Đây là sửa chẩn đoán, không khẳng định đã khôi phục token.
