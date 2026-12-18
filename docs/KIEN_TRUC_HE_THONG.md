# Kiến trúc hệ thống Finmark

Finmark được thiết kế theo mô hình **serverless-first** chạy trọn gói trên Cloudflare Edge, tối ưu cho chi phí thấp (tương thích gói Free), độ trễ thấp và khả năng tự chủ hoàn toàn dữ liệu tài chính cá nhân.

## 1. Sơ đồ kiến trúc tổng thể

```mermaid
flowchart TB
  subgraph Sources["Nguồn dữ liệu đầu vào"]
    Email["Email ngân hàng (Email Routing)"]
    Mobile["iOS Shortcut / MacroDroid"]
    HookIn["Inbound Webhook / Parser API"]
    Manual["Nhập tay (Web / Telegram Bot)"]
  end

  subgraph Edge["Cloudflare Worker (src/worker/index.ts)"]
    Router["API Router & Auth Guard"]
    Pipeline["Ingest Pipeline (pipeline.ts)"]
    Parser["Rule Parser + Workers AI (ai-classifier.ts)"]
    Maint["Backup & Maintenance (db-maintenance.ts)"]
    Dispatch["Dispatcher (Webhook / Telegram / Web Push)"]
    Realtime["Realtime Hub (realtime.ts)"]
    MCP["MCP & OAuth Server (mcp.ts / oauth.ts)"]
    OpenAPI["Open API v1 (open-api.ts)"]
  end

  subgraph Storage["Lưu trữ & Nền tảng"]
    D1["Cloudflare D1 (SQLite — 31 bảng)"]
    R2["R2 / S3 Backup (r2-auto.ts / s3-backup.ts)"]
    AI["Workers AI / Vision (vision.ts)"]
  end

  subgraph Clients["Giao diện & Kênh tiêu thụ"]
    SPA["React 18 SPA (src/client/views/*)"]
    Checkout["Public Checkout / QR Display"]
    TG["Telegram Bot"]
    Ext["Hệ thống ngoài (SePay-compatible Webhook / MCP)"]
  end

  Email --> Pipeline
  Mobile --> Pipeline
  HookIn --> Pipeline
  Manual --> Router
  Router --> Pipeline
  Pipeline --> Parser
  Parser --> AI
  Pipeline --> D1
  Pipeline --> Dispatch
  Router --> D1
  Router --> Maint
  Maint --> R2
  Dispatch --> Realtime
  Dispatch --> TG
  Dispatch --> Ext
  Realtime --> SPA
  SPA --> Router
  Checkout --> Router
  MCP --> D1
  OpenAPI --> D1
```

## 2. Cấu trúc mã nguồn

| Thư mục | Vai trò |
| --- | --- |
| `src/worker/` | Toàn bộ backend Worker: HTTP API, Email Routing, Telegram Bot, pipeline chống trùng, parser, bảo mật, dispatcher, MCP, Open API, sao lưu |
| `src/client/views/` | 26 màn hình React 18 SPA: Tổng quan (`DashboardView`), Sổ giao dịch (`TransactionsView`), Tài chính (`FinanceHubView`), Ví (`WalletsView`), Tiết kiệm (`SavingsBooksView`), Thẻ tín dụng (`CreditCardsView`), Vay/Nợ (`DebtsView`), Vàng/Bạc/Ngoại tệ (`PreciousAssetsView`), Link thanh toán (`PaymentLinksView`), Hộp thư (`MailboxView`), Webhook (`WebhooksView`), MCP (`McpControlView`), Cài đặt (`SettingsView`)... |
| `src/client/components/` | Các thành phần dùng chung như `TransactionDetailDrawer`, `QuickGuideModal`, `Toast`, biểu đồ & modal |
| `src/shared/` | Kiểu dữ liệu TypeScript (`types.ts`), danh mục ngân hàng Việt Nam (`banks.ts`), sinh mã VietQR (`vietqr.ts`), đọc số tiền tiếng Việt (`vn-speech.ts`), định dạng backup/reset (`sql-backup.ts`, `reset-data.ts`) |
| `migrations/` | 20 file SQL migration (`0001_init.sql` → `0020_credit_card_installment_details.sql`) |

## 3. Mô hình dữ liệu D1 (31 bảng)

Dữ liệu được tổ chức thành 6 cụm nghiệp vụ chính trong Cloudflare D1 (SQLite):

- **Sổ giao dịch & Thu thập:** `transactions`, `tx_global_stats`, `inbound_events`, `transaction_tags`, `transaction_tag_links`, `account_balance_snapshots`.
- **Tài khoản, Ví & Tiết kiệm:** `bank_accounts`, `wallets`, `wallet_transfers`, `savings_books`.
- **Thẻ tín dụng & Trả góp:** `credit_card_installments`, `credit_card_installment_payments`.
- **Vay/Nợ & Tài sản giá trị:** `debts`, `debt_payments`, `precious_holdings`, `precious_quotes`, `precious_price_sources`.
- **Thu tiền & Tích hợp:** `payment_links`, `telegram_qr_sessions`, `webhooks`, `webhook_deliveries`, `api_keys`, `push_subscriptions`.
- **Xác thực, MCP & Cấu hình:** `settings`, `admin_sessions`, `admin_passkeys`, `passkey_challenges`, `auth_rate_limits`, `mcp_oauth_clients`, `mcp_oauth_codes`, `mcp_oauth_tokens`.

### Cơ chế nâng cấp schema tự động
`ensureSchema()` trong `src/worker/db.ts` kiểm soát phiên bản qua `SCHEMA_BOOTSTRAP_VERSION` (hiện tại `2026-12-18-v3`). Khi deploy phiên bản mới có bảng hoặc cột mới, Worker tự tạo bảng / `ALTER TABLE` an toàn ngay lần truy cập đầu tiên.

## 4. Kiến trúc bảo mật

- **Mật khẩu & Phiên đăng nhập:** Mật khẩu quản trị khởi tạo băm `PBKDF2-SHA256` ở bước build (`scripts/gen-bootstrap-password.mjs`). Session bắt buộc có `jti` và kiểm tra cùng nguồn ở biên Cloudflare (`cf-ray`).
- **MFA & Passkey:** Hỗ trợ **TOTP 6 số** (chống replay theo `step` qua `consumeSingleUseGuard`), **mã khôi phục 1 lần** tiêu thụ nguyên tử bằng `consumeMfaRecoveryCodeAtomic` (ghi guard + xóa hash khỏi `settings` trong cùng `db.batch()`), và **Passkey (WebAuthn)** qua `@simplewebauthn/server`.
- **Rate limit & Quyền hạn:** Giới hạn số lần thử qua `auth_rate_limits`; phân quyền nhóm Telegram chỉ dựa theo `from.id`; xác thực lại bằng `X-Current-Password` khi khôi phục backup chứa bí mật.
- **Bảo vệ tích hợp ngoài:** API Key cho Open API v1, OAuth 2.0 cho MCP, chặn mặc định nhóm công cụ MCP thay đổi dòng tiền, giới hạn kích thước phản hồi 2 MB khi đồng bộ giá vàng/bạc.

## 5. Giới hạn kỹ thuật cần lưu ý

- **Sao lưu & Khôi phục D1:** Khi tổng số câu lệnh SQL `<= 1.000`, `restoreFullBackup()` chạy nguyên tử trong một `db.batch()` duy nhất. Với bản sao lưu lớn hơn (`> 1.000` câu lệnh), hệ thống chia lô 100 câu lệnh `INSERT` do giới hạn kích thước batch của D1 và trả cờ `non_atomic_chunked: true`.
- **Tính dư nợ thẻ tín dụng:** `listCreditCardSummaries()` quét theo hậu tố 4 số cuối thẻ (hoặc từ khóa thẻ) với ngưỡng tối đa `5.000` giao dịch và không giới hạn 95 ngày hay 1.000 dòng chi tiết kỳ trả góp.
