# Changelog

Mọi thay đổi đáng chú ý của **Finmark** được ghi nhận tại đây.

## [1.0.0] - 2026-12-16

### Ra mắt chính thức (Finmark)
- Chuyển đổi toàn bộ thương hiệu, cấu hình Worker/D1, API, MCP server (`finmark-mcp`), plugin AI (`plugins/finmark`) và tài liệu sang kho **Finmark** (`trunghieuth10/pay-personal`).
- Triển khai **1 chạm không cần biến secret** trên Cloudflare Workers (gói Free + D1 SQLite + Durable Object `RealtimeHub` + Workers AI), bật sẵn **Smart Placement**, **Workers Observability** (`invocation_logs` & `traces`) và khoá URL mặc định (`workers_dev: false`, `preview_urls: false`).

### Tính năng cốt lõi & Tài chính cá nhân
- Nhận biến động số dư đa kênh: **Cloudflare Email Routing** (`postal-mime` + xác thực SPF/DKIM/DMARC), **HTTP Webhook** (iPhone Shortcuts, Android MacroDroid, SePay 12 trường, Nested/Custom JSON), chống trùng 2 lớp và phân tích thông minh bằng **Universal Parser + Workers AI**.
- Tạo mã **VietQR EMVCo NAPAS 247**, link thu tiền `/pay/:slug`, màn hình QR tại quầy toàn màn hình, loa đọc số tiền tiếng Việt, in hoá đơn K58/K80/A5 và cổng thu ngân `/staff/:token`.
- Phát Webhook đích chuẩn **SePay 12 trường** / JSON tuỳ biến với lịch retry đồng bộ Cron `*/5 * * * *` (`0s → 5m → 10m → 15m → 30m → 1h → 2h → 4h`) và thông báo tức thì qua **Telegram Bot**.
- **Quản lý Tài sản & Tài chính cá nhân** (Web & Telegram): Tổng quan Tài sản ròng, Ví tiền & chuyển ví, Sổ tiết kiệm (tính lãi, cảnh báo đáo hạn, AI quét ảnh mở sổ & màn xác nhận tất toán), Thẻ tín dụng (hạn mức, sao kê, trả góp, hoàn tiền & nhắc hạn tự động), Sổ Vay/Nợ và Vàng/Bạc/Ngoại tệ (tự động đồng bộ giá, PnL & báo giá Telegram theo lịch).
- **Báo cáo & Biểu đồ đa hạng mục**: Tổng hợp báo cáo trực tiếp bằng SQL (không cắt ngưỡng 200/500 giao dịch), bổ sung `/baocaodaydu` và **3 biểu đồ tròn tài sản** (`Cơ cấu tài sản`, `Công nợ`, `Tài sản vs Nợ`) song song 6 biểu đồ dòng tiền trên cả Web Dashboard và Telegram.
- **Tối ưu trải nghiệm Web & Telegram**: Đồng bộ menu nhanh Telegram **16 nút** (thêm `/tk` / `bank_accounts`), màn xem chi tiết sổ tiết kiệm gọn nhẹ không tải ảnh base64, bố cục inline tối đa 3 nút/hàng cho điện thoại, bỏ mã `#ID` thô trên danh sách/nút bấm ở cả Web và Telegram, và chuyển toàn bộ danh sách kéo thả sắp xếp (Sidebar, bố cục Tổng quan, Menu nhanh Telegram, danh sách mã Vàng/Bạc/Ngoại tệ) sang `useSmoothListDrag` (rAF-throttled).
- **Open API v1** (`/docs`, `/api/v1/openapi.json`, `/openapi.json`) + **MCP Server (OAuth 2.1 + PKCE + MCP Apps UI widgets)** và sao lưu tự động (JSON / SQL / mã hoá AES-GCM lên R2/S3).

### Bảo mật & Ổn định
- Sinh mật khẩu quản trị khởi tạo (`PBKDF2-SHA256`) lúc build (in 1 lần trong Cloudflare Build Log), loại bỏ hoàn toàn việc trả mật khẩu qua API công khai.
- Bắt buộc TOTP MFA trên cả luồng đăng nhập OAuth MCP và Google, chống brute-force OTP, hỗ trợ Passkey (WebAuthn), và yêu cầu xác thực lại (`X-Current-Password`) khi khôi phục backup chứa thông tin đăng nhập.
- Củng cố bảo mật bổ sung: chống replay OAuth/TOTP (`consumeSingleUseGuard`), bắt buộc kiểm tra cùng nguồn ở biên Cloudflare (`cf-ray`), từ chối session admin thiếu `jti`, phân quyền Telegram nhóm chỉ theo `from.id`, siết regex `cfg:ccremind`, giới hạn UTF-8 64 byte cho callback `tx:togglereport`, và giới hạn phản hồi 2 MB khi đồng bộ giá vàng/bạc.
- Khôi phục backup nguyên tử trong `db.batch()`, bổ sung whitelist nguồn thông báo tin cậy (`trusted_notification_sources`, tuỳ chọn bật) và chặn mặc định nhóm công cụ MCP thay đổi luồng tiền.
- Tối ưu D1 cho gói Cloudflare Free (bảng tổng hợp `tx_global_stats` & `account_balance_snapshots` cập nhật bằng trigger, đồng bộ giao diện trang lỗi với hệ thống theme).

### Tài liệu
- Bổ sung [docs/HUONG_DAN_TELEGRAM.md](docs/HUONG_DAN_TELEGRAM.md) hướng dẫn đầy đủ Bot Telegram, menu 16 nút, báo cáo/biểu đồ và xử lý sự cố.
- Cập nhật `README.md` và `docs/HUONG_DAN_EMAIL_ROUTING.md` đồng bộ với tên kho `trunghieuth10/pay-personal`, cấu hình `workers_dev: false` / `preview_urls: false` và giữ ghi nhận dự án gốc `ptn1411/pay-personal`.
