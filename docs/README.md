# Tài liệu nghiệp vụ & kiến trúc Finmark

**Finmark** (`pay-personal` v1.0.0) là cổng thanh toán cá nhân và hệ thống quản lý tài chính đa kênh chạy hoàn toàn trên hạ tầng **Cloudflare Workers**, **D1 (SQLite)**, **R2**, **Workers AI** và giao diện **React 18 SPA**.

## Mục lục tài liệu

| Tài liệu | Nội dung chính | Đối tượng đọc |
| --- | --- | --- |
| [KIEN_TRUC_HE_THONG.md](./KIEN_TRUC_HE_THONG.md) | Kiến trúc tổng thể, thành phần Cloudflare, cấu trúc mã nguồn, 31 bảng dữ liệu D1, bảo mật & giới hạn kỹ thuật | Kỹ sư backend, DevOps, người tự triển khai |
| [NGHIEP_VU_VA_TINH_NANG.md](./NGHIEP_VU_VA_TINH_NANG.md) | Mô tả chi tiết các phân hệ nghiệp vụ: giao dịch, ví, tiết kiệm, thẻ tín dụng & trả góp, vay/nợ, vàng/bạc/ngoại tệ, VietQR, payment link, Telegram, Open API & MCP | Chủ sở hữu hệ thống, người dùng cuối, BA |
| [LUONG_XU_LY_VA_FLOW.md](./LUONG_XU_LY_VA_FLOW.md) | Sơ đồ Mermaid chi tiết các luồng xử lý cốt lõi: ingest & chống trùng, thanh toán đơn hàng, thẻ tín dụng & trả góp, xóa đồng nhất, xác thực MFA/Passkey, backup/restore | Kỹ sư phát triển, kiểm thử, audit bảo mật |
| [HUONG_DAN_EMAIL_ROUTING.md](./HUONG_DAN_EMAIL_ROUTING.md) | Thiết lập Cloudflare Email Routing nhận email biến động ngân hàng tự động | Người tự triển khai |
| [HUONG_DAN_TELEGRAM.md](./HUONG_DAN_TELEGRAM.md) | Thiết lập Telegram Bot, cảnh báo biến động và điều khiển nhanh | Người tự triển khai |

## Nhóm phân hệ chính

1. **Thu thập & Chuẩn hóa biến động**: Email Routing, Webhook, iOS Shortcut, MacroDroid, Parser đa ngân hàng + Workers AI fallback.
2. **Sổ giao dịch & Đối soát**: Lọc đa tiêu chí, gắn thẻ phân loại (`transaction_tags`), ẩn/hiện báo cáo thu chi, sửa/xóa đồng nhất đa kênh (`Web`, `Bulk API`, `Telegram`), in bill và đọc số tiền (TTS).
3. **Tài chính cá nhân (`FinanceHub`)**: Tài khoản ngân hàng, Ví tiền (`wallets`) & điều chuyển nội bộ, Sổ tiết kiệm (`savings_books`), Thẻ tín dụng & Trả góp (`credit_card_installments` + `credit_card_installment_payments`), Sổ vay/nợ (`debts` + `debt_payments`).
4. **Tài sản giá trị (`PreciousAssets`)**: Theo dõi vàng, bạc, ngoại tệ và giá thế giới; tự động đồng bộ nguồn giá và tính lãi/lỗ.
5. **Thu tiền & Tích hợp**: VietQR động, QR tại quầy, Link thanh toán công khai (`payment_links`), Webhook outbound tương thích SePay, Open API (API Keys) và MCP server (hỗ trợ OAuth).
6. **Bảo mật & Vận hành**: Đăng nhập PBKDF2-SHA256, TOTP MFA kèm mã khôi phục tiêu thụ nguyên tử, Passkey (WebAuthn), phân quyền nhân viên (`StaffPortal`), sao lưu/khôi phục SQL & R2/S3.
