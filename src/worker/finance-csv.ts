import { findBank } from '../shared/banks';
import { parseCsvNumber, parseCsvTable } from '../shared/csv';
import { normalizeAccountNumber } from '../shared/vietqr';
import { ensureSchema, invalidateBankAccountsCache, listBankAccounts } from './db';

function csvCell(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function findCol(headers: string[], ...candidates: string[]): number {
  return headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));
}

function parseBoolCell(raw: string | undefined): boolean {
  const s = String(raw || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'co' || s === 'có' || s === 'yes' || s === 'x';
}

function addMonthsIso(dateStr: string, months: number): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + Math.max(0, months), Number(m[3])));
  return d.toISOString().slice(0, 10);
}

// ─── 1. Bank Accounts CSV ────────────────────────────────────────────────────

export async function exportBankAccountsCsv(db: D1Database): Promise<string> {
  await ensureSchema(db);
  const all = await listBankAccounts(db);
  const banks = all.filter((a) => (a.account_type || 'bank') !== 'credit_card');
  return buildCsv(
    ['Mã ngân hàng', 'Tên ngân hàng', 'Số tài khoản', 'Chủ tài khoản', 'Tiền tố mã đơn', 'Tên gọi phụ', 'Mặc định'],
    banks.map((a) => [
      a.bank_code,
      a.bank_name,
      a.account_number,
      a.account_holder,
      a.default_prefix || 'DH',
      Array.isArray(a.aliases) ? a.aliases.join(' | ') : '',
      a.is_default ? 'Có' : 'Không',
    ]),
  );
}

export async function importBankAccountsCsv(
  db: D1Database,
  csvText: string,
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  await ensureSchema(db);
  const { normalizedHeaders, rows } = parseCsvTable(csvText);
  if (normalizedHeaders.length === 0 || rows.length === 0) {
    throw new Error('File CSV trống hoặc không có dòng dữ liệu hợp lệ');
  }

  const idxCode = findCol(normalizedHeaders, 'ma ngan hang', 'bank code', 'ngan hang', 'bank');
  const idxName = findCol(normalizedHeaders, 'ten ngan hang', 'bank name');
  const idxAcc = findCol(normalizedHeaders, 'so tai khoan', 'account number', 'stk', 'tai khoan');
  const idxHolder = findCol(normalizedHeaders, 'chu tai khoan', 'account holder', 'chu tk');
  const idxPrefix = findCol(normalizedHeaders, 'tien to', 'prefix');
  const idxAlias = findCol(normalizedHeaders, 'ten goi phu', 'alias');
  const idxDefault = findCol(normalizedHeaders, 'mac dinh', 'default');

  if (idxCode < 0 || idxAcc < 0) {
    throw new Error('Thiếu cột Mã ngân hàng hoặc Số tài khoản trong file CSV');
  }

  const existing = await listBankAccounts(db);
  const existingKeys = new Set(
    existing.map((a) => `${a.bank_code.toUpperCase()}|${normalizeAccountNumber(a.account_number).toUpperCase()}`),
  );

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < Math.min(rows.length, 300); i += 1) {
    const r = rows[i];
    const rawCode = (r[idxCode] || '').trim().toUpperCase();
    const rawAcc = (r[idxAcc] || '').trim();
    if (!rawCode || !rawAcc) {
      skipped += 1;
      continue;
    }
    const bankMeta = findBank(rawCode);
    const bankCode = bankMeta?.code || rawCode.slice(0, 20);
    const accNum = normalizeAccountNumber(rawAcc);
    const key = `${bankCode.toUpperCase()}|${accNum.toUpperCase()}`;
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }

    const bankName = (idxName >= 0 ? (r[idxName] || '').trim() : '') || bankMeta?.shortName || bankCode;
    const holder = (idxHolder >= 0 ? (r[idxHolder] || '').trim() : '') || 'CHU TAI KHOAN';
    const prefix = (idxPrefix >= 0 ? (r[idxPrefix] || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '') || 'DH';
    const aliases = idxAlias >= 0 && r[idxAlias]
      ? r[idxAlias].split(/[|,;]/).map((s) => s.trim()).filter(Boolean).slice(0, 8)
      : [];
    const isDefault = idxDefault >= 0 && parseBoolCell(r[idxDefault]) && existing.length === 0 && imported === 0 ? 1 : 0;

    try {
      await db
        .prepare(
          `INSERT INTO bank_accounts (
            bank_code, bank_bin, bank_name, account_number, account_holder, default_prefix,
            aliases_json, account_type, is_default, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'bank', ?, ?)`,
        )
        .bind(
          bankCode,
          bankMeta?.bin || '',
          bankName.slice(0, 80),
          accNum.slice(0, 40),
          holder.slice(0, 120),
          prefix.slice(0, 12),
          JSON.stringify(aliases),
          isDefault,
          nowIso,
        )
        .run();
      existingKeys.add(key);
      imported += 1;
    } catch (e) {
      skipped += 1;
      if (errors.length < 5) errors.push(`Dòng ${i + 2}: ${e instanceof Error ? e.message : 'Lỗi lưu tài khoản'}`);
    }
  }

  if (imported > 0) invalidateBankAccountsCache(db);
  return { imported, skipped, errors };
}

// ─── 2. Credit Cards CSV ─────────────────────────────────────────────────────

export async function exportCreditCardsCsv(db: D1Database): Promise<string> {
  await ensureSchema(db);
  const all = await listBankAccounts(db);
  const cards = all.filter((a) => a.account_type === 'credit_card');
  return buildCsv(
    [
      'Mã ngân hàng',
      'Tên thẻ / Ngân hàng',
      'Số thẻ / TK',
      'Chủ thẻ',
      'Hạn mức (VND)',
      'Ngày sao kê',
      'Ngày đến hạn',
      'Hoàn tiền (%)',
      'Trần hoàn/tháng (VND)',
      'Nhắc hạn',
      'Nhắc trước (ngày)',
    ],
    cards.map((c) => [
      c.bank_code,
      c.bank_name,
      c.account_number,
      c.account_holder,
      c.credit_limit || 0,
      c.statement_day ?? 25,
      c.payment_due_day ?? 10,
      c.cashback_rate_pct || 0,
      c.cashback_cap_monthly || 0,
      c.due_reminder_enabled ? 'Có' : 'Không',
      c.due_reminder_days_before ?? 3,
    ]),
  );
}

export async function importCreditCardsCsv(
  db: D1Database,
  csvText: string,
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  await ensureSchema(db);
  const { normalizedHeaders, rows } = parseCsvTable(csvText);
  if (normalizedHeaders.length === 0 || rows.length === 0) {
    throw new Error('File CSV trống hoặc không có dòng dữ liệu hợp lệ');
  }

  const idxCode = findCol(normalizedHeaders, 'ma ngan hang', 'bank code', 'ngan hang', 'bank');
  const idxName = findCol(normalizedHeaders, 'ten the', 'ten ngan hang', 'bank name');
  const idxAcc = findCol(normalizedHeaders, 'so the', 'so tai khoan', 'account number', 'card');
  const idxHolder = findCol(normalizedHeaders, 'chu the', 'chu tai khoan', 'holder');
  const idxLimit = findCol(normalizedHeaders, 'han muc', 'credit limit', 'limit');
  const idxStmt = findCol(normalizedHeaders, 'sao ke', 'statement');
  const idxDue = findCol(normalizedHeaders, 'den han', 'payment due', 'due day');
  const idxCbRate = findCol(normalizedHeaders, 'hoan tien', 'cashback rate');
  const idxCbCap = findCol(normalizedHeaders, 'tran hoan', 'cashback cap');
  const idxRemind = findCol(normalizedHeaders, 'nhac han', 'reminder');
  const idxRemindDays = findCol(normalizedHeaders, 'nhac truoc', 'days before');

  if (idxCode < 0 || idxAcc < 0) {
    throw new Error('Thiếu cột Mã ngân hàng hoặc Số thẻ / TK trong file CSV');
  }

  const existing = await listBankAccounts(db);
  const existingKeys = new Set(
    existing.map((a) => `${a.bank_code.toUpperCase()}|${normalizeAccountNumber(a.account_number).toUpperCase()}`),
  );

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < Math.min(rows.length, 200); i += 1) {
    const r = rows[i];
    const rawCode = (r[idxCode] || '').trim().toUpperCase();
    const rawAcc = (r[idxAcc] || '').trim();
    if (!rawCode || !rawAcc) {
      skipped += 1;
      continue;
    }
    const bankMeta = findBank(rawCode);
    const bankCode = bankMeta?.code || rawCode.slice(0, 20);
    const accNum = normalizeAccountNumber(rawAcc);
    const key = `${bankCode.toUpperCase()}|${accNum.toUpperCase()}`;
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }

    const bankName = (idxName >= 0 ? (r[idxName] || '').trim() : '') || bankMeta?.shortName || bankCode;
    const holder = (idxHolder >= 0 ? (r[idxHolder] || '').trim() : '') || 'CHU THE';
    const creditLimit = idxLimit >= 0 ? Math.max(0, Math.round(parseCsvNumber(r[idxLimit]))) : 0;
    const stmtDay = idxStmt >= 0 ? Math.min(31, Math.max(1, Math.round(parseCsvNumber(r[idxStmt]) || 25))) : 25;
    const dueDay = idxDue >= 0 ? Math.min(31, Math.max(1, Math.round(parseCsvNumber(r[idxDue]) || 10))) : 10;
    const cbRate = idxCbRate >= 0 ? Math.min(50, Math.max(0, Number(String(r[idxCbRate] || '').replace(',', '.')) || 0)) : 0;
    const cbCap = idxCbCap >= 0 ? Math.max(0, Math.round(parseCsvNumber(r[idxCbCap]))) : 0;
    const remind = idxRemind >= 0 && parseBoolCell(r[idxRemind]) ? 1 : 0;
    const remindDays = idxRemindDays >= 0 ? Math.min(15, Math.max(1, Math.round(parseCsvNumber(r[idxRemindDays]) || 3))) : 3;

    try {
      await db
        .prepare(
          `INSERT INTO bank_accounts (
            bank_code, bank_bin, bank_name, account_number, account_holder, default_prefix,
            aliases_json, account_type, credit_limit, statement_day, payment_due_day,
            cashback_rate_pct, cashback_cap_monthly, due_reminder_enabled, due_reminder_days_before,
            is_default, created_at
          ) VALUES (?, ?, ?, ?, ?, 'DH', '[]', 'credit_card', ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        )
        .bind(
          bankCode,
          bankMeta?.bin || '',
          bankName.slice(0, 80),
          accNum.slice(0, 40),
          holder.slice(0, 120),
          creditLimit,
          stmtDay,
          dueDay,
          cbRate,
          cbCap,
          remind,
          remindDays,
          nowIso,
        )
        .run();
      existingKeys.add(key);
      imported += 1;
    } catch (e) {
      skipped += 1;
      if (errors.length < 5) errors.push(`Dòng ${i + 2}: ${e instanceof Error ? e.message : 'Lỗi lưu thẻ tín dụng'}`);
    }
  }

  if (imported > 0) invalidateBankAccountsCache(db);
  return { imported, skipped, errors };
}

// ─── 3. Wallets CSV ──────────────────────────────────────────────────────────

export async function exportWalletsCsv(db: D1Database): Promise<string> {
  await ensureSchema(db);
  const res = await db
    .prepare('SELECT * FROM wallets WHERE is_archived = 0 ORDER BY is_default DESC, id ASC')
    .all<Record<string, unknown>>();
  return buildCsv(
    ['Tên ví', 'Loại ví', 'Nhà cung cấp', 'Mã tài khoản / SĐT', 'Số dư ban đầu (VND)', 'Màu sắc', 'Mặc định', 'Ghi chú'],
    (res.results || []).map((w) => [
      String(w.name || ''),
      String(w.wallet_type || 'cash'),
      String(w.provider_code || 'CASH'),
      String(w.account_ref || ''),
      Number(w.initial_balance || 0),
      String(w.color || '#10b981'),
      Number(w.is_default || 0) ? 'Có' : 'Không',
      String(w.note || ''),
    ]),
  );
}

export async function importWalletsCsv(
  db: D1Database,
  csvText: string,
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  await ensureSchema(db);
  const { normalizedHeaders, rows } = parseCsvTable(csvText);
  if (normalizedHeaders.length === 0 || rows.length === 0) {
    throw new Error('File CSV trống hoặc không có dòng dữ liệu hợp lệ');
  }

  const idxName = findCol(normalizedHeaders, 'ten vi', 'wallet name', 'ten', 'name');
  const idxType = findCol(normalizedHeaders, 'loai vi', 'wallet type', 'loai', 'type');
  const idxProvider = findCol(normalizedHeaders, 'nha cung cap', 'provider', 'ma ncc');
  const idxRef = findCol(normalizedHeaders, 'ma tai khoan', 'account ref', 'sdt', 'so dien thoai');
  const idxBal = findCol(normalizedHeaders, 'so du', 'initial balance', 'balance');
  const idxColor = findCol(normalizedHeaders, 'mau', 'color');
  const idxNote = findCol(normalizedHeaders, 'ghi chu', 'note');

  if (idxName < 0) {
    throw new Error('Thiếu cột Tên ví trong file CSV');
  }

  const existingRes = await db
    .prepare('SELECT LOWER(TRIM(name)) AS k, wallet_type FROM wallets WHERE is_archived = 0')
    .all<{ k?: string; wallet_type?: string }>();
  const existingKeys = new Set((existingRes.results || []).map((r) => `${r.k || ''}|${r.wallet_type || 'cash'}`));

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < Math.min(rows.length, 200); i += 1) {
    const r = rows[i];
    const name = (r[idxName] || '').trim().slice(0, 80);
    if (!name) {
      skipped += 1;
      continue;
    }
    const rawType = idxType >= 0 ? (r[idxType] || '').trim().toLowerCase() : 'cash';
    const walletType =
      rawType.includes('ewallet') || rawType.includes('dien tu') || rawType.includes('momo') || rawType.includes('zalo')
        ? 'ewallet'
        : rawType.includes('other') || rawType.includes('khac')
          ? 'other'
          : 'cash';

    const key = `${name.toLowerCase()}|${walletType}`;
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }

    const provider = (idxProvider >= 0 ? (r[idxProvider] || '').trim().toUpperCase() : '') || (walletType === 'cash' ? 'CASH' : 'EWALLET');
    const accRef = idxRef >= 0 ? (r[idxRef] || '').trim().slice(0, 60) : '';
    const initialBalance = idxBal >= 0 ? Math.round(parseCsvNumber(r[idxBal])) : 0;
    const rawColor = idxColor >= 0 ? (r[idxColor] || '').trim() : '';
    const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#10b981';
    const note = idxNote >= 0 ? (r[idxNote] || '').trim().slice(0, 300) : '';

    try {
      await db
        .prepare(
          `INSERT INTO wallets (
            name, wallet_type, provider_code, account_ref, currency, initial_balance,
            color, is_default, is_archived, note, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'VND', ?, ?, 0, 0, ?, ?, ?)`,
        )
        .bind(name, walletType, provider.slice(0, 24), accRef, initialBalance, color, note, nowIso, nowIso)
        .run();
      existingKeys.add(key);
      imported += 1;
    } catch (e) {
      skipped += 1;
      if (errors.length < 5) errors.push(`Dòng ${i + 2}: ${e instanceof Error ? e.message : 'Lỗi lưu ví'}`);
    }
  }

  return { imported, skipped, errors };
}

// ─── 4. Savings Books CSV ────────────────────────────────────────────────────

export async function exportSavingsBooksCsv(db: D1Database): Promise<string> {
  await ensureSchema(db);
  const res = await db
    .prepare('SELECT * FROM savings_books ORDER BY status ASC, maturity_date ASC, id DESC')
    .all<Record<string, unknown>>();
  return buildCsv(
    [
      'Mã ngân hàng',
      'Tên ngân hàng',
      'Tên sổ tiết kiệm',
      'Số sổ / TK',
      'Tiền gốc (VND)',
      'Lãi suất (%/năm)',
      'Kỳ hạn (tháng)',
      'Ngày mở',
      'Ngày đáo hạn',
      'Chế độ đáo hạn',
      'Hình thức trả lãi',
      'Trạng thái',
      'Lãi rút trước hạn (%)',
      'Ghi chú',
    ],
    (res.results || []).map((b) => [
      String(b.bank_code || ''),
      String(b.bank_name || ''),
      String(b.book_name || ''),
      String(b.account_number || ''),
      Number(b.principal || 0),
      Number(b.interest_rate_pct || 0),
      Number(b.term_months || 0),
      String(b.open_date || ''),
      String(b.maturity_date || ''),
      String(b.rollover_mode || 'principal_and_interest'),
      String(b.interest_payment_mode || 'end_of_term'),
      String(b.status || 'active'),
      Number(b.early_withdrawal_rate_pct ?? 0.1),
      String(b.note || ''),
    ]),
  );
}

export async function importSavingsBooksCsv(
  db: D1Database,
  csvText: string,
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  await ensureSchema(db);
  const { normalizedHeaders, rows } = parseCsvTable(csvText);
  if (normalizedHeaders.length === 0 || rows.length === 0) {
    throw new Error('File CSV trống hoặc không có dòng dữ liệu hợp lệ');
  }

  const idxBankCode = findCol(normalizedHeaders, 'ma ngan hang', 'bank code', 'ngan hang', 'bank');
  const idxBankName = findCol(normalizedHeaders, 'ten ngan hang', 'bank name');
  const idxBookName = findCol(normalizedHeaders, 'ten so', 'book name', 'ten');
  const idxAcc = findCol(normalizedHeaders, 'so so', 'so tai khoan', 'account');
  const idxPrincipal = findCol(normalizedHeaders, 'tien goc', 'so tien', 'principal', 'amount');
  const idxRate = findCol(normalizedHeaders, 'lai suat', 'interest rate', 'rate');
  const idxTerm = findCol(normalizedHeaders, 'ky han', 'term');
  const idxOpen = findCol(normalizedHeaders, 'ngay mo', 'open date');
  const idxMaturity = findCol(normalizedHeaders, 'dao han', 'maturity');
  const idxRollover = findCol(normalizedHeaders, 'che do', 'rollover');
  const idxInterestPay = findCol(normalizedHeaders, 'hinh thuc tra lai', 'tra lai', 'interest payment', 'lai dau ky');
  const idxEarly = findCol(normalizedHeaders, 'truoc han', 'early');
  const idxNote = findCol(normalizedHeaders, 'ghi chu', 'note');

  if (idxPrincipal < 0) {
    throw new Error('Thiếu cột Tiền gốc (VND) trong file CSV');
  }

  const existingRes = await db
    .prepare('SELECT bank_code, LOWER(TRIM(book_name)) AS bn, principal, open_date FROM savings_books')
    .all<{ bank_code?: string; bn?: string; principal?: number; open_date?: string }>();
  const existingKeys = new Set(
    (existingRes.results || []).map(
      (r) => `${String(r.bank_code || '').toUpperCase()}|${r.bn || ''}|${Number(r.principal || 0)}|${r.open_date || ''}`,
    ),
  );

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  for (let i = 0; i < Math.min(rows.length, 200); i += 1) {
    const r = rows[i];
    const principal = Math.round(parseCsvNumber(r[idxPrincipal]));
    if (!Number.isFinite(principal) || principal <= 0) {
      skipped += 1;
      continue;
    }

    const rawCode = (idxBankCode >= 0 ? (r[idxBankCode] || '').trim().toUpperCase() : '') || 'OTHER';
    const bankMeta = findBank(rawCode);
    const bankCode = bankMeta?.code || rawCode.slice(0, 20);
    const bankName = (idxBankName >= 0 ? (r[idxBankName] || '').trim() : '') || bankMeta?.shortName || bankCode;
    const bookName = ((idxBookName >= 0 ? (r[idxBookName] || '').trim() : '') || `Sổ tiết kiệm ${bankName}`).slice(0, 100);
    const openDate = (idxOpen >= 0 ? (r[idxOpen] || '').trim().slice(0, 10) : '') || todayStr;
    const termMonths = idxTerm >= 0 ? Math.max(0, Math.round(parseCsvNumber(r[idxTerm]))) : 6;
    const maturityDate =
      (idxMaturity >= 0 ? (r[idxMaturity] || '').trim().slice(0, 10) : '') ||
      (termMonths > 0 ? addMonthsIso(openDate, termMonths) : null);

    const key = `${bankCode.toUpperCase()}|${bookName.toLowerCase()}|${principal}|${openDate}`;
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }

    const rate = idxRate >= 0 ? Math.max(0, Number(String(r[idxRate] || '').replace(',', '.')) || 0) : 0;
    const earlyRate = idxEarly >= 0 ? Math.max(0, Number(String(r[idxEarly] || '').replace(',', '.')) || 0.1) : 0.1;
    const rawRoll = idxRollover >= 0 ? (r[idxRollover] || '').trim().toLowerCase() : '';
    const rolloverMode =
      rawRoll === 'principal_only' || rawRoll === 'none' || rawRoll === 'principal_and_interest'
        ? rawRoll
        : rawRoll === 'close'
          ? 'none'
          : 'principal_and_interest';
    const rawPayMode = idxInterestPay >= 0 ? (r[idxInterestPay] || '').trim().toLowerCase() : '';
    const interestPaymentMode =
      rawPayMode === 'upfront' || rawPayMode.includes('dau ky') || rawPayMode.includes('đầu kỳ')
        ? 'upfront'
        : rawPayMode === 'monthly' || rawPayMode.includes('hang thang') || rawPayMode.includes('hàng tháng') || rawPayMode.includes('dinh ky') || rawPayMode.includes('định kỳ')
          ? 'monthly'
          : 'end_of_term';
    const accNum = idxAcc >= 0 ? (r[idxAcc] || '').trim().slice(0, 40) : '';
    const note = idxNote >= 0 ? (r[idxNote] || '').trim().slice(0, 300) : '';

    try {
      await db
        .prepare(
          `INSERT INTO savings_books (
            bank_code, bank_name, book_name, account_number, principal, interest_rate_pct,
            term_months, open_date, maturity_date, rollover_mode, interest_payment_mode, status,
            early_withdrawal_rate_pct, reminder_enabled, reminder_days_before, note, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 1, 3, ?, ?, ?)`,
        )
        .bind(
          bankCode,
          bankName.slice(0, 80),
          bookName,
          accNum,
          principal,
          rate,
          termMonths,
          openDate,
          maturityDate,
          rolloverMode,
          interestPaymentMode,
          earlyRate,
          note,
          nowIso,
          nowIso,
        )
        .run();
      existingKeys.add(key);
      imported += 1;
    } catch (e) {
      skipped += 1;
      if (errors.length < 5) errors.push(`Dòng ${i + 2}: ${e instanceof Error ? e.message : 'Lỗi lưu sổ tiết kiệm'}`);
    }
  }

  return { imported, skipped, errors };
}
