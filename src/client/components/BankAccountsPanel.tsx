import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { VIETQR_BANKS } from '../../shared/banks';
import type { AccountBalanceSummary, BankAccountRecord, TransactionRecord } from '../../shared/types';
import { formatVND, normalizeAccountNumber } from '../../shared/vietqr';
import { api } from '../api';
import { CsvImportExportButtons } from './CsvImportExportButtons';
import { useToast } from './Toast';

interface BankAccountsPanelProps {
  refreshTrigger?: number;
  onChanged?: () => void;
  onInspectTransaction?: (id: number) => void;
}

type AccountTypeFilter = 'all' | 'bank' | 'ewallet';

function formatShortTxTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const vn = new Date(d.getTime() + 7 * 3600 * 1000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mi = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mi} · ${dd}/${mm}`;
}

export function BankAccountsPanel({ refreshTrigger = 0, onChanged, onInspectTransaction }: BankAccountsPanelProps) {
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [accountBalances, setAccountBalances] = useState<AccountBalanceSummary[]>([]);
  const [recentTransactions, setRecentTransactions] = useState<TransactionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<AccountTypeFilter>('all');
  const [search, setSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [newBankCode, setNewBankCode] = useState('VCB');
  const [newCustomBankCode, setNewCustomBankCode] = useState('');
  const [newCustomBankName, setNewCustomBankName] = useState('');
  const [newAccNum, setNewAccNum] = useState('');
  const [newHolder, setNewHolder] = useState('');
  const [newAccPrefix, setNewAccPrefix] = useState('DH');
  const [newAccAliases, setNewAccAliases] = useState('');
  const [newAccType, setNewAccType] = useState<'bank' | 'credit_card' | 'ewallet'>('bank');
  const [newCreditLimit, setNewCreditLimit] = useState('');
  const [newStmtDay, setNewStmtDay] = useState('25');
  const [newDueDay, setNewDueDay] = useState('10');
  const [newCashbackRate, setNewCashbackRate] = useState('');
  const [newCashbackCap, setNewCashbackCap] = useState('');
  const [newInitialBalance, setNewInitialBalance] = useState('');
  const [newMakeDefault, setNewMakeDefault] = useState(true);
  const [savingAcc, setSavingAcc] = useState(false);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);
  const [deleteAccWithTx, setDeleteAccWithTx] = useState(false);
  const [editingAliasAccId, setEditingAliasAccId] = useState<number | null>(null);
  const [editingAliasInput, setEditingAliasInput] = useState('');
  const [savingAliasId, setSavingAliasId] = useState<number | null>(null);
  const { notify } = useToast();

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const [accRes, dashRes, txRes] = await Promise.all([
        api.listBankAccounts(),
        api.dashboard().catch(() => null),
        api.listTransactions({ limit: 100 }).catch(() => null),
      ]);
      setAccounts(accRes.data || []);
      setAccountBalances(dashRes?.data?.account_summaries || []);
      setRecentTransactions(txRes?.data || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được danh sách tài khoản', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts, refreshTrigger]);

  const balanceByKey = useMemo(() => {
    const map = new Map<string, AccountBalanceSummary>();
    for (const b of accountBalances) {
      const code = (b.bank_code || '').toUpperCase();
      const num = normalizeAccountNumber(b.account_number || '');
      map.set(`${code}::${num}`, b);
    }
    return map;
  }, [accountBalances]);

  const getBalanceForAccount = useCallback(
    (acc: BankAccountRecord): AccountBalanceSummary | undefined => {
      const code = (acc.bank_code || '').toUpperCase();
      const num = normalizeAccountNumber(acc.account_number || '');
      const exact = balanceByKey.get(`${code}::${num}`);
      if (exact) return exact;
      if (num.length >= 4) {
        const tail = num.slice(-4);
        for (const b of accountBalances) {
          if ((b.bank_code || '').toUpperCase() !== code) continue;
          const bNum = normalizeAccountNumber(b.account_number || '');
          if (bNum && (bNum.endsWith(tail) || num.endsWith(bNum))) {
            return b;
          }
        }
      }
      return undefined;
    },
    [balanceByKey, accountBalances],
  );

  const bankAccounts = useMemo(
    () => accounts.filter((a) => a.account_type !== 'credit_card'),
    [accounts],
  );

  const bankCodeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of bankAccounts) {
      const code = (a.bank_code || '').toUpperCase();
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    return counts;
  }, [bankAccounts]);

  const getRecentTransactionsForAccount = useCallback(
    (acc: BankAccountRecord): TransactionRecord[] => {
      const code = (acc.bank_code || '').toUpperCase();
      const num = normalizeAccountNumber(acc.account_number || '');
      const tail = num.length >= 4 ? num.slice(-4) : '';
      const isSoleForBank = (bankCodeCounts.get(code) || 0) === 1;
      const matched: TransactionRecord[] = [];
      for (const tx of recentTransactions) {
        if ((tx.bank_code || '').toUpperCase() !== code) continue;
        const txNum = normalizeAccountNumber(tx.account_number || '');
        const isMatch =
          (num && txNum && txNum === num) ||
          (tail && txNum && (txNum.endsWith(tail) || num.endsWith(txNum))) ||
          (!txNum && isSoleForBank);
        if (isMatch) {
          matched.push(tx);
          if (matched.length >= 5) break;
        }
      }
      return matched;
    },
    [recentTransactions, bankCodeCounts],
  );

  const overview = useMemo(() => {
    let bankCount = 0;
    let ewalletCount = 0;
    let totalBalance = 0;
    let knownBalanceCount = 0;
    let todayCredit = 0;
    let todayDebit = 0;
    let todayCount = 0;
    let defaultAcc: BankAccountRecord | null = null;

    for (const a of bankAccounts) {
      if (a.is_default) defaultAcc = a;
      if (a.account_type === 'ewallet') ewalletCount += 1;
      else bankCount += 1;

      const bal = getBalanceForAccount(a);
      if (bal && bal.latest_balance !== null && Number.isFinite(bal.latest_balance)) {
        totalBalance += bal.latest_balance;
        knownBalanceCount += 1;
      }
      if (bal) {
        todayCredit += bal.today_credit || 0;
        todayDebit += bal.today_debit || 0;
        todayCount += bal.today_count || 0;
      }
    }

    if (!defaultAcc && bankAccounts.length > 0) {
      defaultAcc = bankAccounts[0];
    }

    return {
      bankCount,
      ewalletCount,
      totalBalance,
      knownBalanceCount,
      nonCardCount: bankAccounts.length,
      todayCredit,
      todayDebit,
      todayCount,
      defaultAcc,
    };
  }, [bankAccounts, getBalanceForAccount]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bankAccounts.filter((a) => {
      const normalizedType = a.account_type || 'bank';
      if (filterType !== 'all' && normalizedType !== filterType) return false;
      if (!q) return true;
      const hay = [
        a.bank_name,
        a.bank_code,
        a.account_number,
        a.account_holder,
        a.default_prefix,
        ...(a.aliases || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [bankAccounts, filterType, search]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAccNum = normalizeAccountNumber(newAccNum);
    const resolvedCode =
      newBankCode === '__CUSTOM__'
        ? newCustomBankCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
        : newBankCode;
    const resolvedName =
      newBankCode === '__CUSTOM__' ? newCustomBankName.trim() || resolvedCode : undefined;
    if (!resolvedCode || !cleanAccNum || !newHolder.trim()) {
      notify('Vui lòng nhập mã ngân hàng / ví, số tài khoản và tên chủ tài khoản', 'error');
      return;
    }
    setSavingAcc(true);
    try {
      const cleanPrefix = newAccPrefix.trim().toUpperCase() || 'DH';
      const res = await api.createBankAccount({
        bank_code: resolvedCode,
        bank_name: resolvedName,
        account_number: cleanAccNum,
        account_holder: newHolder.trim().toUpperCase(),
        default_prefix: cleanPrefix,
        aliases: newAccAliases,
        account_type: newAccType,
        credit_limit: newAccType === 'credit_card' ? Math.max(0, Number(newCreditLimit.replace(/[^\d]/g, '') || 0)) : 0,
        statement_day: newAccType === 'credit_card' ? Number(newStmtDay || 25) : null,
        payment_due_day: newAccType === 'credit_card' ? Number(newDueDay || 10) : null,
        cashback_rate_pct: newAccType === 'credit_card' ? Math.max(0, Number(newCashbackRate || 0)) : 0,
        cashback_cap_monthly: newAccType === 'credit_card' ? Math.max(0, Number(newCashbackCap.replace(/[^\d]/g, '') || 0)) : 0,
        initial_balance:
          newAccType !== 'credit_card' && newInitialBalance.trim() !== ''
            ? Math.round(Number(newInitialBalance.replace(/[^\d-]/g, '')) || 0)
            : undefined,
        is_default: accounts.length === 0 || newMakeDefault,
      });
      setAccounts(res.data);
      setNewAccNum('');
      setNewCustomBankCode('');
      setNewCustomBankName('');
      setNewHolder('');
      setNewAccAliases('');
      setNewAccType('bank');
      setNewCreditLimit('');
      setNewStmtDay('25');
      setNewDueDay('10');
      setNewCashbackRate('');
      setNewCashbackCap('');
      setNewInitialBalance('');
      setShowAddForm(false);
      await loadAccounts();
      onChanged?.();
      notify('Đã thêm tài khoản ngân hàng mới');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Thêm tài khoản thất bại', 'error');
    } finally {
      setSavingAcc(false);
    }
  };

  const handleSetDefaultAcc = async (id: number) => {
    try {
      const res = await api.setDefaultBankAccount(id);
      setAccounts(res.data);
      onChanged?.();
      notify('Đã đổi tài khoản mặc định');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật thất bại', 'error');
    }
  };

  const [editAccountNumber, setEditAccountNumber] = useState('');
  const [editOriginalAccountNumber, setEditOriginalAccountNumber] = useState('');
  const [editMigrateTransactions, setEditMigrateTransactions] = useState(true);
  const [editHolder, setEditHolder] = useState('');
  const [editPrefix, setEditPrefix] = useState('');
  const [editLatestBalance, setEditLatestBalance] = useState('');
  const [editOriginalBalance, setEditOriginalBalance] = useState('');

  const openEditAccount = (acc: BankAccountRecord) => {
    const bal = getBalanceForAccount(acc);
    const balStr =
      bal && bal.latest_balance !== null && Number.isFinite(bal.latest_balance)
        ? String(Math.round(bal.latest_balance))
        : '';
    setEditingAliasAccId(acc.id);
    setEditAccountNumber(acc.account_number || '');
    setEditOriginalAccountNumber(acc.account_number || '');
    setEditMigrateTransactions(true);
    setEditHolder(acc.account_holder || '');
    setEditPrefix(acc.default_prefix || 'DH');
    setEditingAliasInput((acc.aliases || []).join(', '));
    setEditLatestBalance(balStr);
    setEditOriginalBalance(balStr);
  };

  const handleSaveAccountEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingAliasAccId === null) return;
    const cleanAccNum = editAccountNumber.trim().replace(/\s+/g, '');
    if (cleanAccNum.length < 3) {
      notify('Số tài khoản phải có ít nhất 3 ký tự', 'error');
      return;
    }
    if (!editHolder.trim()) {
      notify('Vui lòng nhập tên chủ tài khoản', 'error');
      return;
    }
    const accNumChanged = cleanAccNum.toUpperCase() !== editOriginalAccountNumber.trim().toUpperCase();
    const cleanBalStr = editLatestBalance.replace(/[^\d-]/g, '');
    const balanceChanged = cleanBalStr !== '' && cleanBalStr !== editOriginalBalance;
    const targetBalance = balanceChanged ? Math.round(Number(cleanBalStr)) : undefined;
    if (balanceChanged && !Number.isFinite(targetBalance)) {
      notify('Số dư gần nhất không hợp lệ', 'error');
      return;
    }
    setSavingAliasId(editingAliasAccId);
    try {
      const res = await api.updateBankAccount(editingAliasAccId, {
        ...(accNumChanged ? { account_number: cleanAccNum, migrate_transactions: editMigrateTransactions } : {}),
        account_holder: editHolder.trim().toUpperCase(),
        default_prefix: editPrefix.trim().toUpperCase() || 'DH',
        aliases: editingAliasInput,
        ...(balanceChanged ? { latest_balance: targetBalance } : {}),
      });
      setAccounts(res.data);
      setEditingAliasAccId(null);
      if (balanceChanged || accNumChanged) {
        await loadAccounts();
      }
      onChanged?.();
      const migrated = res.migrated_transactions || 0;
      notify(
        accNumChanged
          ? migrated > 0
            ? `Đã đổi số tài khoản & đồng bộ ${migrated} giao dịch cũ`
            : 'Đã cập nhật số tài khoản & làm mới liên kết số dư'
          : balanceChanged
            ? 'Đã cập nhật thông tin & số dư tài khoản'
            : 'Đã cập nhật thông tin tài khoản ngân hàng',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật tài khoản thất bại', 'error');
    } finally {
      setSavingAliasId(null);
    }
  };

  const handleDeleteAcc = async (id: number) => {
    try {
      const res = await api.deleteBankAccount(id, deleteAccWithTx);
      const delCount = res.data?.deleted_transactions || 0;
      setConfirmDelId(null);
      setDeleteAccWithTx(false);
      const refreshed = await api.listBankAccounts();
      setAccounts(refreshed.data);
      onChanged?.();
      notify(
        deleteAccWithTx
          ? `Đã xoá tài khoản và ${delCount} giao dịch liên quan`
          : 'Đã xoá tài khoản khỏi danh bạ (giữ nguyên giao dịch)',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá tài khoản thất bại', 'error');
    }
  };

  const editingAccount = useMemo(
    () => (editingAliasAccId !== null ? accounts.find((a) => a.id === editingAliasAccId) || null : null),
    [accounts, editingAliasAccId],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Unified Header + 2x2/4-col Metric Strip + Filter Bar */}
      <section className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Landmark size={17} aria-hidden="true" />
              <span>Quản lý tài khoản ngân hàng</span>
            </h2>
            <p className="panel-subtitle" style={{ margin: '3px 0 0' }}>
              Theo dõi số dư ghi nhận, dòng tiền thu/chi hôm nay, thiết lập tài khoản mặc định cho VietQR, Link thanh toán và alias tự khớp.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <CsvImportExportButtons
              exportUrl={api.exportBankAccountsCsvUrl()}
              onImportCsv={api.importBankAccountsCsv}
              onImported={() => {
                void loadAccounts();
                onChanged?.();
              }}
              entityLabel="tài khoản ngân hàng"
            />
            <button type="button" className="btn btn-sm" onClick={() => void loadAccounts()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowAddForm(true)}
            >
              <Plus size={14} aria-hidden="true" />
              <span>Thêm tài khoản</span>
            </button>
          </div>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="metric-strip" style={{ marginBottom: 0 }}>
            <div className="metric-cell">
              <div className="metric-label">
                <span>Tổng số dư TK</span>
                <Wallet size={15} style={{ color: 'var(--brand)' }} aria-hidden="true" />
              </div>
              <div className="metric-value" style={{ color: 'var(--brand-ink)' }}>
                {overview.knownBalanceCount > 0 ? formatVND(overview.totalBalance) : '—'}
              </div>
              <div className="metric-foot">
                {overview.knownBalanceCount}/{overview.nonCardCount} TK có biến động số dư
              </div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Số tài khoản</span>
                <Landmark size={15} style={{ color: 'var(--ink-secondary)' }} aria-hidden="true" />
              </div>
              <div className="metric-value">{bankAccounts.length}</div>
              <div className="metric-foot">
                {overview.bankCount} NH
                {overview.ewalletCount > 0 ? ` · ${overview.ewalletCount} ví` : ''}
              </div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Thu hôm nay</span>
                <ArrowDownLeft size={15} style={{ color: 'var(--emerald-ink)' }} aria-hidden="true" />
              </div>
              <div className="metric-value" style={{ color: 'var(--emerald-ink)' }}>
                +{formatVND(overview.todayCredit)}
              </div>
              <div className="metric-foot">{overview.todayCount} giao dịch hôm nay</div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Chi hôm nay</span>
                <ArrowUpRight size={15} style={{ color: 'var(--danger)' }} aria-hidden="true" />
              </div>
              <div
                className="metric-value"
                style={{ color: overview.todayDebit > 0 ? 'var(--danger)' : undefined }}
              >
                -{formatVND(overview.todayDebit)}
              </div>
              <div className="metric-foot">
                {overview.defaultAcc ? `Mặc định: ${overview.defaultAcc.bank_name}` : 'Chưa đặt mặc định'}
              </div>
            </div>
          </div>

          {bankAccounts.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="segmented" role="tablist" aria-label="Lọc loại tài khoản">
                <button
                  type="button"
                  className={filterType === 'all' ? 'is-active' : ''}
                  onClick={() => setFilterType('all')}
                >
                  Tất cả ({bankAccounts.length})
                </button>
                <button
                  type="button"
                  className={filterType === 'bank' ? 'is-active' : ''}
                  onClick={() => setFilterType('bank')}
                >
                  Ngân hàng ({overview.bankCount})
                </button>
                {overview.ewalletCount > 0 && (
                  <button
                    type="button"
                    className={filterType === 'ewallet' ? 'is-active' : ''}
                    onClick={() => setFilterType('ewallet')}
                  >
                    Ví ĐT ({overview.ewalletCount})
                  </button>
                )}
              </div>

              <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 280 }}>
                <Search
                  size={14}
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--ink-muted)',
                  }}
                />
                <input
                  type="search"
                  className="input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm ngân hàng, STK, alias..."
                  style={{ paddingLeft: 30, height: 34 }}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Add Account Popup Modal */}
      {showAddForm && createPortal(
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Thêm tài khoản ngân hàng mới"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddForm(false);
          }}
        >
          <div className="modal-card" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>Thêm tài khoản ngân hàng mới</h3>
                <p className="panel-subtitle" style={{ margin: '2px 0 0' }}>
                  Thiết lập 1 lần — QR Quầy, Link thanh toán và VietQR sẽ tự chọn tài khoản mặc định.
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setShowAddForm(false)} aria-label="Đóng">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleAddAccount}>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Ngân hàng / Ví</span>
                  <select
                    className="select"
                    value={newBankCode}
                    onChange={(e) => setNewBankCode(e.target.value)}
                  >
                    {VIETQR_BANKS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.shortName} ({b.code})
                      </option>
                    ))}
                    <option value="__CUSTOM__">+ Nhập ngân hàng / ví khác...</option>
                  </select>
                </label>
                {newBankCode === '__CUSTOM__' && (
                  <>
                    <label className="field">
                      <span className="field-label">Mã ngân hàng / ví</span>
                      <input
                        className="input mono"
                        placeholder="VD: MOMO, ZALOPAY, FE_CREDIT"
                        value={newCustomBankCode}
                        onChange={(e) => setNewCustomBankCode(e.target.value.toUpperCase())}
                        required
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Tên hiển thị</span>
                      <input
                        className="input"
                        placeholder="VD: Ví MoMo, ZaloPay"
                        value={newCustomBankName}
                        onChange={(e) => setNewCustomBankName(e.target.value)}
                      />
                    </label>
                  </>
                )}
                <label className="field">
                  <span className="field-label">Số tài khoản / 4 số cuối</span>
                  <input
                    className="input mono"
                    placeholder="Nhập số tài khoản..."
                    value={newAccNum}
                    onChange={(e) => setNewAccNum(e.target.value)}
                    required
                  />
                </label>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Tên chủ tài khoản (viết hoa không dấu)</span>
                  <input
                    className="input"
                    placeholder="NGUYEN VAN A"
                    value={newHolder}
                    onChange={(e) => setNewHolder(e.target.value.toUpperCase())}
                    required
                  />
                </label>
                <label className="field">
                  <span className="field-label">Tiền tố mã đơn cho TK này</span>
                  <input
                    className="input mono"
                    placeholder="DH"
                    value={newAccPrefix}
                    onChange={(e) => setNewAccPrefix(e.target.value.toUpperCase())}
                    maxLength={12}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Loại tài khoản</span>
                  <select
                    className="select"
                    value="bank"
                    disabled
                    aria-label="Loại tài khoản ngân hàng"
                  >
                    <option value="bank">Tài khoản ngân hàng</option>
                  </select>
                </label>
                {newAccType !== 'credit_card' && (
                  <label className="field">
                    <span className="field-label">Số dư hiện tại / ban đầu (VNĐ)</span>
                    <input
                      className="input mono"
                      inputMode="numeric"
                      placeholder="VD: 0 hoặc 5000000"
                      value={newInitialBalance}
                      onChange={(e) => setNewInitialBalance(e.target.value.replace(/[^\d-]/g, ''))}
                    />
                  </label>
                )}
              </div>

              {newAccType === 'credit_card' && (
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Hạn mức thẻ (VNĐ)</span>
                    <input
                      className="input mono"
                      type="number"
                      min="0"
                      step="100000"
                      placeholder="VD: 50000000"
                      value={newCreditLimit}
                      onChange={(e) => setNewCreditLimit(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Ngày chốt sao kê (1–31)</span>
                    <input
                      className="input mono"
                      type="number"
                      min="1"
                      max="31"
                      value={newStmtDay}
                      onChange={(e) => setNewStmtDay(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Ngày hạn thanh toán (1–31)</span>
                    <input
                      className="input mono"
                      type="number"
                      min="1"
                      max="31"
                      value={newDueDay}
                      onChange={(e) => setNewDueDay(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Hoàn tiền mặc định (%)</span>
                    <input
                      className="input mono"
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      placeholder="VD: 1.5"
                      value={newCashbackRate}
                      onChange={(e) => setNewCashbackRate(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Trần hoàn tiền / kỳ (VNĐ, 0 = không giới hạn)</span>
                    <input
                      className="input mono"
                      type="number"
                      min="0"
                      step="50000"
                      placeholder="VD: 300000"
                      value={newCashbackCap}
                      onChange={(e) => setNewCashbackCap(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <label className="field">
                <span className="field-label">Alias / Tên gọi tắt (cách nhau bằng dấu phẩy — tự map khi thông báo hoặc ghi nhanh dùng chữ)</span>
                <input
                  className="input"
                  placeholder="VD: Vi chinh, Quy chung, Chi tieu"
                  value={newAccAliases}
                  onChange={(e) => setNewAccAliases(e.target.value)}
                />
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={accounts.length === 0 || newMakeDefault}
                  onChange={(e) => setNewMakeDefault(e.target.checked)}
                />
                <span>Đặt làm tài khoản mặc định ngay khi thêm</span>
              </label>
            </div>
              <div className="modal-footer">
                <button type="button" className="btn" onClick={() => setShowAddForm(false)}>
                  Huỷ
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingAcc}>
                  <Plus size={14} aria-hidden="true" />
                  <span>{savingAcc ? 'Đang lưu...' : 'Lưu tài khoản'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body,
      )}

      {/* Accounts Responsive Grid */}
      {loading && accounts.length === 0 ? (
        <div className="panel" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
          Đang tải danh sách tài khoản...
        </div>
      ) : accounts.length === 0 ? (
        <div className="panel" style={{ padding: 28, textAlign: 'center' }}>
          <Landmark size={34} strokeWidth={1.6} style={{ color: 'var(--ink-muted)', marginBottom: 8 }} />
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Chưa có tài khoản ngân hàng nào</div>
          <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 14 }}>
            Thêm ít nhất 1 tài khoản để dùng QR Quầy, Link thanh toán và theo dõi biến động số dư.
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowAddForm(true)}>
            <Plus size={14} aria-hidden="true" />
            <span>Thêm tài khoản ngay</span>
          </button>
        </div>
      ) : filteredAccounts.length === 0 ? (
        <div className="panel" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
          Không tìm thấy tài khoản nào khớp bộ lọc hiện tại.
        </div>
      ) : (
        <div className="card-grid-responsive">
          {filteredAccounts.map((a) => {
            const isDefault = Boolean(a.is_default) || (accounts.every((x) => !x.is_default) && accounts[0]?.id === a.id);
            const bal = getBalanceForAccount(a);
            const lastTxLabel = formatShortTxTime(bal?.last_tx_at);

            return (
              <div
                key={a.id}
                className="panel"
                style={{
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  minWidth: 0,
                  maxWidth: '100%',
                  border: isDefault ? '1.5px solid var(--brand)' : undefined,
                }}
              >
                {/* Card Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15 }}>{a.bank_name}</strong>
                      <span className="mono" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        {a.account_number}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                      {a.account_holder}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 0 }}>
                    <span className="badge badge-brand mono">{a.default_prefix}*</span>
                    {a.account_type === 'credit_card' && <span className="badge badge-warning">Thẻ TD</span>}
                    {a.account_type === 'ewallet' && <span className="badge badge-neutral">Ví ĐT</span>}
                    {isDefault && (
                      <span className="badge badge-success">
                        <CheckCircle2 size={11} aria-hidden="true" />
                        <span>Mặc định</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Balance & Today Activity Mini Grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                    gap: 8,
                    padding: '9px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-well)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Số dư gần nhất</div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 14.5,
                        fontWeight: 700,
                        marginTop: 2,
                        overflowWrap: 'anywhere',
                        color:
                          bal && bal.latest_balance !== null
                            ? 'var(--brand-ink)'
                            : 'var(--ink-muted)',
                      }}
                    >
                      {bal && bal.latest_balance !== null ? formatVND(bal.latest_balance) : 'Chưa có'}
                    </div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      {bal && bal.today_count > 0 ? `Hôm nay (${bal.today_count} GD)` : 'GD gần nhất'}
                    </div>
                    <div className="mono" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 3, overflowWrap: 'anywhere' }}>
                      {bal && (bal.today_credit > 0 || bal.today_debit > 0) ? (
                        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                          {bal.today_credit > 0 && (
                            <span style={{ color: 'var(--emerald-ink)' }}>+{formatVND(bal.today_credit)}</span>
                          )}
                          {bal.today_debit > 0 && (
                            <span style={{ color: 'var(--danger)' }}>-{formatVND(bal.today_debit)}</span>
                          )}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
                          {lastTxLabel || 'Chưa phát sinh'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Alias Section */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  {a.aliases && a.aliases.length > 0 ? (
                    a.aliases.map((al) => (
                      <span key={al} className="badge badge-neutral" style={{ fontSize: '11px' }}>
                        Alias: {al}
                      </span>
                    ))
                  ) : (
                    <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>Chưa gắn alias</span>
                  )}
                </div>

                {/* Quick Recent Transactions */}
                {(() => {
                  const accRecentTxs = getRecentTransactionsForAccount(a);
                  if (accRecentTxs.length === 0) return null;
                  return (
                    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 9 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 5 }}>
                        Giao dịch gần đây
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {accRecentTxs.map((tx) => (
                          <button
                            key={tx.id}
                            type="button"
                            onClick={() => onInspectTransaction?.(tx.id)}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              padding: '5px 7px',
                              borderRadius: 7,
                              border: 'none',
                              background: 'transparent',
                              cursor: onInspectTransaction ? 'pointer' : 'default',
                              textAlign: 'left',
                              width: '100%',
                              color: 'inherit',
                            }}
                          >
                            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                              <span
                                style={{
                                  fontSize: 12.5,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {tx.note ? `🗒️ ${tx.note}` : tx.description || '(Không có nội dung)'}
                              </span>
                              <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                                {formatShortTxTime(tx.transaction_date)}
                              </span>
                            </span>
                            <span
                              className="mono"
                              style={{
                                fontSize: 12.5,
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                                color: tx.transaction_type === 'debit' ? 'var(--danger)' : 'var(--emerald-ink)',
                              }}
                            >
                              {tx.transaction_type === 'debit' ? '-' : '+'}
                              {formatVND(tx.amount)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Card Footer Actions */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                    paddingTop: 8,
                    marginTop: 'auto',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    {!isDefault ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleSetDefaultAcc(a.id)}
                      >
                        <Star size={13} aria-hidden="true" />
                        <span>Đặt mặc định</span>
                      </button>
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        {lastTxLabel ? `Cập nhật: ${lastTxLabel}` : 'Tài khoản nhận mặc định'}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => openEditAccount(a)}
                      title="Sửa tài khoản"
                      aria-label={`Sửa tài khoản ${a.account_number}`}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      <span>Sửa</span>
                    </button>
                    {confirmDelId !== a.id ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setDeleteAccWithTx(false);
                          setConfirmDelId(a.id);
                        }}
                        aria-label={`Xoá tài khoản ${a.account_number}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    ) : (
                      <>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                          <input
                            type="checkbox"
                            checked={deleteAccWithTx}
                            onChange={(e) => setDeleteAccWithTx(e.target.checked)}
                          />
                          <span>Xoá cả GD</span>
                        </label>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => void handleDeleteAcc(a.id)}
                        >
                          Xoá?
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setConfirmDelId(null);
                            setDeleteAccWithTx(false);
                          }}
                        >
                          Huỷ
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Account Popup Modal */}
      {editingAccount && createPortal(
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Sửa tài khoản ngân hàng"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingAliasAccId(null);
          }}
        >
          <div className="modal-card" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  Sửa tài khoản {editingAccount.bank_name} · {editingAccount.account_number}
                </h3>
              </div>
              <button type="button" className="icon-btn" onClick={() => setEditingAliasAccId(null)} aria-label="Đóng">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="modal-body">
              <form onSubmit={(e) => void handleSaveAccountEdit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="field">
                  <span className="field-label">Số tài khoản / Mã tài khoản</span>
                  <input
                    className="input mono"
                    placeholder="VD: 19036688999011 hoặc mã tài khoản"
                    value={editAccountNumber}
                    onChange={(e) => setEditAccountNumber(e.target.value.replace(/\s+/g, '').toUpperCase())}
                    maxLength={40}
                    required
                  />
                  <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                    Kiểm tra kỹ chữ <code>O</code> và số <code>0</code> để tự khớp giao dịch từ ngân hàng/webhook.
                  </span>
                </label>
                {editAccountNumber.trim().toUpperCase() !== editOriginalAccountNumber.trim().toUpperCase() && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-well)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: 12.5,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      style={{ marginTop: 2 }}
                      checked={editMigrateTransactions}
                      onChange={(e) => setEditMigrateTransactions(e.target.checked)}
                    />
                    <span>
                      <strong>Đồng bộ giao dịch &amp; link thanh toán cũ</strong> từ{' '}
                      <code className="mono">{editOriginalAccountNumber}</code> sang{' '}
                      <code className="mono">{editAccountNumber.trim().toUpperCase()}</code>
                    </span>
                  </label>
                )}
                <label className="field">
                  <span className="field-label">Tên chủ tài khoản (viết hoa không dấu)</span>
                  <input
                    className="input"
                    placeholder="NGUYEN VAN A"
                    value={editHolder}
                    onChange={(e) => setEditHolder(e.target.value.toUpperCase())}
                    required
                  />
                </label>
                <label className="field">
                  <span className="field-label">Tiền tố mã đơn cho TK này</span>
                  <input
                    className="input mono"
                    placeholder="DH"
                    value={editPrefix}
                    onChange={(e) => setEditPrefix(e.target.value.toUpperCase())}
                    maxLength={12}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Alias / Tên gọi tắt (cách nhau bằng dấu phẩy)</span>
                  <input
                    className="input"
                    placeholder="VD: Vi chinh, Quy chung, Chi tieu"
                    value={editingAliasInput}
                    onChange={(e) => setEditingAliasInput(e.target.value)}
                  />
                </label>
                {editingAccount.account_type !== 'credit_card' && (
                  <label className="field">
                    <span className="field-label">Số dư gần nhất / hiện tại (VNĐ)</span>
                    <input
                      className="input mono"
                      inputMode="numeric"
                      placeholder="VD: 0 hoặc 5000000"
                      value={editLatestBalance}
                      onChange={(e) => setEditLatestBalance(e.target.value.replace(/[^\d-]/g, ''))}
                    />
                    <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                      Nếu thay đổi, hệ thống tự ghi 1 bút toán đối soát (ẩn khỏi báo cáo thu chi) để cập nhật số dư thực tế ngay lập tức.
                    </span>
                  </label>
                )}
                <div className="modal-footer">
                  <button type="button" className="btn btn-sm" onClick={() => setEditingAliasAccId(null)}>
                    Huỷ
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={savingAliasId === editingAccount.id}>
                    {savingAliasId === editingAccount.id ? 'Đang lưu...' : 'Lưu thay đổi'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
