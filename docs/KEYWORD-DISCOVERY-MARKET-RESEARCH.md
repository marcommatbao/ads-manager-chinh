# Google Ads — Khảo sát công cụ khai thác từ khóa trong giai đoạn chạy

Ngày đọc nguồn: 27–28/11/2026. Phục vụ kế hoạch AdsCommand, **không phải benchmark chất lượng**. Chỉ đọc tài liệu công khai; không đăng nhập dịch vụ, chạy trial, gửi dữ liệu khách hàng hoặc đo hiệu quả công cụ. Tính năng vendor công bố được gắn DOCUMENTED, chưa phải runtime verified. Giá/gói/quyền API chưa xác minh nên không ghi giá hoặc cam kết tích hợp.

## 1. Kết luận lựa chọn

**Dùng Google Ads API và dữ liệu tài khoản hiện có làm lõi; học workflow từ công cụ PPC; không mua hoặc tích hợp nhiều công cụ keyword ngay trong MVP.** AdsCommand đã có Planner/search terms/Search controls/PMax themes; điểm thiếu là context, bằng chứng, inventory đầy đủ, quy trình duyệt và theo dõi kết quả.

| Công cụ | Điều đọc được từ nguồn chính thức | Bài học đưa vào AdsCommand | Giới hạn khi kết luận |
|---|---|---|---|
| Google Keyword Planner / Ads API | GenerateKeywordIdeas có keyword/URL/keyword-and-URL/site seed, geo/language/network; historical search metrics, competition và top-of-page bid; forecast là chức năng khác | Mở rộng ý tưởng đúng dịch vụ và targeting; số liệu có nguồn, thời gian, currency; phân biệt lịch sử với dự báo | Không bảo đảm keyword sinh lời hoặc có lượng hiển thị tăng thêm; quyền thực tế và SDK cần contract/live-read test |
| Optmyzr | Trang Optimizations mô tả tối ưu keywords/search queries, loại truy vấn không chuyển đổi theo rule; Express cho approve/veto | Hộp cơ hội với giải thích, bộ lọc/rule, duyệt thay vì áp dụng ngầm | Chưa xác minh riêng Keyword Lasso; URL chuyên keyword thử đọc trả 404, không dùng tên đó làm bằng chứng |
| Opteo | Homepage mô tả n-gram/negative analysis. Toolkit mô tả nScore, chi phí tiết kiệm ước tính đi cùng chuyển đổi có thể mất; Keyword Finder gộp nhiều nguồn và phân nhóm intent/theme | Hiện cả lợi ích lẫn rủi ro; phân nhóm intent; ghi thay đổi và export; tách tín hiệu quan sát khỏi ý tưởng khám phá | **Toolkit ghi Keyword Finder coming January 2027**, do đó chưa coi là đã sẵn dùng ngày 28/11/2026; kScore không phải chuẩn chất lượng khách quan |
| Semrush Keyword Magic | Ý tưởng, volume, intent, filters; Keyword Gap và nhóm theo chủ đề được giới thiệu; tần suất dữ liệu tùy tool/gói | Nguồn khám phá ngoài tập truy vấn đã phục vụ; phân nhóm chủ đề và intent có review | Trang đã đọc không chứng minh toàn bộ PPC competitor workflow; số liệu bên thứ ba không phải performance tài khoản. SEO difficulty không thay PPC competition |
| Ahrefs Keywords Explorer | Keyword ideas, Parent Topic clustering, volume, intent, ads history; KD dựa backlinks của kết quả organic | Tham khảo nhóm chủ đề và kết nối landing page, không dùng KD để quyết định bid | Traffic potential là organic, không phải forecast Ads; chưa kiểm phạm vi dữ liệu Việt Nam hay hiệu quả PPC |
| SpyFu | Homepage mô tả competitor PPC keywords, Kombat gap, bidding/ad history và keyword advice | Có thể đưa competitor gap thành nguồn ý tưởng **giai đoạn sau**, nếu coverage/terms/API phù hợp | Các từ “profitable”, clicks/cost và thắng/thua là mô tả vendor, không phải lợi nhuận hoặc dữ liệu nội bộ của đối thủ đã kiểm chứng; coverage Việt Nam chưa xác minh |

Không xếp hạng “tốt nhất” vì chưa có phép đo độc lập cùng account/market/objective. Chọn theo độ phù hợp chức năng, không theo stars/testimonials hoặc số lượng keyword quảng bá.

## 2. Chẩn đoán đúng trước khi mở rộng

- `CampaignPrimaryStatusReason.SEARCH_VOLUME_LIMITED`: Google mô tả **campaign is not targeting all relevant queries**. Đây là lý do chẩn đoán cấp campaign, cần đọc trạng thái thực của campaign.
- `BUDGET_CONSTRAINED`: budget hạn chế khả năng phục vụ. Thêm keyword có thể chỉ phân tán chi, không xử lý nguyên nhân ngân sách.
- Keyword `Low search volume`: từ khóa ít hoặc không có lịch sử tìm kiếm; có thể inactive tới khi nhu cầu tăng. Google nói trạng thái này không phụ thuộc bid/Quality Score/creative. Không đồng nhất trạng thái này với campaign reason bên trên.
- Kiểm thêm rank, eligibility/policy, bidding constraints, target geo/language/network, lịch chạy, phủ định và goals. Một campaign có thể có nhiều nguyên nhân cùng lúc; không ép về một nhãn duy nhất.
- Search term report bỏ một số truy vấn vì privacy/query activity. Không có dòng không đồng nghĩa chưa từng có nhu cầu; không gọi báo cáo là toàn bộ tìm kiếm của khách hàng.

Ảnh người dùng gửi là bối cảnh, không phải live diagnosis. Không khẳng định các campaign trong ảnh cần tăng budget, mở broad hoặc đã được API xác nhận giới hạn.

## 3. Search và PMax không cùng mô hình

| | Search | Performance Max |
|---|---|---|
| Đối tượng bổ sung | Positive keyword vào ad group | Search theme vào asset group |
| Match type | EXACT/PHRASE/BROAD theo chính sách đã duyệt | Không gắn keyword match type |
| Vai trò | Một thành phần keyword targeting/eligibility, có close variants và match semantics | Input bổ sung giúp Google hiểu truy vấn; không biến thành tập keyword targeting cứng |
| Báo cáo | Quan sát keyword/search term trong phạm vi provider trả | Không gán conversion của query thành kết quả riêng của theme |
| Giới hạn đã đọc | Theo contract API/version | Google Help mô tả tối đa 50 themes/asset group tại lần đọc; cần kiểm lại trước write release |

## 4. Ràng buộc API ảnh hưởng plan

1. Keyword ideas giới hạn seed theo contract; code cũ đang cắt tối đa 20 seed. Plan phải chunk hoặc trả lỗi/processed count rõ, không cắt âm thầm.
2. Quota Google công bố cho `GenerateKeywordIdeas`, `GenerateKeywordHistoricalMetrics`, `GenerateKeywordForecastMetrics`: **1 QPS/CID**, tính 60 request/60 giây; `GenerateAdGroupThemes`: 2 QPS/CID. Cần queue/throttle theo account, bounded retry và cache. Quota có thể thay đổi, kiểm lại lúc triển khai.
3. Volume tháng là lịch sử theo targeting, không phải impressions tăng thêm; không cộng các close variants thành tổng nhu cầu duy nhất. Bid range không phải CPC của mình hoặc giá thầu được khuyến nghị tự áp dụng.
4. Repo khảo sát đang dùng SDK v23; trang sunset công bố v23 sunset **02/2027**, v26 phát hành **14/10/2026**, sunset **11/2027**. Không gộp nâng API vào feature một cách ngầm định; tạo compatibility task trước deadline thực đã xác nhận.
5. URL seed do Google xử lý khác với việc server mình tự fetch URL. Nếu thêm crawler landing page, phải có URL allowlist/SSRF defense, hạn mức và kiểm robots/terms riêng.

## 5. Phương án đánh giá hiệu quả trong pilot

- Tách nhóm **harvest**: search terms đã có kết quả nhưng chưa có keyword identity phù hợp; **discovery**: ý tưởng chưa có performance; **coverage review**: có keyword nhưng paused/conflicting/khác target.
- Chọn 1 Search campaign dịch vụ có owner và goal rõ trước; thêm Meta read-only workflow ở slice khác. Không chọn campaign chỉ vì ảnh cảnh báo đỏ.
- Chốt baseline cùng timezone/goal/attribution trước thay đổi. Quan sát 3/7 ngày cho vận hành, 14/28 ngày hoặc đủ mẫu/lag cho đánh giá; **đây là cửa sổ đề xuất, không bảo đảm đủ mẫu**.
- Theo dõi impressions/clicks và new observed query coverage, đồng thời conversion quality/CPA hoặc ROAS theo nguồn hợp lệ, chi phí không chuyển đổi và negative conflicts. Không tối ưu riêng impressions.
- Ghi confounders: budget/bid/creative/target/landing page/promo/tracking/seasonality thay đổi; before/after không chứng minh causal uplift.
- Dữ liệu ít hoặc attribution chưa đủ → inconclusive. Không báo tiết kiệm hoặc tăng doanh thu theo dự đoán AI.

## 6. Nguồn đã đọc thành công

1. Google campaign reasons: https://developers.google.com/google-ads/api/reference/rpc/latest/CampaignPrimaryStatusReasonEnum.CampaignPrimaryStatusReason
2. Google low search volume: https://support.google.com/google-ads/answer/2616014?hl=en
3. Google keyword ideas: https://developers.google.com/google-ads/api/docs/keyword-planning/generate-keyword-ideas
4. Google quotas: https://developers.google.com/google-ads/api/docs/best-practices/quotas
5. Google search themes: https://support.google.com/google-ads/answer/14767319?hl=en
6. Search terms / privacy: https://support.google.com/google-ads/answer/2472708?hl=en
7. Google API sunset: https://developers.google.com/google-ads/api/docs/sunset-dates
8. Optmyzr: https://www.optmyzr.com/ ; https://www.optmyzr.com/solutions/optimizations
9. Opteo: https://www.opteo.com/ ; https://opteo.com/features/toolkit
10. Semrush: https://www.semrush.com/features/keyword-magic-tool/
11. Ahrefs: https://ahrefs.com/keywords-explorer
12. SpyFu: https://www.spyfu.com/

Một số URL đoán cho Google reporting/search themes, Optmyzr keyword-management và SpyFu keyword-research trả 404, không dùng làm chứng cứ. Hai truy vấn WebSearch không trả kết quả nên báo cáo dựa trên các trang chính thức đã fetch thành công. Chưa review license/API terms của dịch vụ trả phí để copy nội dung, benchmark hoặc tích hợp; không đề xuất thực hiện các việc đó trước review riêng.
