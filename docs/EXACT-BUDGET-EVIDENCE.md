# Exact Google budget evidence

Endpoint chẩn đoán độc lập coordinator: `POST /api/automation/budget-evidence`.
Không cần migration, không mở/tạo coordinator DB, không đăng ký approval và
không thay đổi ngân sách. Chưa có UI trong phần triển khai này.

Sau khi main kiểm tra build và publish, người dùng đăng nhập bằng tài khoản
human `super_admin` đang hoạt động, đã đổi mật khẩu bắt buộc và có quyền công ty.
UI tích hợp sau này gửi yêu cầu từ cùng origin, dùng cookie phiên hiện tại do
trình duyệt quản lý. Không sao chép cookie/token, không dán secret vào console
hoặc công cụ API. Hiện tại chưa có thao tác UI để chạy endpoint này.

Body JSON chỉ có đúng ba trường, đều là chuỗi:

```json
{"company":"MBC","accountId":"1234567890","campaignId":"2"}
```

Các ID trên là ví dụ, phải thay bằng ID thực đã xác minh thuộc công ty đang
truy cập. Không có `execute`, đề xuất tiền hay thông số approval. ID là số thập
phân dương chuẩn, tối đa 20 chữ số; account phải khớp mapping server hiện có.
Query parameters bị từ chối. Yêu cầu phải có `Content-Type: application/json`,
Origin khớp Host thực; Fetch-Site chỉ được thiếu hoặc `same-origin`.
Không dùng bearer fallback hay phiên SEO. Body tối đa 8192 byte, tổng thời gian
đọc body tối đa 5 giây; quá hạn không gọi collector. Collector có ngân sách
thời gian riêng tổng 5 giây và không thêm retry tại endpoint này.

Response thành công có `budget` gồm company/provider/accountId/campaignId,
budgetResource/currency/moneyScale/budgetMinor/explicitlyShared/linkedCampaignIds;
kèm `provenance`, `observedAt`, `expiresAt`, `executionAllowed:false` và
`approvalGranted:false`. Không trả raw provider payload. Mọi response dùng
`Cache-Control: no-store`.

`budgetMinor` là INTEGER GOOGLE MICROS chính xác, `moneyScale` luôn 1000000.
Ví dụ 123456789 micros = 123.456789 đơn vị tiền tệ theo `currency`, kể cả VND;
không coi số micros là VND nguyên, đơn vị tiền chính hay ISO cents.
`observedAt` là thời điểm đọc budget SELECT; `expiresAt` sau đó 30 giây.
Provenance gắn với trường nguồn chuẩn hóa. Đây là thời gian đọc nguồn, không
chứng minh độ mới/chất lượng dữ liệu phân tích; ba SELECT không là snapshot
nguyên tử. Phiên cookie ban đầu và quyền thành viên cục bộ được kiểm tra lại
trước/sau collector; thay đổi phiên, thu hồi hoặc mất quyền không trả evidence.

Lỗi chỉ trả `{ "error": "CODE" }`: 400 input không hợp lệ, 401 chưa xác thực,
403 thiếu quyền/CSRF, 413 body quá lớn, 504 body hoặc source timeout; 503 nguồn
không xác minh được hoặc dịch vụ không sẵn sàng. Không trả thông điệp lỗi tùy ý,
secret, đường dẫn hoặc lỗi chi tiết provider.

Endpoint này không cấp canary authority, runtime attestation hay approval;
không thay thế bất kỳ execution hard gate nào. Main vẫn sở hữu việc kiểm tra
build, publish và các thay đổi production. UI tương lai cần hiển thị đơn vị,
nguồn và thời gian đọc rõ ràng, xử lý lỗi bằng yêu cầu đọc lại có chủ đích.
