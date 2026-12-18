# Luồng xử lý & Flow cốt lõi

Tài liệu này mô tả các luồng xử lý quan trọng trong Finmark bằng sơ đồ Mermaid để thuận tiện kiểm thử, bảo trì và mở rộng.

## 1. Luồng thu thập biến động, chống trùng & đối soát Payment Link

```mermaid
sequenceDiagram
  autonumber
  participant Src as "Nguồn (Email / App / Webhook)"
  participant Pipe as "pipeline.ts"
  participant Parse as "Rule Parser / Workers AI"
  participant DB as "Cloudflare D1"
  participant Disp as "Dispatcher (Webhook / TG / Push)"

  Src->>Pipe: Gửi sự kiện thô
  Pipe->>DB: Ghi inbound_events (pending)
  Pipe->>Parse: Trích xuất số tiền, ngân hàng, ref, order_id, số dư
  Parse-->>Pipe: Dữ liệu giao dịch chuẩn hóa
  Pipe->>DB: Kiểm tra trùng theo event_key / order_id / balance_after / cross-channel
  Note over Pipe,DB: Cross-channel bắt buộc khớp ref, order_id, balance_after hoặc mô tả >= 8 ký tự
  alt Đã tồn tại (trùng)
    Pipe->>DB: Đánh dấu inbound_events = duplicate
  else Giao dịch hợp lệ
    Pipe->>DB: Ghi transactions + cập nhật inbound_events = processed (db.batch)
    Pipe->>DB: Đối soát payment_links (pending / underpaid / paid / expired)
    Note over DB: Cập nhật paid_amount, status (underpaid / paid / overpaid), matched_tx_id
    Pipe->>Disp: Đẩy Realtime, Telegram, Web Push & Outbound Webhook
  end
```

## 2. Luồng thẻ tín dụng, trả góp & hoàn tiền

```mermaid
flowchart TD
  Tx["Giao dịch trên sổ (transactions)"] --> Check{"Loại giao dịch?"}

  Check -->|"Chuyển khoản ra trả dư nợ thẻ"| Repay["Chuyển thành Thanh toán thẻ tín dụng"]
  Repay --> Hide["Ẩn khỏi báo cáo thu chi (exclude_from_report = 1)"]
  Hide --> ReduceDebt["Giảm dư nợ thẻ tín dụng"]

  Check -->|"Giao dịch đã liên kết thẻ tín dụng"| CardTx["Hiển thị mục Trả góp thẻ tín dụng"]
  CardTx -->|"debit"| CreateInst["Chuyển sang trả góp"]
  CardTx -->|"debit"| LinkPeriod["Gắn vào kỳ trả góp tiếp theo"]
  CardTx -->|"credit"| LinkRefund["Gắn hoàn tiền trả góp"]

  CreateInst --> Plan["Tạo credit_card_installments (lãi, phí, ngày mua, ngày chuyển, origin_transaction_id)"]
  LinkPeriod --> Adv["advanceCreditCardInstallment (db.batch + WHERE changes() > 0)"]
  Adv --> PayRow["Ghi credit_card_installment_payments (kỳ N, transaction_id, paid_at)"]
  LinkRefund --> RefundRef["Lưu refund_transaction_id vào khoản trả góp"]
```

### Bảo đảm toàn vẹn khi ghi nhận kỳ trả góp mới
1. Kiểm tra tồn tại của thẻ tín dụng liên kết **trước** khi thực hiện bất kỳ thao tác ghi nào.
2. Nếu cần tạo giao dịch mới trên thẻ, tạo trước rồi lấy `createdTxId`.
3. Chạy nguyên tử `UPDATE credit_card_installments SET paid_months = ?, status = ? WHERE id = ? AND paid_months = ?` kèm `INSERT ... SELECT ... WHERE changes() > 0 INTO credit_card_installment_payments` trong một `db.batch()`.
4. Nếu có xung đột đồng thời (`changes === 0`) hoặc lỗi SQL, tự động xóa `createdTxId` để không phát sinh giao dịch mồ côi.

## 3. Luồng xóa giao dịch đồng nhất (`deleteTransactionsByIds`)

```mermaid
flowchart LR
  Web["Web UI (DELETE /api/transactions/:id)"] --> Helper["deleteTransactionsByIds(db, ids)"]
  Bulk["Bulk API (POST /api/transactions/bulk-delete)"] --> Helper
  TG["Telegram Bot (callback xóa)"] --> Helper
  Inbound["Xóa inbound_events kèm giao dịch"] --> Helper

  Helper --> FindLinks["1. Tìm các payment_links bị ảnh hưởng"]
  FindLinks --> BatchClean["2. db.batch(): Gỡ liên kết inbound, savings, wallets, debts, installments, tags, webhooks & DELETE transactions"]
  BatchClean --> Recalc["3. Tính lại paid_amount, status, matched_tx_id, paid_at cho từng payment_link"]
  Recalc --> Cache["4. Xóa cache thống kê & giao dịch"]
```

## 4. Luồng xác thực quản trị & MFA Recovery nguyên tử

```mermaid
sequenceDiagram
  autonumber
  participant User as "Người dùng (Web / OAuth MCP)"
  participant Auth as "index.ts / oauth.ts"
  participant DB as "Cloudflare D1"

  User->>Auth: Đăng nhập bằng mật khẩu (hoặc Passkey)
  alt Bật TOTP MFA
    Auth-->>User: Yêu cầu mã OTP 6 số hoặc mã khôi phục
    User->>Auth: Gửi mã
    alt Mã OTP hợp lệ
      Auth->>DB: consumeSingleUseGuard(totp:step, TTL 120s)
    else Mã khôi phục hợp lệ
      Auth->>DB: consumeMfaRecoveryCodeAtomic(matchedHash, remainingHashes)
      Note over DB: db.batch() gồm INSERT guard (TTL 10 năm) + UPDATE settings WHERE changes() > 0
    end
  end
  Auth-->>User: Cấp session (có jti) / OAuth token
```

## 5. Luồng sao lưu & khôi phục dữ liệu

```mermaid
flowchart TD
  Start["Gọi restoreFullBackup()"] --> AuthCheck{"Có bí mật (secrets)?"}
  AuthCheck -->|"Có"| Pw["Bắt buộc xác thực lại X-Current-Password"]
  AuthCheck -->|"Không"| Build["Sinh danh sách deleteStmts, allInsertStmts, rebuildStatsStmts"]
  Pw --> Build
  Build --> Size{"Tổng số câu lệnh <= 1.000?"}
  Size -->|"Có"| Atomic["Chạy nguyên tử trong 1 db.batch() (non_atomic_chunked = false)"]
  Size -->|"Không"| Chunked["Chạy deleteStmts -> lô 100 insert -> rebuildStatsStmts (non_atomic_chunked = true)"]
  Atomic --> Done["Xóa cache & trả RestoreBackupResult"]
  Chunked --> Done
```
