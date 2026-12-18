# Nghiệp vụ & Tính năng Finmark

Tài liệu này mô tả đầy đủ các phân hệ nghiệp vụ đang vận hành trong Finmark (`pay-personal`).

## 1. Thu thập & Chuẩn hóa biến động giao dịch

- **Hộp thư biến động (`MailboxView`, `InboundView`):** Nhận sự kiện từ Email Routing, iOS Shortcut, MacroDroid, Webhook và nhập tay. Mọi sự kiện thô được lưu ở `inbound_events` để đối soát, xử lý lại (`retry`) hoặc phân loại hộp thư/spam.
- **Parser đa ngân hàng & AI fallback (`UniversalParserView`, `src/worker/parser/`, `ai-classifier.ts`):** Phân tích biến động số dư bằng rule parser trước, tự động fallback sang Workers AI / Vision khi gặp định dạng lạ.
- **Chống trùng xuyên kênh (`src/worker/pipeline.ts`):** Tránh ghi trùng khi cùng một giao dịch đến từ nhiều nguồn (ví dụ: thông báo app + email). Hệ thống chỉ coi là trùng xuyên kênh khi cùng ngân hàng, loại giao dịch, số tiền trong cửa sổ thời gian **và** khớp ít nhất một định danh mạnh (`reference_code`, `order_id`, `balance_after` hoặc nội dung trùng nhau từ 8 ký tự trở lên).

## 2. Sổ giao dịch & Quản trị chi tiết

- **Xem & lọc (`TransactionsView`):** Lọc theo hướng tiền (`credit` / `debit`), ngân hàng, khoảng thời gian, thẻ phân loại, từ khóa FTS, trạng thái ẩn/hiện báo cáo thu chi.
- **Chi tiết giao dịch (`TransactionDetailDrawer`):** Sửa thông tin, ghi chú, gắn nhiều thẻ phân loại (`transaction_tags`), ẩn/hiện khỏi báo cáo thu chi (dùng cho chuyển khoản nội bộ, trả dư nợ thẻ), đọc số tiền bằng giọng nói tiếng Việt (TTS), in hóa đơn/bill (`ReceiptPrinterView`).
- **Xóa đồng nhất đa kênh:** Mọi thao tác xóa (Web đơn lẻ, Bulk API, Telegram Bot, xóa sự kiện nguồn) đều gọi chung `deleteTransactionsByIds()`, tự dọn liên kết ở `inbound_events`, `savings_books`, `wallet_transfers`, `debts`, `debt_payments`, `credit_card_installments`, `credit_card_installment_payments`, `transaction_tag_links`, `webhook_deliveries` và tính lại trạng thái `payment_links`.

## 3. Tài chính & Ví (`FinanceHubView`, `WalletsView`)

- **Tài khoản ngân hàng (`bank_accounts`):** Quản lý tài khoản nhận tiền, tạo mã VietQR và theo dõi số dư mới nhất qua `account_balance_snapshots`.
- **Ví tiền (`wallets`):** Quản lý ví điện tử / tiền mặt, theo dõi số dư thực tế theo biến động và lịch sử điều chuyển nội bộ (`wallet_transfers`) gồm giao dịch đi, giao dịch đến và phí.

## 4. Sổ tiết kiệm (`SavingsBooksView`)

- Theo dõi gốc (`principal`), lãi suất (`interest_rate_pct`), kỳ hạn (`term_months`), ngày mở, ngày đáo hạn, chế độ tái tục (`rollover_mode`).
- Liên kết trực tiếp tới giao dịch mở sổ (`linked_open_tx_id`), nhận lãi (`linked_interest_tx_id`) và tất toán (`linked_settle_tx_id`) để tránh tính trùng thu/chi.
- Hỗ trợ nhập/xuất CSV (`src/worker/finance-csv.ts`) và nhận diện ảnh chụp sổ tiết kiệm qua Vision (`vision.ts`).

## 5. Thẻ tín dụng & Trả góp (`CreditCardsView`)

- **Theo dõi sao kê & hạn mức:** Phân tách dư nợ đã chốt (cần thanh toán), chưa chốt (kỳ hiện tại), ngày chốt sao kê, hạn trả và nhắc hẹn qua Telegram.
- **Thanh toán dư nợ không tính trùng chi tiêu:** Từ chi tiết giao dịch chuyển khoản ngân hàng (`debit`), người dùng có thể bấm **Chuyển thành Thanh toán thẻ tín dụng** để giảm dư nợ thẻ và ẩn giao dịch khỏi báo cáo chi tiêu.
- **Quản lý trả góp toàn diện:**
  - Hỗ trợ `interest_rate_pct` (lãi suất theo từng khoản trả góp), `fee_amount` (phí chuyển đổi), `total_payable` (tổng phải trả).
  - Lưu đầy đủ `purchase_date` (ngày mua), `converted_date` (ngày chuyển trả góp), `origin_transaction_id` (giao dịch quẹt gốc) và `refund_transaction_id` (giao dịch hoàn tiền gốc nếu ngân hàng hoàn trước rồi trừ theo tháng).
  - Theo dõi từng kỳ thanh toán qua bảng `credit_card_installment_payments` (`installment_no`, `due_date`, `amount`, `transaction_id`, `status`, `paid_at`, `note`).
  - Trong `TransactionDetailDrawer`, mục **Trả góp thẻ tín dụng** chỉ hiển thị với các giao dịch đã liên kết/được trả bằng thẻ tín dụng (khớp 4 số cuối `account_number` hoặc ID giao dịch đã tham chiếu trên thẻ/khoản trả góp), hỗ trợ **Chuyển sang trả góp**, **Gắn vào kỳ trả góp** (`debit`) và **Gắn hoàn tiền trả góp** (`credit`).
  - Có kiểm soát đồng thời (`paid_months` optimistic locking) và gộp `db.batch()` khi ghi nhận kỳ mới để tránh lệch trạng thái giữa kế hoạch trả góp và chi tiết từng kỳ.

## 6. Sổ vay & nợ (`DebtsView`)

- Quản lý hai chiều **Cho vay** (`lend`) và **Đi vay** (`borrow`), đối tác, số gốc (`principal_amount`), đã trả (`paid_amount`), ngày bắt đầu, hạn trả (`due_date`) và lịch sử từng lần trả (`debt_payments`).
- **Lãi vay tích lũy:** Khi khai báo `interest_rate` (%/năm), hệ thống tính thêm `accrued_interest` (lãi tích lũy đơn theo số ngày từ `started_at` đến hiện tại) và `total_due` (tổng nghĩa vụ còn lại bao gồm lãi), đồng thời giữ nguyên `remaining_amount` gốc để đối soát minh bạch.
- Cảnh báo tự động các khoản sắp đến hạn (7 ngày tới) hoặc quá hạn.

## 7. Vàng, Bạc & Ngoại tệ (`PreciousAssetsView`)

- Quản lý danh mục nắm giữ (`precious_holdings`: `gold`, `silver`, `fx`, `world`) với số lượng, đơn vị, giá vốn và ngày giao dịch.
- Đồng bộ bảng giá tự động từ `precious_price_sources` vào `precious_quotes` (chặn phản hồi vượt 2 MB) để ước tính giá trị hiện tại và lãi/lỗ.

## 8. VietQR, Link thanh toán & Thu tiền công khai

- **VietQR & QR tại quầy (`VietQrView`, `QrDisplayView`):** Tạo mã QR chuẩn Napas/VietQR động theo số tiền và nội dung đơn hàng.
- **Link thanh toán (`PaymentLinksView`, `PublicCheckoutView`):** Tạo URL thu tiền công khai theo `slug` / `order_code`, hỗ trợ danh sách sản phẩm (`items_json`), chiết khấu, hạn thanh toán.
- **Trạng thái đối soát đầy đủ:** `pending` → `underpaid` → `paid` → `overpaid` (kể cả khi khách chuyển thêm lần nữa vào đơn đã `paid`), hoặc `expired` / `cancelled`.

## 9. Thông báo, Tự động hóa & Tích hợp ngoài

- **Telegram Bot (`src/worker/telegram-bot.ts`):** Báo biến động tức thì, tra cứu nhanh, ghi nhận trả góp, xóa giao dịch, quét QR/sổ tiết kiệm, nhắc hạn thẻ tín dụng.
- **Web Push & Realtime (`web-push.ts`, `realtime.ts`):** Đẩy thông báo tới trình duyệt và đồng bộ giao diện tức thì khi có giao dịch mới.
- **Webhook outbound (`WebhooksView`, `dispatcher.ts`):** Bắn sự kiện giao dịch tương thích chuẩn SePay, lưu lịch sử giao hàng (`webhook_deliveries`) và hỗ trợ `retry`.
- **Open API v1 (`OpenApiPanel`, `open-api.ts`) & MCP (`McpControlView`, `mcp.ts`):** Cấp API Key / OAuth 2.0 cho ứng dụng ngoài hoặc trợ lý AI truy vấn số liệu, kiểm tra thanh toán đơn hàng và tạo báo cáo.
