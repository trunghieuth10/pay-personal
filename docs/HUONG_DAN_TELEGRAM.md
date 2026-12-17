# Hướng dẫn sử dụng Telegram Bot `Finmark`

Tài liệu tổng hợp toàn bộ lệnh, menu nhanh **16 nút** (đồng bộ 2 chiều với Web), báo cáo đầy đủ hạng mục, biểu đồ PNG và cách phân quyền an toàn trên nhóm Telegram.

---

## 1. Cấu hình ban đầu & Phân quyền nhóm

1. Tạo bot qua `@BotFather`, lấy **Bot Token**.
2. Vào **Web Admin → Cài đặt → Telegram Bot**:
   - Điền **Bot Token** và **Chat ID** (chat cá nhân hoặc nhóm quản trị).
   - Điền **User ID được phép điều khiển** (`telegram_allowed_users`).
   - Bấm **Gắn Webhook Telegram**.
3. **Bảo mật phân quyền nhóm**: Bot chỉ chấp nhận lệnh và nút bấm inline khi **`from.id`** của người thao tác nằm trong danh sách cho phép (không cấp quyền chỉ vì trùng `chat_id` của nhóm). Dùng `/id` hoặc `/members` để lấy đúng User ID.

---

## 2. Nhóm lệnh chính

### A. Giao dịch, Sửa nhanh & Tìm kiếm
| Lệnh | Mô tả |
|---|---|
| `/gd` *(hoặc `/tx`)* | Xem danh sách giao dịch gần nhất (lọc Tất cả / Tiền vào / Tiền ra). |
| `/sua <id> <tiền> \| <nội_dung>` | Sửa nhanh số tiền và mô tả giao dịch. |
| `/ghichu <id> <ghi_chú>` | Thêm hoặc xoá ghi chú (`empty` để xoá). |
| `/ghinhanh` *(hoặc `/add`, `/log`)* | Ghi thu/chi thủ công qua menu chọn nhanh. |
| `/tag` · `/taothe <tên>` | Lọc giao dịch theo thẻ phân loại hoặc tạo thẻ mới. |

### B. Báo cáo & Biểu đồ PNG đầy đủ hạng mục
| Lệnh | Mô tả |
|---|---|
| `/homnay` · `/thang` · `/nam` | Báo cáo Thu/Chi tổng hợp trực tiếp bằng SQL (không giới hạn số giao dịch), kèm **Top 5 thẻ chi tiêu** và thống kê theo ngân hàng. |
| `/baocaodaydu [homnay\|7\|thang\|nam]` *(hoặc `/tonghop`, `/fullreport`)* | **Báo cáo tài chính đầy đủ**: Tài sản ròng ước tính + Dòng tiền Thu/Chi + Tài sản hiện có (TK NH, Ví, Sổ tiết kiệm, Vàng/Bạc/NT, Cho vay) + Công nợ (Thẻ TD, Đi vay). |
| `/bieudo [taisan\|no\|rong\|thang\|nam\|cot]` *(hoặc `/chart`)* | Vẽ ảnh biểu đồ PNG ngay trong chat: **Cơ cấu TS**, **Công nợ**, **TS / Nợ**, **Chi thẻ**, **Thu thẻ**, **Ngân hàng**, **Thu/Chi** và **Cột ngày/tháng**. |
| `/xuat` *(hoặc `/export`, `/csv`)* | Mở menu xuất file `.csv` theo kỳ và chế độ giao dịch ẩn báo cáo. |

### C. Tài sản, Tài khoản, Tiết kiệm, Thẻ, Nợ & Vàng bạc
| Lệnh | Mô tả |
|---|---|
| `/taisan` *(hoặc `/sodu`, `/assets`, `/balance`)* | Hub tổng quan tài sản ròng và lối tắt tới toàn bộ 6 hạng mục + Báo cáo đầy đủ + Biểu đồ tài sản. |
| `/tk` *(hoặc `/taikhoan`, `/banks`, `/accounts`)* | Quản lý tài khoản ngân hàng, chọn TK mặc định cho VietQR và **giờ nhắc hạn thẻ tín dụng**. |
| `/vi` *(hoặc `/wallets`)* | Xem số dư ví tiền mặt, ví điện tử và quỹ riêng. |
| `/tietkiem` *(hoặc `/savings`)* | Danh sách sổ tiết kiệm; bấm từng sổ để xem **màn chi tiết** (gốc, lãi suất, ngày đáo hạn, lãi dự kiến) trước khi tất toán. |
| `/the` *(hoặc `/cards`, `/credit`)* | Quản lý thẻ tín dụng, sao kê đã chốt/chưa chốt, trả góp và ghi nhận trả nợ. |
| `/no` *(hoặc `/vayno`, `/debts`)* | Sổ Vay / Nợ (Đang mở / Cho vay / Đi vay / Quá hạn), ghi trả 1 phần, tất toán, biểu đồ và xuất CSV. |
| `/vang [từ_khoá]` *(hoặc `/giavang`, `/gold`, `/precious`)* | Danh mục tích luỹ Vàng, Bạc, Ngoại tệ, bảng giá thị trường (VD: `/vang sjc`, `/vang usd`) và cấu hình lịch báo giá tự động. |

### D. Quét ảnh AI, VietQR, Hộp thư & Hệ thống
| Lệnh | Mô tả |
|---|---|
| **Gửi ảnh vào Bot** | AI tự nhận diện **hoá đơn/biên lai** (để ghi giao dịch) hoặc **sổ tiết kiệm** (để mở sổ kèm ảnh lưu trữ). |
| `/qr <tiền> <nội_dung>` | Tạo ảnh mã **VietQR** thu tiền 1 chạm kèm tự xoá theo TTL. |
| `/link [tiền nội_dung]` | Tạo hoặc xem danh sách liên kết thanh toán công khai. |
| `/hopthu` · `/spam` | Xem hộp thư đến / thư bị lọc Spam, hỗ trợ AI đọc lại hoặc xoá từng mục. |
| `/caidat` *(hoặc `/settings`)* | Chỉnh nhanh Tài khoản & Thẻ, AI & Bộ lọc, Telegram & QR, Tuỳ chọn & Biểu đồ, Quyền Bot, Sao lưu S3/R2, Tùy chỉnh Menu và Lịch báo giá Vàng/NT. |
| `/members` · `/id` · `/cancel` | Xem thành viên nhóm, lấy ID hoặc huỷ thao tác đang nhập. |

---

## 3. Tùy chỉnh bàn phím Menu nhanh (16 nút, đồng bộ Web)

Toàn bộ danh sách nút được định nghĩa chung trong `src/shared/telegram-menu.ts` nên thay đổi ở **Web → Cài đặt → Tùy chỉnh Menu Telegram** (hỗ trợ kéo-thả mượt 60fps) hay trực tiếp trong **`/caidat → Tùy chỉnh Menu`** đều đồng bộ qua D1:

- **Gọn (6 nút)**: `Tài sản`, `Báo cáo`, `DS giao dịch`, `Tạo VietQR`, `Hộp thư & Spam`, `Cài đặt`.
- **Thu ngân (6 nút)**: `Tạo VietQR`, `DS giao dịch`, `Báo cáo`, `Hộp thư & Spam`, `Xuất CSV`, `Cài đặt`.
- **Đầy đủ (16 nút)**: bổ sung `Tài khoản NH`, `Ví tiền`, `Sổ tiết kiệm`, `Thẻ tín dụng`, `Vay / Nợ`, `Vàng & Bạc`, `Báo cáo tháng`, `Lọc theo thẻ`, `Xuất CSV`, `Quét hoá đơn`.

> **Thiết kế tối ưu di động**: Mọi bàn phím nút inline đều được giới hạn tối đa **3 nút/hàng**, thống nhất nút quay lại `⬅️ Tài sản`, không hiển thị chỉ mục `#ID` dễ lệch khi xoá/nhập lại, và tách riêng nút xoá/tất toán vào màn chi tiết hoặc hàng riêng.

---

## 4. Xử lý sự cố nhanh

| Triệu chứng | Nguyên nhân & Cách khắc phục |
|---|---|
| Bot không phản hồi trong nhóm | Kiểm tra `from.id` của bạn đã có trong `telegram_allowed_users` chưa (bot không còn cấp quyền theo `chat_id` nhóm). |
| Lệnh `/vang` hoặc `/tietkiem` chưa hiện nút mới | Chạy `/start` hoặc vào `/caidat → Tùy chỉnh Menu → Áp dụng menu` để làm mới bàn phím Telegram. |
| Không tạo được biểu đồ nét cao | Vào `/caidat → Tuỳ chọn & Biểu đồ` giảm độ phân giải từ `3×`/`4×` về `1.5×`/`2×` nếu mạng di động chậm. |
