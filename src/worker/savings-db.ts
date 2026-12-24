import { findBank } from '../shared/banks';
import {
  calculateSimpleInterest,
  computeMaturityDate,
  computeSavingsSummary,
  diffDaysYmd,
  parseYmdUtc,
  toVnDateString,
} from '../shared/savings';
import type {
  CreateSavingsBookInput,
  SavingsBookRecord,
  SavingsBookSummary,
  SavingsInterestPaymentMode,
  SavingsLinkedTxPreview,
  SavingsOverviewResponse,
  SavingsRolloverMode,
  UpdateSavingsBookInput,
} from '../shared/types';
import {
  createManualTransaction,
  ensureSchema,
  invalidateTransactionCaches,
  sanitizeStoredImageDataUrl,
} from './db';

const SAVINGS_LINKED_TX_JOINS = `
         to_tx.id AS open_tx_id,
         to_tx.amount AS open_tx_amount,
         to_tx.transaction_type AS open_tx_type,
         to_tx.bank_code AS open_tx_bank_code,
         to_tx.description AS open_tx_description,
         to_tx.transaction_date AS open_tx_date,
         to_tx.exclude_from_report AS open_tx_exclude,
         ti_tx.id AS interest_tx_id,
         ti_tx.amount AS interest_tx_amount,
         ti_tx.transaction_type AS interest_tx_type,
         ti_tx.bank_code AS interest_tx_bank_code,
         ti_tx.description AS interest_tx_description,
         ti_tx.transaction_date AS interest_tx_date,
         ti_tx.exclude_from_report AS interest_tx_exclude,
         ts_tx.id AS settle_tx_id,
         ts_tx.amount AS settle_tx_amount,
         ts_tx.transaction_type AS settle_tx_type,
         ts_tx.bank_code AS settle_tx_bank_code,
         ts_tx.description AS settle_tx_description,
         ts_tx.transaction_date AS settle_tx_date,
         ts_tx.exclude_from_report AS settle_tx_exclude
  FROM savings_books s
  LEFT JOIN transactions to_tx ON to_tx.id = s.linked_open_tx_id
  LEFT JOIN transactions ti_tx ON ti_tx.id = s.linked_interest_tx_id
  LEFT JOIN transactions ts_tx ON ts_tx.id = s.linked_settle_tx_id
`;

const SAVINGS_SELECT_WITH_TX = `SELECT s.*, ${SAVINGS_LINKED_TX_JOINS}`;

const SAVINGS_LIST_SELECT_WITH_TX = `
  SELECT s.id, s.bank_code, s.bank_name, s.book_name, s.account_number, s.principal,
         s.interest_rate_pct, s.term_months, s.open_date, s.maturity_date, s.rollover_mode,
         s.interest_payment_mode, s.status, s.settled_at, s.settled_amount,
         s.early_withdrawal_rate_pct, s.reminder_enabled, s.reminder_days_before,
         s.last_maturity_notified_date, s.linked_open_tx_id, s.linked_interest_tx_id,
         s.linked_settle_tx_id, s.note, s.created_at, s.updated_at,
         CASE WHEN s.image_data_url IS NOT NULL AND s.image_data_url != '' THEN 1 ELSE 0 END AS has_image,
         ${SAVINGS_LINKED_TX_JOINS}
`;

function normalizeRolloverMode(raw: unknown): SavingsRolloverMode {
  if (raw === 'none' || raw === 'principal_only' || raw === 'principal_and_interest') {
    return raw;
  }
  return 'principal_and_interest';
}

function normalizeInterestPaymentMode(raw: unknown): SavingsInterestPaymentMode {
  if (raw === 'upfront' || raw === 'monthly' || raw === 'end_of_term') {
    return raw;
  }
  return 'end_of_term';
}

function parseOptionalTxId(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Math.trunc(Number(raw));
  return Number.isInteger(n) && n > 0 ? n : null;
}

function mapLinkedTx(
  r: Record<string, unknown>,
  prefix: 'open_tx' | 'interest_tx' | 'settle_tx',
): SavingsLinkedTxPreview | null {
  const txId = parseOptionalTxId(r[`${prefix}_id`]);
  if (!txId) return null;
  return {
    id: txId,
    amount: Math.max(0, Math.round(Number(r[`${prefix}_amount`] || 0))),
    transaction_type: r[`${prefix}_type`] === 'credit' ? 'credit' : 'debit',
    bank_code: String(r[`${prefix}_bank_code`] || ''),
    description: String(r[`${prefix}_description`] || ''),
    transaction_date: String(r[`${prefix}_date`] || ''),
    exclude_from_report: Boolean(Number(r[`${prefix}_exclude`] ?? 0)),
  };
}

export function mapSavingsBookRow(r: Record<string, unknown>): SavingsBookRecord {
  const linkedOpenTx = mapLinkedTx(r, 'open_tx');
  const linkedInterestTx = mapLinkedTx(r, 'interest_tx');
  const linkedSettleTx = mapLinkedTx(r, 'settle_tx');
  return {
    id: Number(r.id),
    bank_code: String(r.bank_code || 'OTHER'),
    bank_name: String(r.bank_name || r.bank_code || 'Ngân hàng'),
    book_name: String(r.book_name || 'Sổ tiết kiệm'),
    account_number: String(r.account_number || ''),
    principal: Math.max(0, Math.round(Number(r.principal || 0))),
    interest_rate_pct: Math.max(0, Number(r.interest_rate_pct || 0)),
    term_months: Math.max(0, Math.trunc(Number(r.term_months || 0))),
    open_date: String(r.open_date || ''),
    maturity_date: r.maturity_date ? String(r.maturity_date) : null,
    rollover_mode: normalizeRolloverMode(r.rollover_mode),
    interest_payment_mode: normalizeInterestPaymentMode(r.interest_payment_mode),
    status: r.status === 'settled' ? 'settled' : 'active',
    settled_at: r.settled_at ? String(r.settled_at) : null,
    settled_amount:
      r.settled_amount !== null && r.settled_amount !== undefined
        ? Math.max(0, Math.round(Number(r.settled_amount)))
        : null,
    early_withdrawal_rate_pct: Math.max(0, Number(r.early_withdrawal_rate_pct ?? 0.1)),
    reminder_enabled: Boolean(Number(r.reminder_enabled ?? 1)),
    reminder_days_before: Math.max(0, Math.min(30, Math.trunc(Number(r.reminder_days_before ?? 3)))),
    last_maturity_notified_date: r.last_maturity_notified_date
      ? String(r.last_maturity_notified_date)
      : null,
    linked_open_tx_id: parseOptionalTxId(r.linked_open_tx_id),
    linked_interest_tx_id: parseOptionalTxId(r.linked_interest_tx_id),
    linked_settle_tx_id: parseOptionalTxId(r.linked_settle_tx_id),
    linked_open_tx: linkedOpenTx,
    linked_interest_tx: linkedInterestTx,
    linked_settle_tx: linkedSettleTx,
    note: String(r.note || ''),
    image_data_url: r.image_data_url ? String(r.image_data_url) : null,
    has_image: r.has_image !== undefined ? Boolean(Number(r.has_image)) : Boolean(r.image_data_url),
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
  };
}

async function assertTransactionExists(db: D1Database, txId: number): Promise<void> {
  const row = await db
    .prepare('SELECT id FROM transactions WHERE id = ?')
    .bind(txId)
    .first<{ id: number }>();
  if (!row) {
    throw new Error(`Không tìm thấy giao dịch #${txId} để liên kết`);
  }
}

export async function getSavingsBookSummary(
  db: D1Database,
  id: number,
  now: Date = new Date(),
): Promise<SavingsBookSummary> {
  await ensureSchema(db);
  return fetchSavingsBookSummaryById(db, id, now);
}

/** Lightweight single-row savings lookup by primary key without image_data_url base64 payload. */
export async function getSavingsBookSummaryLite(
  db: D1Database,
  id: number,
  now: Date = new Date(),
): Promise<SavingsBookSummary | null> {
  await ensureSchema(db);
  const row = await db
    .prepare(`${SAVINGS_LIST_SELECT_WITH_TX} WHERE s.id = ?`)
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) return null;
  return computeSavingsSummary(mapSavingsBookRow(row), now);
}

async function fetchSavingsBookSummaryById(
  db: D1Database,
  id: number,
  now: Date = new Date(),
): Promise<SavingsBookSummary> {
  const row = await db
    .prepare(`${SAVINGS_SELECT_WITH_TX} WHERE s.id = ?`)
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) throw new Error('Không tìm thấy sổ tiết kiệm');
  return computeSavingsSummary(mapSavingsBookRow(row), now);
}

export async function listSavingsOverview(
  db: D1Database,
  now: Date = new Date(),
): Promise<SavingsOverviewResponse> {
  await ensureSchema(db);
  const { results } = await db
    .prepare(
      `${SAVINGS_LIST_SELECT_WITH_TX}
       ORDER BY CASE WHEN s.status = 'active' THEN 0 ELSE 1 END,
                COALESCE(s.maturity_date, '9999-12-31') ASC,
                s.id DESC`,
    )
    .all<Record<string, unknown>>();

  const items: SavingsBookSummary[] = results.map((r) => computeSavingsSummary(mapSavingsBookRow(r), now));
  let totalPrincipal = 0;
  let totalExpectedInterest = 0;
  let totalAccruedInterest = 0;
  let activeCount = 0;
  let settledCount = 0;
  let dueSoonCount = 0;

  for (const item of items) {
    if (item.book.status === 'active') {
      activeCount += 1;
      totalPrincipal += item.book.principal;
      totalExpectedInterest += item.expected_interest;
      totalAccruedInterest += item.accrued_interest;
      if (item.is_due_soon || item.is_matured) {
        dueSoonCount += 1;
      }
    } else {
      settledCount += 1;
    }
  }

  return {
    items,
    summary: {
      total_principal: totalPrincipal,
      total_expected_interest: totalExpectedInterest,
      total_accrued_interest: totalAccruedInterest,
      active_count: activeCount,
      settled_count: settledCount,
      due_soon_count: dueSoonCount,
    },
  };
}

/**
 * Lightweight indexed query for the 5-minute cron job.
 * Uses composite index idx_savings_books_status_maturity (status, maturity_date)
 * so settled books and far-future books are never scanned.
 */
export async function listDueSavingsReminderCandidates(
  db: D1Database,
  now: Date = new Date(),
): Promise<SavingsBookSummary[]> {
  await ensureSchema(db);
  const minDate = toVnDateString(new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000));
  const maxDate = toVnDateString(new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000));
  const { results } = await db
    .prepare(
      `SELECT * FROM savings_books
       WHERE status = 'active'
         AND reminder_enabled = 1
         AND maturity_date IS NOT NULL
         AND maturity_date >= ?
         AND maturity_date <= ?
       ORDER BY maturity_date ASC`,
    )
    .bind(minDate, maxDate)
    .all<Record<string, unknown>>();

  return results.map((r) => computeSavingsSummary(mapSavingsBookRow(r), now));
}

export async function createSavingsBook(
  db: D1Database,
  input: CreateSavingsBookInput,
): Promise<SavingsBookSummary> {
  await ensureSchema(db);
  const rawCode = String(input.bank_code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const matched = findBank(rawCode);
  const bankCode = matched?.code || rawCode || 'OTHER';
  const bankName = String(input.bank_name || '').trim() || matched?.shortName || bankCode;
  const bookName = String(input.book_name || '').trim().slice(0, 120);
  if (!bookName) {
    throw new Error('Vui lòng nhập tên sổ tiết kiệm');
  }
  const principal = Math.round(Number(input.principal || 0));
  if (!Number.isFinite(principal) || principal <= 0) {
    throw new Error('Số tiền gốc phải lớn hơn 0');
  }
  const rate = Math.max(0, Math.min(100, Number(input.interest_rate_pct ?? 0)));
  const termMonths = Math.max(0, Math.min(120, Math.trunc(Number(input.term_months ?? 6))));
  const openDate = String(input.open_date || '').trim() || toVnDateString();
  if (!parseYmdUtc(openDate)) {
    throw new Error('Ngày mở sổ không hợp lệ (định dạng YYYY-MM-DD)');
  }
  const maturityDate =
    input.maturity_date && parseYmdUtc(input.maturity_date)
      ? input.maturity_date
      : computeMaturityDate(openDate, termMonths);

  const rolloverMode = normalizeRolloverMode(input.rollover_mode);
  const interestPaymentMode = normalizeInterestPaymentMode(input.interest_payment_mode);
  const earlyRate = Math.max(0, Math.min(100, Number(input.early_withdrawal_rate_pct ?? 0.1)));
  const reminderEnabled = input.reminder_enabled === false ? 0 : 1;
  const reminderDays = Math.max(0, Math.min(30, Math.trunc(Number(input.reminder_days_before ?? 3))));
  const accountNumber = String(input.account_number || '').trim().slice(0, 64);
  const note = String(input.note || '').trim().slice(0, 500);
  const imageDataUrl = sanitizeStoredImageDataUrl(input.image_data_url);
  const nowIso = new Date().toISOString();

  let linkedOpenTxId = parseOptionalTxId(input.linked_open_tx_id);
  if (linkedOpenTxId) {
    await assertTransactionExists(db, linkedOpenTxId);
  } else if (input.create_transaction) {
    const createdTx = await createManualTransaction(db, {
      amount: principal,
      transaction_type: 'debit',
      bank_code: bankCode,
      bank_name: bankName,
      account_number: accountNumber || undefined,
      description: `Mở sổ tiết kiệm: ${bookName}${termMonths > 0 ? ` (${termMonths}T - ${rate}%/năm)` : ''}`,
      transaction_date: `${openDate}T09:00:00+07:00`,
      exclude_from_report: true,
    });
    linkedOpenTxId = createdTx.id;
    invalidateTransactionCaches(db);
  }

  let linkedInterestTxId = parseOptionalTxId(input.linked_interest_tx_id);
  if (linkedInterestTxId) {
    await assertTransactionExists(db, linkedInterestTxId);
  } else if (input.create_interest_transaction && interestPaymentMode === 'upfront') {
    const totalTermDays = termMonths > 0 && maturityDate ? Math.max(1, diffDaysYmd(openDate, maturityDate)) : 0;
    const upfrontInterest = totalTermDays > 0 ? calculateSimpleInterest(principal, rate, totalTermDays) : 0;
    if (upfrontInterest > 0) {
      const createdInterestTx = await createManualTransaction(db, {
        amount: upfrontInterest,
        transaction_type: 'credit',
        bank_code: bankCode,
        bank_name: bankName,
        account_number: accountNumber || undefined,
        description: `Lãi đầu kỳ sổ tiết kiệm: ${bookName}${termMonths > 0 ? ` (${termMonths}T - ${rate}%/năm)` : ''}`,
        transaction_date: `${openDate}T09:05:00+07:00`,
        exclude_from_report: Boolean(input.exclude_linked_interest_from_report),
      });
      linkedInterestTxId = createdInterestTx.id;
      invalidateTransactionCaches(db);
    }
  }

  const res = await db
    .prepare(
      `INSERT INTO savings_books (
        bank_code, bank_name, book_name, account_number, principal,
        interest_rate_pct, term_months, open_date, maturity_date, rollover_mode,
        interest_payment_mode, status, early_withdrawal_rate_pct, reminder_enabled, reminder_days_before,
        linked_open_tx_id, linked_interest_tx_id, note, image_data_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      bankCode,
      bankName,
      bookName,
      accountNumber,
      principal,
      rate,
      termMonths,
      openDate,
      maturityDate,
      rolloverMode,
      interestPaymentMode,
      earlyRate,
      reminderEnabled,
      reminderDays,
      linkedOpenTxId,
      linkedInterestTxId,
      note,
      imageDataUrl,
      nowIso,
      nowIso,
    )
    .run();

  if (linkedOpenTxId && input.linked_open_tx_id && input.exclude_linked_open_from_report) {
    await db
      .prepare('UPDATE transactions SET exclude_from_report = 1 WHERE id = ?')
      .bind(linkedOpenTxId)
      .run();
    invalidateTransactionCaches(db);
  }
  if (linkedInterestTxId && input.linked_interest_tx_id && input.exclude_linked_interest_from_report) {
    await db
      .prepare('UPDATE transactions SET exclude_from_report = 1 WHERE id = ?')
      .bind(linkedInterestTxId)
      .run();
    invalidateTransactionCaches(db);
  }

  const insertedId = Number(res.meta.last_row_id);
  return fetchSavingsBookSummaryById(db, insertedId);
}

export async function updateSavingsBook(
  db: D1Database,
  id: number,
  patch: UpdateSavingsBookInput,
): Promise<SavingsBookSummary> {
  await ensureSchema(db);
  const existingRow = await db
    .prepare('SELECT * FROM savings_books WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existingRow) throw new Error('Không tìm thấy sổ tiết kiệm');
  const cur = mapSavingsBookRow(existingRow);

  const rawCode = patch.bank_code !== undefined
    ? String(patch.bank_code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
    : cur.bank_code;
  const matched = findBank(rawCode);
  const nextBankCode = matched?.code || rawCode || cur.bank_code;
  const nextBankName =
    patch.bank_name !== undefined && patch.bank_name.trim()
      ? patch.bank_name.trim()
      : patch.bank_code !== undefined
        ? matched?.shortName || nextBankCode
        : cur.bank_name;

  const nextBookName =
    patch.book_name !== undefined ? String(patch.book_name).trim().slice(0, 120) : cur.book_name;
  if (!nextBookName) throw new Error('Tên sổ tiết kiệm không được để trống');

  const nextPrincipal =
    patch.principal !== undefined ? Math.round(Number(patch.principal)) : cur.principal;
  if (!Number.isFinite(nextPrincipal) || nextPrincipal <= 0) {
    throw new Error('Số tiền gốc phải lớn hơn 0');
  }

  const nextRate =
    patch.interest_rate_pct !== undefined
      ? Math.max(0, Math.min(100, Number(patch.interest_rate_pct)))
      : cur.interest_rate_pct;
  const nextTerm =
    patch.term_months !== undefined
      ? Math.max(0, Math.min(120, Math.trunc(Number(patch.term_months))))
      : cur.term_months;
  const nextOpenDate =
    patch.open_date !== undefined ? String(patch.open_date).trim() : cur.open_date;
  if (!parseYmdUtc(nextOpenDate)) {
    throw new Error('Ngày mở sổ không hợp lệ');
  }
  const nextMaturity =
    patch.maturity_date !== undefined
      ? patch.maturity_date && parseYmdUtc(patch.maturity_date)
        ? patch.maturity_date
        : computeMaturityDate(nextOpenDate, nextTerm)
      : patch.open_date !== undefined || patch.term_months !== undefined
        ? computeMaturityDate(nextOpenDate, nextTerm)
        : cur.maturity_date;

  const nextRollover =
    patch.rollover_mode !== undefined ? normalizeRolloverMode(patch.rollover_mode) : cur.rollover_mode;
  const nextInterestPaymentMode =
    patch.interest_payment_mode !== undefined
      ? normalizeInterestPaymentMode(patch.interest_payment_mode)
      : cur.interest_payment_mode;
  const nextEarlyRate =
    patch.early_withdrawal_rate_pct !== undefined
      ? Math.max(0, Math.min(100, Number(patch.early_withdrawal_rate_pct)))
      : cur.early_withdrawal_rate_pct;
  const nextReminderEnabled =
    patch.reminder_enabled !== undefined ? (patch.reminder_enabled ? 1 : 0) : cur.reminder_enabled ? 1 : 0;
  const nextReminderDays =
    patch.reminder_days_before !== undefined
      ? Math.max(0, Math.min(30, Math.trunc(Number(patch.reminder_days_before))))
      : cur.reminder_days_before;
  const nextAccountNumber =
    patch.account_number !== undefined ? String(patch.account_number).trim().slice(0, 64) : cur.account_number;
  const nextNote = patch.note !== undefined ? String(patch.note).trim().slice(0, 500) : cur.note;
  const nextImageDataUrl =
    patch.image_data_url !== undefined
      ? sanitizeStoredImageDataUrl(patch.image_data_url)
      : cur.image_data_url ?? null;

  let nextLinkedOpenTxId = cur.linked_open_tx_id;
  if (patch.linked_open_tx_id !== undefined) {
    nextLinkedOpenTxId = parseOptionalTxId(patch.linked_open_tx_id);
    if (nextLinkedOpenTxId) {
      await assertTransactionExists(db, nextLinkedOpenTxId);
    }
  }
  let nextLinkedInterestTxId = cur.linked_interest_tx_id;
  if (patch.linked_interest_tx_id !== undefined) {
    nextLinkedInterestTxId = parseOptionalTxId(patch.linked_interest_tx_id);
    if (nextLinkedInterestTxId) {
      await assertTransactionExists(db, nextLinkedInterestTxId);
    }
  }
  let nextLinkedSettleTxId = cur.linked_settle_tx_id;
  if (patch.linked_settle_tx_id !== undefined) {
    nextLinkedSettleTxId = parseOptionalTxId(patch.linked_settle_tx_id);
    if (nextLinkedSettleTxId) {
      await assertTransactionExists(db, nextLinkedSettleTxId);
    }
  }

  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `UPDATE savings_books
       SET bank_code = ?, bank_name = ?, book_name = ?, account_number = ?,
           principal = ?, interest_rate_pct = ?, term_months = ?, open_date = ?,
           maturity_date = ?, rollover_mode = ?, interest_payment_mode = ?, early_withdrawal_rate_pct = ?,
           reminder_enabled = ?, reminder_days_before = ?,
           linked_open_tx_id = ?, linked_interest_tx_id = ?, linked_settle_tx_id = ?,
           note = ?, image_data_url = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      nextBankCode,
      nextBankName,
      nextBookName,
      nextAccountNumber,
      nextPrincipal,
      nextRate,
      nextTerm,
      nextOpenDate,
      nextMaturity,
      nextRollover,
      nextInterestPaymentMode,
      nextEarlyRate,
      nextReminderEnabled,
      nextReminderDays,
      nextLinkedOpenTxId,
      nextLinkedInterestTxId,
      nextLinkedSettleTxId,
      nextNote,
      nextImageDataUrl,
      nowIso,
      id,
    )
    .run();

  if (nextLinkedOpenTxId && patch.exclude_linked_open_from_report) {
    await db
      .prepare('UPDATE transactions SET exclude_from_report = 1 WHERE id = ?')
      .bind(nextLinkedOpenTxId)
      .run();
    invalidateTransactionCaches(db);
  }
  if (nextLinkedInterestTxId && patch.exclude_linked_interest_from_report) {
    await db
      .prepare('UPDATE transactions SET exclude_from_report = 1 WHERE id = ?')
      .bind(nextLinkedInterestTxId)
      .run();
    invalidateTransactionCaches(db);
  }

  return fetchSavingsBookSummaryById(db, id);
}

export async function settleSavingsBook(
  db: D1Database,
  id: number,
  options: {
    settled_amount?: number;
    settled_date?: string;
    is_early?: boolean;
    create_transaction?: boolean;
    linked_settle_tx_id?: number | null;
    note?: string;
  } = {},
): Promise<SavingsBookSummary> {
  await ensureSchema(db);
  const existingRow = await db
    .prepare('SELECT * FROM savings_books WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existingRow) throw new Error('Không tìm thấy sổ tiết kiệm');
  const cur = mapSavingsBookRow(existingRow);
  if (cur.status === 'settled') {
    throw new Error('Sổ tiết kiệm này đã được tất toán trước đó');
  }

  const summary = computeSavingsSummary(cur);
  const defaultSettledAmount = options.is_early
    ? cur.interest_payment_mode === 'upfront'
      ? Math.max(0, cur.principal - Math.max(0, summary.expected_interest - summary.early_withdrawal_interest))
      : cur.interest_payment_mode === 'monthly'
        ? cur.principal
        : cur.principal + summary.early_withdrawal_interest
    : summary.expected_maturity_total;
  const settledAmount =
    options.settled_amount !== undefined && Number.isFinite(Number(options.settled_amount))
      ? Math.max(0, Math.round(Number(options.settled_amount)))
      : defaultSettledAmount;

  const settledDate =
    options.settled_date && parseYmdUtc(options.settled_date)
      ? options.settled_date
      : toVnDateString();
  const settledAt = `${settledDate}T09:00:00+07:00`;
  const nextNote = options.note?.trim()
    ? cur.note
      ? `${cur.note} | ${options.note.trim()}`
      : options.note.trim()
    : cur.note;
  const nowIso = new Date().toISOString();

  let linkedSettleTxId = parseOptionalTxId(options.linked_settle_tx_id);
  let createdTxByUs = false;
  if (linkedSettleTxId) {
    await assertTransactionExists(db, linkedSettleTxId);
  } else if (options.create_transaction) {
    const interest = Math.max(0, settledAmount - cur.principal);
    const clawedBack = Math.max(0, cur.principal - settledAmount);
    const settleDesc =
      cur.interest_payment_mode === 'upfront' || cur.interest_payment_mode === 'monthly'
        ? `Tất toán gốc sổ tiết kiệm: ${cur.book_name} (${
            cur.interest_payment_mode === 'upfront' ? 'đã nhận lãi đầu kỳ' : 'lãi định kỳ'
          }${clawedBack > 0 ? `, hoàn lãi -${clawedBack.toLocaleString('vi-VN')}đ` : ''})`
        : `Tất toán sổ tiết kiệm: ${cur.book_name}${interest > 0 ? ` (lãi +${interest.toLocaleString('vi-VN')}đ)` : ''}`;
    const createdTx = await createManualTransaction(db, {
      amount: settledAmount,
      transaction_type: 'credit',
      bank_code: cur.bank_code,
      bank_name: cur.bank_name,
      account_number: cur.account_number || undefined,
      description: settleDesc,
      transaction_date: settledAt,
      exclude_from_report: true,
    });
    linkedSettleTxId = createdTx.id;
    createdTxByUs = true;
    invalidateTransactionCaches(db);
  }

  const settleUpd = await db
    .prepare(
      `UPDATE savings_books
       SET status = 'settled', settled_at = ?, settled_amount = ?,
           linked_settle_tx_id = COALESCE(?, linked_settle_tx_id),
           note = ?, updated_at = ?
       WHERE id = ? AND status = 'active'`,
    )
    .bind(settledAt, settledAmount, linkedSettleTxId, nextNote.slice(0, 500), nowIso, id)
    .run();
  if (Number(settleUpd.meta.changes || 0) === 0) {
    if (createdTxByUs && linkedSettleTxId) {
      await db.prepare('DELETE FROM transactions WHERE id = ?').bind(linkedSettleTxId).run().catch(() => {});
      invalidateTransactionCaches(db);
    }
    throw new Error('Sổ tiết kiệm đã được tất toán trước đó');
  }

  return fetchSavingsBookSummaryById(db, id);
}

export async function rolloverSavingsBook(
  db: D1Database,
  id: number,
  options: {
    mode?: 'principal_and_interest' | 'principal_only';
    new_interest_rate_pct?: number;
    new_term_months?: number;
    new_open_date?: string;
    new_interest_payment_mode?: SavingsInterestPaymentMode;
    create_interest_transaction?: boolean;
    linked_settle_tx_id?: number | null;
  } = {},
): Promise<{ settled: SavingsBookSummary; created: SavingsBookSummary }> {
  await ensureSchema(db);
  const existingRow = await db
    .prepare('SELECT * FROM savings_books WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existingRow) throw new Error('Không tìm thấy sổ tiết kiệm');
  const cur = mapSavingsBookRow(existingRow);
  if (cur.status === 'settled') {
    throw new Error('Không thể tái tục sổ tiết kiệm đã tất toán');
  }

  const summary = computeSavingsSummary(cur);
  const mode = options.mode || (cur.rollover_mode === 'principal_only' ? 'principal_only' : 'principal_and_interest');
  const nextOpenDate =
    options.new_open_date && parseYmdUtc(options.new_open_date)
      ? options.new_open_date
      : cur.maturity_date || toVnDateString();
  const nextTerm = options.new_term_months !== undefined ? options.new_term_months : cur.term_months;
  const nextRate = options.new_interest_rate_pct !== undefined ? options.new_interest_rate_pct : cur.interest_rate_pct;
  const nextPrincipal =
    mode === 'principal_and_interest' ? summary.expected_maturity_total : cur.principal;

  let rolloverInterestTxId = parseOptionalTxId(options.linked_settle_tx_id);
  if (rolloverInterestTxId) {
    await assertTransactionExists(db, rolloverInterestTxId);
  } else if (
    mode === 'principal_only' &&
    options.create_interest_transaction &&
    cur.interest_payment_mode === 'end_of_term' &&
    summary.expected_interest > 0
  ) {
    const createdInterestTx = await createManualTransaction(db, {
      amount: summary.expected_interest,
      transaction_type: 'credit',
      bank_code: cur.bank_code,
      bank_name: cur.bank_name,
      account_number: cur.account_number || undefined,
      description: `Lãi đáo hạn sổ tiết kiệm (tái tục gốc): ${cur.book_name}`,
      transaction_date: `${nextOpenDate}T09:00:00+07:00`,
      exclude_from_report: false,
    });
    rolloverInterestTxId = createdInterestTx.id;
    invalidateTransactionCaches(db);
  }

  const settled = await settleSavingsBook(db, id, {
    settled_amount: summary.expected_maturity_total,
    settled_date: nextOpenDate,
    is_early: false,
    create_transaction: false,
    linked_settle_tx_id: rolloverInterestTxId,
    note: `Đã tái tục sang kỳ mới (${mode === 'principal_and_interest' ? 'gốc + lãi' : 'gốc'})`,
  });

  const created = await createSavingsBook(db, {
    bank_code: cur.bank_code,
    bank_name: cur.bank_name,
    book_name: cur.book_name,
    account_number: cur.account_number,
    principal: nextPrincipal,
    interest_rate_pct: nextRate,
    term_months: nextTerm,
    open_date: nextOpenDate,
    rollover_mode: cur.rollover_mode,
    interest_payment_mode: options.new_interest_payment_mode || cur.interest_payment_mode,
    early_withdrawal_rate_pct: cur.early_withdrawal_rate_pct,
    reminder_enabled: cur.reminder_enabled,
    reminder_days_before: cur.reminder_days_before,
    note: cur.note,
    create_transaction: false,
  });

  return { settled, created };
}

export async function deleteSavingsBook(db: D1Database, id: number): Promise<void> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM savings_books WHERE id = ?').bind(id).run();
}
