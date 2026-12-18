# Finmark

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/trunghieuth10/pay-personal)
[![CI](https://github.com/trunghieuth10/pay-personal/actions/workflows/ci.yml/badge.svg)](https://github.com/trunghieuth10/pay-personal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> Nền tảng **quản lý tài chính cá nhân**, đối soát biến động số dư, tạo mã **VietQR NAPAS 247**, nhận thông báo đa kênh và phát **Webhook chuẩn SePay** chạy trọn gói trên **1 Cloudflare Worker + 1 D1 SQLite + React Admin UI** — không cần VPS, PostgreSQL, Redis hay mail server riêng.

[Chạy thử](#chạy-thử-trên-máy-cá-nhân-local-development) · [Hướng dẫn Telegram Bot](docs/HUONG_DAN_TELEGRAM.md) · [Hướng dẫn Email Routing](docs/HUONG_DAN_EMAIL_ROUTING.md) · [Triển khai Cloudflare](#triển-khai-lên-cloudflare-production--gói-free) · [Tài liệu API (`/docs`)](#tài-liệu-api)

---

## Tính năng nổi bật

- **Nhận biến động qua Cloudflare Email Routing (`email()`)**
  - Giải mã MIME trực tiếp bằng `postal-mime`, kiểm tra chống giả mạo SPF/DKIM/DMARC theo header biên (`Authentication-Results`) của Cloudflare.
  - Bóc tách chuyên sâu HTML/text cho **Cake by VPBank, ACB, Timo** cùng bộ nhận diện hơn **40 ngân hàng Việt Nam** (Vietcombank, MBBank, Techcombank, BIDV, TPBank, VPBank, VietinBank, Sacombank, VIB, MSB, HDBank, Agribank...).
  - Tự động bắt thư **xác nhận chuyển tiếp Gmail** (`forwarding-noreply@google.com`) và hiển thị mã + link xác nhận chính chủ của Google ngay trên trang Tổng quan.
  - **Hộp thư đến**: đọc lại nội dung email đã gửi vào (ngân hàng, xác nhận Gmail, thư bị chặn giả mạo hoặc nằm ngoài whitelist), gồm người gửi, người nhận, tiêu đề và thân thư.
- **Nhận biến động qua HTTP Webhook (`POST /api/ingest/webhook` & `/api/ingest/email`)**
  - Xác thực bằng `X-Api-Key` (so sánh thời gian hằng) hoặc chữ ký `X-Webhook-Signature` / `X-SePay-Signature` (`HMAC-SHA256`).
  - Hỗ trợ **Phím tắt iPhone** (`Form` / `text/plain`), **Android MacroDroid** (`application/x-www-form-urlencoded`), **SePay 12 trường**, **Nested JSON** và **Custom JSON**.
  - Tự động tách chuỗi gộp nhiều thông báo ngân hàng và chống trùng khi quét lại màn hình.
- **Chống trùng 2 lớp & Tách mã đơn hàng thông minh**
  - Lớp 1: Khoá duy nhất `(channel, external_event_id)` trên bảng `inbound_events`.
  - Lớp 2: Cửa sổ chống trùng 10 phút theo `(bank_code, transaction_type, amount, order_id)`.
- **Phát Webhook đích (Outbound) & Tự động thử lại qua Cron (`scheduled()`)**
  - Tương thích **1:1 chuẩn SePay 12 trường** (kèm chữ ký `X-SePay-Signature` + `X-SePay-Timestamp`), JSON chuẩn, hoặc **Custom JSON Template** (Discord, Slack, Lark, n8n...).
  - Bộ lọc linh hoạt theo chiều tiền (`credit`/`debit`/`both`), ngân hàng, số tài khoản (hỗ trợ cả STK che dạng `xxxx4567890`), số tiền tối thiểu và tiền tố mã đơn (`DH`, `ORD`, `PAY`, `TT`...).
  - Tự động thử lại tối đa 8 lần theo lịch tăng dần qua Durable Object Alarm & Cron Trigger `*/5 * * * *`.
  - Tích hợp gửi thông báo biến động tức thì qua **Telegram Bot**.
- **Nhận diện thông minh bằng Cloudflare Workers AI (Fallback)**
  - Tự động dùng model trên Cloudflare Workers AI (có bật/tắt & chọn model trong **Cài đặt**) để lọc bỏ tin nhắc hoá đơn, quảng cáo hoặc giải mã thông báo từ app mới mà bộ lọc Regex không chắc chắn.
- **Realtime WebSocket (Durable Objects) & Loa đọc tiền về**
  - Sử dụng Cloudflare **Durable Object (`RealtimeHub`)** phát sự kiện giao dịch tức thì xuống trình duyệt, kêu chuông **Ting Ting** và đọc to số tiền bằng tiếng Việt.
- **Màn hình QR Quầy & In Bill / Hoá đơn (K58/K80/A5) & Hộp thư đến**
  - Hiển thị mã VietQR cỡ lớn tuỳ chỉnh nội dung chuyển khoản cho khách quét (hỗ trợ toàn màn hình, tự báo xanh khi tiền về), in phiếu xác nhận / hoá đơn bán hàng kèm QR, **Hộp thư đến** đọc lại email gốc, Tổng quan dòng tiền & biểu đồ 7 ngày, Lịch sử giao dịch + Xuất CSV chống Formula Injection, Dán thử & nạp file `.eml` trực tiếp, Live Test Webhook, Trình tạo thẻ **VietQR EMVCo NAPAS 247** cục bộ, và trang Cài đặt bảo mật.
- **Quản lý Tài sản & Tài chính cá nhân (Web & Telegram)**
  - **Tổng quan Tài sản ròng**: hợp nhất số dư Tài khoản ngân hàng, Ví tiền, Sổ tiết kiệm, Vàng/Bạc/Ngoại tệ, Vay/Nợ và Dư nợ Thẻ tín dụng.
  - **Ví tiền & Ví điện tử**: theo dõi tiền mặt, ví ĐT, quỹ riêng và chuyển tiền giữa các ví.
  - **Sổ tiết kiệm**: quản lý gốc, lãi suất, trả lãi đầu kỳ / hàng tháng / cuối kỳ, cảnh báo đáo hạn, AI quét ảnh mở sổ & tất toán có màn xác nhận chi tiết.
  - **Thẻ tín dụng**: hạn mức, sao kê đã chốt / chưa chốt, trả góp, hoàn tiền ước tính và nhắc hạn tự động qua Telegram.
  - **Sổ Vay / Nợ & Vàng / Bạc / Ngoại tệ**: theo dõi phải thu/phải trả, lịch sử thanh toán, giá thị trường tự động, lãi/lỗ (PnL) và bản tin báo giá Telegram theo lịch.
  - **Báo cáo & Biểu đồ đa hạng mục**: báo cáo tổng hợp trực tiếp bằng SQL (không cắt ở ngưỡng 200/500 GD), kèm **3 biểu đồ tròn tài sản** (`Cơ cấu tài sản`, `Công nợ`, `Tài sản vs Nợ`) và **6 biểu đồ dòng tiền** (theo thẻ, ngân hàng, ví, nguồn nhận, thu/chi, cột ngày/tháng).
  - **Tùy biến giao diện kéo thả mượt (60fps)**: kéo thả đồng bộ đa thiết bị trên D1 cho Sidebar, bố cục Tổng quan, Menu nhanh Telegram (**16 nút**) và danh sách mã Vàng/Bạc/Ngoại tệ.
- **Tối ưu & Bảo vệ biên Cloudflare**
  - Bật sẵn **Smart Placement**, **Workers Observability** (`invocation_logs` & `traces`), khoá URL mặc định (`workers_dev: false`, `preview_urls: false` — chỉ dùng custom domain).
  - Hỗ trợ **Cloudflare Access** (Zero Trust JWT `CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD`) và **Cloudflare Turnstile** (`TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`).

---

## Kiến trúc & Bảo mật

```text
[Gmail / Bank Email] ──► Cloudflare Email Routing ──►┐
                                                     ├──► Finmark Worker ──► Cloudflare D1 (SQLite)
[iPhone / MacroDroid / API] ──► POST /api/ingest/* ──┘          │
                                                                ├──► Outbound Webhooks (SePay / JSON / Discord)
                                                                ├──► Telegram Bot Alert
                                                                └──► React Admin UI (Workers Static Assets)
```

Các lớp bảo vệ mặc định:
- Phiên quản trị dùng **HttpOnly + SameSite=Lax + Secure** cookie ký `HMAC-SHA256`, kèm kiểm tra cùng nguồn (anti-CSRF) và giới hạn tốc độ đăng nhập chống brute-force trong D1 (`auth_rate_limits`).
- Chống giả mạo email (xác thực header `Authentication-Results` ngoài cùng từ edge MTA + whitelist người gửi ngân hàng).
- Chống SSRF cho Webhook đích (bắt buộc HTTPS ở production, chặn loopback, RFC 1918, CGNAT `100.64.0.0/10`, link-local, IPv4-mapped/compatible IPv6, NAT64 `64:ff9b::`, và chặn HTTP redirect).
- Bảo vệ header đầy đủ (`Content-Security-Policy` kèm SHA-256 hash cho trang lỗi, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`) và chống CSV Formula Injection khi xuất bảng kê.
- Mật khẩu quản trị khởi tạo được băm `PBKDF2-SHA256` ngay lúc build (in 1 lần trong Cloudflare Build Log, API công khai không bao giờ trả mật khẩu rõ), hỗ trợ **TOTP MFA**, **Passkey (WebAuthn)** và bắt buộc xác thực lại (`X-Current-Password`) khi khôi phục backup chứa thông tin đăng nhập.
- Bảo vệ OAuth/TOTP chống replay (`consumeSingleUseGuard`), bắt buộc kiểm tra cùng nguồn ở biên Cloudflare (`cf-ray`), từ chối session admin thiếu `jti`, phân quyền Telegram nhóm chỉ theo `from.id` và giới hạn kích thước phản hồi (2 MB) khi đồng bộ giá vàng/bạc.
- Khôi phục backup nguyên tử qua `db.batch()` với bản sao lưu `<= 1.000` câu lệnh SQL (bản sao lưu lớn hơn sẽ chạy theo từng lô 100 câu lệnh do giới hạn batch của D1), hỗ trợ danh sách nguồn thông báo tin cậy (`trusted_notification_sources`, tuỳ chọn bật) cho kênh điện thoại/webhook, và chặn mặc định nhóm công cụ MCP thay đổi luồng tiền.

---

## Yêu cầu hệ thống

- [Node.js](https://nodejs.org/) >= 22
- [pnpm](https://pnpm.io/) >= 10
- Tài khoản [Cloudflare](https://dash.cloudflare.com/) (gói **Free** đủ để vận hành)

---

## Chạy thử trên máy cá nhân (Local Development)

```bash
# 1. Cài đặt gói phụ thuộc
pnpm install

# 2. Tạo file biến môi trường local từ file mẫu và đổi mật khẩu quản trị
cp .dev.vars.example .dev.vars

# 3. Khởi tạo cơ sở dữ liệu D1 local
pnpm run db:migrate:local

# 4. Biên dịch giao diện React Admin UI
pnpm run build

# 5. Khởi chạy Worker + D1 + Admin UI tại http://127.0.0.1:8787
pnpm run dev:worker
```

> **Lưu ý:** File `.dev.vars` đã được đưa vào `.gitignore` — tuyệt đối không commit mật khẩu hoặc khoá thật lên Git.

Chạy kiểm tra kiểu và bộ test tự động:

```bash
pnpm run typecheck
pnpm test
```

---

## Triển khai lên Cloudflare (Production — Gói Free)

### Cách 1: Triển khai 1 chạm (Khuyên dùng)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/trunghieuth10/pay-personal)

1. Bấm nút **Deploy to Cloudflare** ở trên và đăng nhập tài khoản GitHub + Cloudflare của bạn.
2. Cloudflare sẽ tự động:
   - Clone kho mã nguồn này về GitHub cá nhân của bạn.
   - Tự khởi tạo cơ sở dữ liệu **Cloudflare D1** (`finmark-db`) và gắn vào binding `DB`.
   - Build giao diện React Admin UI và deploy Worker kèm Cron Trigger `*/5 * * * *`.
3. Khi triển khai 1 chạm qua **Deploy to Cloudflare**, bạn **không cần điền biến secret nào**. Lúc Cloudflare build bản đầu tiên, mật khẩu quản trị khởi tạo (`pp_init_...`) được in 1 lần trong **Cloudflare Workers Build Log** (và chỉ lưu PBKDF2 hash vào D1; API công khai không bao giờ trả mật khẩu). Nếu tự deploy bằng CLI (`pnpm run deploy`), hãy tạo D1 trước bằng `wrangler d1 create finmark-db`, điền `database_id` vào `wrangler.jsonc`, và đặt `wrangler secret put ADMIN_PASSWORD` (hoặc xem `wrangler tail` / bảng `settings` trong D1). Khóa nhận webhook (`ingest_api_key`) cũng được tạo trong D1 khi chưa có `INGEST_SECRET` (lưu ý: sau lần khởi tạo đầu tiên, D1 là nguồn sự thật duy nhất — đổi `INGEST_SECRET` trong env sẽ không tự ghi đè khoá đã lưu trong D1, và `/api/system/diagnostics` sẽ báo `ingest_secret_mismatch` nếu hai giá trị lệch nhau). Khi muốn mật khẩu riêng, vào **Cloudflare Dashboard → Workers & Pages → `finmark` → Settings → Variables and Secrets** và thêm **`ADMIN_PASSWORD`**.

---

### Cách cập nhật phiên bản mới 1 chạm (Dành cho người dùng Fork / Deploy GitHub)

Khi kho gốc `trunghieuth10/pay-personal` phát hành phiên bản mới trên GitHub Releases, bạn có thể đồng bộ code về kho cá nhân bằng 1 lần bấm để **Cloudflare Workers Builds** tự build và deploy bản mới.

> **An toàn dữ liệu 100%:** Toàn bộ giao dịch, tài khoản ngân hàng, link thanh toán, cấu hình, mật khẩu và khoá MCP nằm trên **Cloudflare D1 (`finmark-db`)**. Khi cập nhật code mới, hàm `ensureSchema()` tự nâng cấp các bảng/cột còn thiếu mà **không làm mất dữ liệu cũ**.

#### A. Khuyên dùng cho người cài mới: Fork về GitHub để có nút `Sync fork` 1 chạm

Nếu muốn mỗi lần có bản mới chỉ cần **1 bấm trên GitHub** là Cloudflare tự động cập nhật:

1. Ở góc phải trên cùng của trang GitHub repo gốc [trunghieuth10/pay-personal](https://github.com/trunghieuth10/pay-personal), bấm nút **Fork** → **Create fork** để đưa repo về GitHub của bạn (`https://github.com/<ten-cua-ban>/finmark`).
2. Vào **Cloudflare Dashboard → Workers & Pages → Create application → Import a repository** → chọn kho `finmark` vừa Fork (nhánh `prod`).
3. Trong mục **Bindings**, đảm bảo đã gắn D1 database `finmark-db` vào biến **`DB`** (Cloudflare đọc sẵn từ [wrangler.jsonc](wrangler.jsonc)) → bấm **Deploy**.

**Mỗi khi có phiên bản mới trên GitHub:**
1. Mở kho `finmark` trên GitHub của bạn (`https://github.com/<ten-cua-ban>/finmark`).
2. Ngay phía trên danh sách file, bấm **Sync fork** → chọn **Update branch**.
3. Đợi ~1 phút để **Cloudflare Workers Builds** tự build & deploy bản mới lên Worker của bạn (F5 lại trang Web là thấy số phiên bản mới).

#### B. Nếu trước đây bạn bấm nút *Deploy to Cloudflare* (Repo dạng Clone không có nút `Sync fork`)

Nút *Deploy to Cloudflare* mặc định tạo repo rời (Clone) nên GitHub không hiện nút *Sync fork*. Project đã kèm sẵn workflow **Sync Upstream** để bạn cập nhật chỉ bằng **1 lần bấm**:

1. Mở kho `finmark` trên GitHub của bạn → chọn tab **Actions** → chọn workflow **Sync Upstream (Cập nhật bản mới)** ở cột trái.
2. Bấm **Run workflow** → giữ nguyên `trunghieuth10/pay-personal` → bấm **Run workflow**.
3. Workflow tự kéo code mới nhất từ `trunghieuth10/pay-personal` gộp vào nhánh `prod` của bạn, kích hoạt Cloudflare tự build & lên bản mới. *(Lưu ý: nếu bạn đã chỉnh trực tiếp file cốt lõi, hãy ưu tiên Fork mới hoặc chọn giữ file tuỳ chỉnh trước khi merge.)*

#### C. Nếu bạn cập nhật bằng máy tính (Git + Wrangler CLI)

```bash
git pull https://github.com/trunghieuth10/pay-personal.git prod
pnpm install
pnpm run deploy
```

#### D. Dành cho chủ dự án khi phát hành bản mới

- Tăng `"version"` trong [package.json](package.json) và `APP_VERSION` trong [src/shared/version.ts](src/shared/version.ts) rồi `git push` lên nhánh `prod`.
- GitHub Action [`.github/workflows/release.yml`](.github/workflows/release.yml) sẽ tự chạy `typecheck`, `pnpm test`, `pnpm run build` và tạo **GitHub Release (`vX.Y.Z`)** kèm Release Notes tự động.

---

### Cách 2: Triển khai thủ công bằng Wrangler CLI

#### Bước 1: Tạo cơ sở dữ liệu Cloudflare D1

```bash
pnpm exec wrangler login
pnpm exec wrangler d1 create finmark-db
```

Ghi `database_id` vừa tạo vào mục `d1_databases` trong [wrangler.jsonc](wrangler.jsonc) (nếu muốn ghim cố định ID), sau đó áp dụng migration lên D1 remote:

```bash
pnpm run db:migrate:remote
```

#### Bước 2: Mật khẩu quản trị

Khuyên dùng đặt mật khẩu quản trị ngay khi deploy bằng CLI (nếu bỏ qua, Worker sẽ tự sinh mật khẩu vào D1 `settings.key = 'generated_admin_password'` và ghi hướng dẫn ra Workers Logs / `wrangler tail` — không bao giờ trả mật khẩu qua API công khai):

```bash
pnpm exec wrangler secret put ADMIN_PASSWORD
# (Tuỳ chọn) Đặt khoá ký phiên đăng nhập riêng biệt:
pnpm exec wrangler secret put SESSION_SECRET
```

#### Bước 3: Build & Deploy

```bash
pnpm run deploy
```

---

### Khôi phục / Đổi mật khẩu quản trị khi quên mật khẩu cũ

Finmark lưu xác thực hoàn toàn trên tài khoản Cloudflare của bạn (không gửi mật khẩu qua máy chủ trung gian). Khi quên mật khẩu hiện tại, bạn có thể khôi phục hoặc đặt lại bằng 1 trong 4 cách sau:

1. **Cách 1 — Đặt lại bằng Wrangler CLI (nhanh nhất, ghi đè mọi mật khẩu cũ):**

   ```bash
   pnpm exec wrangler secret put ADMIN_PASSWORD --name finmark
   ```

   *(Nếu muốn mở khoá lại tính năng đổi mật khẩu trực tiếp trên giao diện Web sau khi đăng nhập, xoá secret bằng lệnh: `pnpm exec wrangler secret delete ADMIN_PASSWORD --name finmark`.)*

2. **Cách 2 — Đặt lại trên Cloudflare Dashboard (không cần máy tính):**
   - Mở **Cloudflare Dashboard → Workers & Pages → `finmark` → Settings → Variables and Secrets → Add**.
   - Chọn **Secret**, đặt tên biến `ADMIN_PASSWORD`, nhập mật khẩu mới → bấm **Deploy**.

3. **Cách 3 — Reset trong Cloudflare D1 Console (giữ chế độ đổi mật khẩu PBKDF2 trên Web):**
   - Mở **Cloudflare Dashboard → Storage & Databases → D1 SQL Database → `finmark-db` → Console** và chạy câu lệnh SQL sau (đặt mật khẩu tạm là `MatKhauTam_2026!`):

   ```sql
   DELETE FROM settings WHERE key = 'admin_password_hash';
   INSERT OR REPLACE INTO settings (key, value, updated_at)
   VALUES
     ('generated_admin_password', 'MatKhauTam_2026!', datetime('now')),
     ('generated_admin_password_claimed', 'true', datetime('now'));
   ```

   - Đăng nhập bằng `MatKhauTam_2026!`, sau đó mở **Cài đặt cửa hàng** để đổi sang mật khẩu chính thức (hệ thống tự băm `PBKDF2-SHA256` và xoá mật khẩu tạm).

4. **Cách 4 — Đăng nhập Google hoặc máy Local (`pnpm dev`):**
   - Nếu đã bật **Đăng nhập bằng Google** và thêm email quản trị vào danh sách cho phép, hãy đăng nhập trực tiếp bằng nút Google trên màn hình đăng nhập.
   - Nếu đang chạy cục bộ (`pnpm dev`), mở file `.dev.vars` ở thư mục gốc dự án để xem hoặc sửa `ADMIN_PASSWORD`.

---

### Bước 4: Nối Cloudflare Email Routing vào Worker (tuỳ chọn)

1. Mở **Cloudflare Dashboard** → chọn tên miền của bạn → **Email** → **Email Routing**.
2. Bật Email Routing nếu chưa bật.
3. Vào **Routing Rules** → **Create address**:
   - Custom address: `pay@tenmien-cua-ban.com`
   - Action: **Send to a Worker** → chọn `finmark`.
4. Trong **Gmail Settings → Forwarding and POP/IMAP → Add a forwarding address**, nhập `pay@tenmien-cua-ban.com`, rồi mở trang **Tổng quan** của `finmark` để lấy mã/link xác nhận Google.

---

## Tài liệu API

Trên tên miền đang chạy Finmark, bạn có thể mở:
- `/docs` — Tài liệu API tương tác.
- `/api/v1/openapi.json` — Đặc tả OpenAPI REST v1.
- `/openapi.json` — Đặc tả dành riêng cho GPT Actions.

---

## Cấu trúc thư mục

```text
finmark/
├── docs/                    # Tài liệu hướng dẫn (Email Routing, Telegram Bot, ...)
├── migrations/              # D1 SQLite schema migrations
├── plugins/finmark/         # Plugin & Skill MCP cho trợ lý AI
├── scripts/                 # Script build bootstrap, MCP stdio bridge & Email Routing
├── src/
│   ├── client/              # React 18 + Vite Admin UI
│   │   ├── components/      # Toast, CopyChip, TelegramMenuCustomizer, SidebarManagerPanel, ...
│   │   ├── hooks/           # useSmoothListDrag (kéo thả Pointer Events 60fps)
│   │   └── views/           # Dashboard, FinanceHub, Wallets, Savings, CreditCards, Debts, Precious, ...
│   ├── shared/              # Types, report-charts, telegram-menu, danh mục 40+ NH VN, VietQR
│   └── worker/              # Cloudflare Worker API, D1 repo, parser, pipeline, dispatcher
├── test/                    # Vitest unit & integration tests + anonymized .eml fixtures
├── wrangler.jsonc           # Cấu hình Cloudflare Worker, D1 & Cron Trigger
└── .dev.vars.example        # Mẫu biến môi trường phát triển cục bộ
```

---

## Lưu ý pháp lý & Thương hiệu (Dành cho người tự triển khai)

- **Dự án độc lập & không liên kết thương hiệu:** Finmark là phần mềm mã nguồn mở độc lập do người dùng tự triển khai trên tài khoản Cloudflare cá nhân. Dự án không liên kết, không đại diện và không phải sản phẩm chính thức của SePay; tên gọi `SePay` trong các tuỳ chọn webhook / API chỉ phục vụ khả năng tương thích kỹ thuật với các plugin sẵn có.
- **Mô hình tự sử dụng / tự đối soát:** Phần mềm được thiết kế để chủ tài khoản ngân hàng tự đối soát biến động số dư và tạo mã VietQR cho chính mình — **không phải** dịch vụ trung gian thanh toán, thu hộ hay chi hộ cho bên thứ ba. Nếu bạn có ý định cung cấp thành dịch vụ cho nhiều cửa hàng/người bán khác sử dụng chung, hãy tham vấn luật sư về quy định trung gian thanh toán và thương mại điện tử trước khi triển khai.
- **Chuẩn bị tuân thủ khi dùng thu tiền khách hàng tại Việt Nam:**
  1. Vào **Cài đặt cửa hàng** để điền đầy đủ *Tên đơn vị, Mã số thuế / Mã số hộ kinh doanh, Địa chỉ, Số điện thoại, Email tiếp nhận khiếu nại, Ghi chú thuế/phí vận chuyển* và *Chính sách đổi trả / hoàn tiền*. Hệ thống sẽ tự đồng bộ các thông tin này ra chân trang thanh toán công khai (`/pay/:slug`) và trang Chính sách bảo vệ dữ liệu (`/chinh-sach-bao-mat`).
  2. Dữ liệu giao dịch lưu trên **Cloudflare D1** (và các dịch vụ tuỳ chọn như Telegram, Workers AI, API AI bên thứ ba) đặt ở nước ngoài. Nếu vận hành cho hoạt động kinh doanh, hãy tham vấn luật sư về nghĩa vụ lập hồ sơ đánh giá tác động chuyển dữ liệu cá nhân xuyên biên giới theo **Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15** và **Nghị định 356/2025/NĐ-CP**, cũng như nghĩa vụ thông báo nền tảng thương mại điện tử theo **Luật Thương mại điện tử 122/2025/QH15** và **Nghị định 248/2026/NĐ-CP** (nếu dùng làm trang đặt hàng/bán hàng trực tiếp).
  3. Ảnh biên lai K58/K80/A5 do ứng dụng tạo chỉ là phiếu xác nhận thanh toán nội bộ, không thay thế hoá đơn điện tử theo quy định pháp luật về thuế.

---

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE). Phát triển mở rộng từ dự án nguồn mở [`ptn1411/pay-personal`](https://github.com/ptn1411/pay-personal).
