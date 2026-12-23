import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  Smartphone,
  Edit3,
  ExternalLink,
  Link2,
  List,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Unlink,
  Wallet,
  X,
} from 'lucide-react';
import { toVnDateString } from '../../shared/savings';
import type {
  BankAccountRecord,
  TransactionRecord,
  WalletSummary,
  WalletTransferEndpointKind,
  WalletType,
  WalletsOverviewResponse,
} from '../../shared/types';
import { formatVND } from '../../shared/vietqr';
import {
  WALLET_PROVIDER_PRESETS,
  WALLET_TYPE_LABELS,
  findWalletProvider,
} from '../../shared/wallets';
import { api } from '../api';
import { CsvImportExportButtons } from '../components/CsvImportExportButtons';
import type { ToastTone } from '../components/Toast';

interface WalletsViewProps {
  refreshTrigger?: number;
  onTransactionCreated?: () => void;
  onInspectTransaction?: (id: number) => void;
  notify: (msg: string, type?: ToastTone) => void;
}

interface WalletFormState {
  name: string;
  provider_code: string;
  wallet_type: WalletType;
  account_ref: string;
  initial_balance: string;
  color: string;
  is_default: boolean;
  is_archived: boolean;
  note: string;
}

function defaultWalletForm(): WalletFormState {
  return {
    name: '',
    provider_code: 'MOMO',
    wallet_type: 'ewallet',
    account_ref: '',
    initial_balance: '0',
    color: '#a50064',
    is_default: false,
    is_archived: false,
    note: '',
  };
}

function encodeEndpoint(kind: WalletTransferEndpointKind, id: number): string {
  return `${kind}:${id}`;
}

function decodeEndpoint(val: string): { kind: WalletTransferEndpointKind; id: number } | null {
  const [kind, rawId] = val.split(':');
  const id = Number(rawId);
  if ((kind === 'wallet' || kind === 'bank_account') && Number.isInteger(id) && id > 0) {
    return { kind, id };
  }
  return null;
}

export default function WalletsView({
  refreshTrigger,
  onTransactionCreated,
  onInspectTransaction,
  notify,
}: WalletsViewProps) {
  const [data, setData] = useState<WalletsOverviewResponse | null>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<'all' | 'cash' | 'ewallet' | 'fund' | 'archived'>(() => {
    try {
      const saved = window.localStorage.getItem('pp_wallets_filter_type');
      return saved === 'all' || saved === 'cash' || saved === 'ewallet' || saved === 'fund' || saved === 'archived'
        ? saved
        : 'all';
    } catch {
      return 'all';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('pp_wallets_filter_type', filterType);
    } catch {
      // ignore storage errors
    }
  }, [filterType]);
  const [search, setSearch] = useState('');

  // Create / Edit Wallet modal
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [editingWalletId, setEditingWalletId] = useState<number | null>(null);
  const [walletForm, setWalletForm] = useState<WalletFormState>(() => defaultWalletForm());
  const [savingWallet, setSavingWallet] = useState(false);

  // Transfer modal
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [fromEndpoint, setFromEndpoint] = useState('');
  const [toEndpoint, setToEndpoint] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferFee, setTransferFee] = useState('');
  const [transferDate, setTransferDate] = useState(() => toVnDateString());
  const [transferNote, setTransferNote] = useState('');
  const [submittingTransfer, setSubmittingTransfer] = useState(false);

  // Quick Wallet Transaction modal
  const [quickTxWallet, setQuickTxWallet] = useState<WalletSummary | null>(null);
  const [quickTxType, setQuickTxType] = useState<'debit' | 'credit'>('debit');
  const [quickTxAmount, setQuickTxAmount] = useState('');
  const [quickTxDate, setQuickTxDate] = useState(() => toVnDateString());
  const [quickTxDesc, setQuickTxDesc] = useState('');
  const [quickTxExclude, setQuickTxExclude] = useState(false);
  const [savingQuickTx, setSavingQuickTx] = useState(false);

  // Wallet Ledger & Link Old Transactions modal
  const [ledgerWallet, setLedgerWallet] = useState<WalletSummary | null>(null);
  const [ledgerTxs, setLedgerTxs] = useState<TransactionRecord[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [linkCandidates, setLinkCandidates] = useState<TransactionRecord[]>([]);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkingBusyId, setLinkingBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [wRes, bRes] = await Promise.all([api.listWallets(), api.listBankAccounts()]);
      setData(wRes.data);
      setBankAccounts((bRes.data || []).filter((a) => a.account_type !== 'credit_card'));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được danh sách ví', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const activeWallets = useMemo(
    () => (data?.wallets || []).filter((w) => !w.wallet.is_archived),
    [data],
  );

  const filteredWallets = useMemo(() => {
    const list = data?.wallets || [];
    const q = search.trim().toLowerCase();
    return list.filter((item) => {
      const w = item.wallet;
      if (filterType === 'archived') {
        if (!w.is_archived) return false;
      } else {
        if (w.is_archived) return false;
        if (filterType !== 'all' && w.wallet_type !== filterType) return false;
      }
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        w.provider_code.toLowerCase().includes(q) ||
        w.account_ref.toLowerCase().includes(q) ||
        w.note.toLowerCase().includes(q)
      );
    });
  }, [data, filterType, search]);

  // Load wallet ledger when modal opens
  const loadLedger = useCallback(async (walletId: number) => {
    setLedgerLoading(true);
    try {
      const res = await api.listWalletTransactions(walletId, 50);
      setLedgerTxs(res.data || []);
    } catch {
      setLedgerTxs([]);
    } finally {
      setLedgerLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ledgerWallet) return;
    void loadLedger(ledgerWallet.wallet.id);
  }, [ledgerWallet, loadLedger]);

  // Debounced search for old transactions to link into ledgerWallet
  useEffect(() => {
    if (!ledgerWallet) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setLinkLoading(true);
      try {
        const res = await api.listTransactions({
          search: linkSearch.trim() || undefined,
          limit: 15,
          page: 1,
        });
        if (active) {
          setLinkCandidates((res.data || []).filter((tx) => tx.wallet_id !== ledgerWallet.wallet.id));
        }
      } catch {
        if (active) setLinkCandidates([]);
      } finally {
        if (active) setLinkLoading(false);
      }
    }, 280);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [ledgerWallet, linkSearch]);

  const openCreateWallet = () => {
    setEditingWalletId(null);
    setWalletForm(defaultWalletForm());
    setWalletModalOpen(true);
  };

  const openEditWallet = (item: WalletSummary) => {
    const w = item.wallet;
    setEditingWalletId(w.id);
    setWalletForm({
      name: w.name,
      provider_code: w.provider_code,
      wallet_type: w.wallet_type,
      account_ref: w.account_ref,
      initial_balance: String(w.initial_balance),
      color: w.color,
      is_default: w.is_default,
      is_archived: w.is_archived,
      note: w.note,
    });
    setWalletModalOpen(true);
  };

  const openTransferModal = (defaultFrom?: { kind: WalletTransferEndpointKind; id: number }) => {
    const firstFrom = defaultFrom
      ? encodeEndpoint(defaultFrom.kind, defaultFrom.id)
      : activeWallets[0]
        ? encodeEndpoint('wallet', activeWallets[0].wallet.id)
        : bankAccounts[0]
          ? encodeEndpoint('bank_account', bankAccounts[0].id)
          : '';

    const allEndpoints: string[] = [
      ...activeWallets.map((w) => encodeEndpoint('wallet', w.wallet.id)),
      ...bankAccounts.map((a) => encodeEndpoint('bank_account', a.id)),
    ];
    const firstTo = allEndpoints.find((ep) => ep !== firstFrom) || '';

    setFromEndpoint(firstFrom);
    setToEndpoint(firstTo);
    setTransferAmount('');
    setTransferFee('');
    setTransferDate(toVnDateString());
    setTransferNote('');
    setTransferModalOpen(true);
  };

  const openQuickTxModal = (item: WalletSummary, direction: 'debit' | 'credit' = 'debit') => {
    setQuickTxWallet(item);
    setQuickTxType(direction);
    setQuickTxAmount('');
    setQuickTxDate(toVnDateString());
    setQuickTxDesc('');
    setQuickTxExclude(false);
  };

  const handleSaveWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletForm.name.trim()) {
      notify('Vui lòng nhập tên ví', 'error');
      return;
    }
    const initBal = Number(walletForm.initial_balance.replace(/[^\d-]/g, '')) || 0;
    setSavingWallet(true);
    try {
      const payload = {
        name: walletForm.name.trim(),
        provider_code: walletForm.provider_code,
        wallet_type: walletForm.wallet_type,
        account_ref: walletForm.account_ref.trim(),
        initial_balance: initBal,
        color: walletForm.color,
        is_default: walletForm.is_default,
        note: walletForm.note.trim(),
      };
      if (editingWalletId) {
        await api.updateWallet(editingWalletId, { ...payload, is_archived: walletForm.is_archived });
        notify('Đã cập nhật ví', 'ok');
      } else {
        await api.createWallet(payload);
        notify('Đã tạo ví mới', 'ok');
      }
      setWalletModalOpen(false);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu ví thất bại', 'error');
    } finally {
      setSavingWallet(false);
    }
  };

  const handleDeleteWallet = async (item: WalletSummary) => {
    if (
      !window.confirm(
        `Xóa ví "${item.wallet.name}"? Các giao dịch đã liên kết sẽ được giữ nguyên trong sổ giao dịch (chỉ gỡ liên kết ví).`,
      )
    ) {
      return;
    }
    try {
      await api.deleteWallet(item.wallet.id);
      notify('Đã xóa ví', 'ok');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xóa ví thất bại', 'error');
    }
  };

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const from = decodeEndpoint(fromEndpoint);
    const to = decodeEndpoint(toEndpoint);
    if (!from || !to) {
      notify('Vui lòng chọn nguồn chuyển và đích nhận', 'error');
      return;
    }
    if (from.kind === to.kind && from.id === to.id) {
      notify('Nguồn chuyển và đích nhận không được trùng nhau', 'error');
      return;
    }
    const amt = Number(transferAmount.replace(/[^\d]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Số tiền điều chuyển phải lớn hơn 0', 'error');
      return;
    }
    const fee = Number(transferFee.replace(/[^\d]/g, '')) || 0;
    setSubmittingTransfer(true);
    try {
      await api.createWalletTransfer({
        from_kind: from.kind,
        from_id: from.id,
        to_kind: to.kind,
        to_id: to.id,
        amount: amt,
        fee,
        transfer_date: transferDate,
        note: transferNote.trim() || undefined,
      });
      notify(`Đã điều chuyển ${formatVND(amt)} thành công`, 'ok');
      onTransactionCreated?.();
      setTransferModalOpen(false);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Điều chuyển thất bại', 'error');
    } finally {
      setSubmittingTransfer(false);
    }
  };

  const handleDeleteTransfer = async (id: number) => {
    if (
      !window.confirm(
        'Hoàn tác lệnh điều chuyển này? Các giao dịch đối ứng (ra/vào/phí) gắn với lệnh này cũng sẽ bị xóa để số dư ví khôi phục chính xác.',
      )
    ) {
      return;
    }
    try {
      await api.deleteWalletTransfer(id, true);
      notify('Đã hoàn tác lệnh điều chuyển', 'ok');
      onTransactionCreated?.();
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Hoàn tác thất bại', 'error');
    }
  };

  const handleSubmitQuickTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTxWallet) return;
    const amt = Number(quickTxAmount.replace(/[^\d]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Số tiền phải lớn hơn 0', 'error');
      return;
    }
    setSavingQuickTx(true);
    try {
      await api.createWalletTransaction(quickTxWallet.wallet.id, {
        transaction_type: quickTxType,
        amount: amt,
        description: quickTxDesc.trim() || undefined,
        transaction_date: `${quickTxDate}T09:00:00+07:00`,
        exclude_from_report: quickTxExclude,
      });
      notify(
        `Đã ghi ${quickTxType === 'credit' ? 'thu' : 'chi'} ${formatVND(amt)} cho "${quickTxWallet.wallet.name}"`,
        'ok',
      );
      onTransactionCreated?.();
      setQuickTxWallet(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ghi giao dịch thất bại', 'error');
    } finally {
      setSavingQuickTx(false);
    }
  };

  const handleLinkAction = async (txId: number, action: 'link' | 'unlink') => {
    if (!ledgerWallet) return;
    setLinkingBusyId(txId);
    try {
      const res = await api.linkTransactionsToWallet(ledgerWallet.wallet.id, [txId], action);
      setLedgerWallet(res.data.wallet);
      await Promise.all([loadLedger(ledgerWallet.wallet.id), load()]);
      setLinkCandidates((prev) =>
        action === 'link' ? prev.filter((t) => t.id !== txId) : prev,
      );
      notify(action === 'link' ? `Đã gắn GD #${txId} vào ví` : `Đã gỡ GD #${txId} khỏi ví`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Thao tác liên kết thất bại', 'error');
    } finally {
      setLinkingBusyId(null);
    }
  };

  const summary = data?.summary;
  const totalEndpointsCount = activeWallets.length + bankAccounts.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Unified Header + 2x2/4-col Metric Strip */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Wallet size={17} aria-hidden="true" />
              <span>Quản lý ví tiền &amp; Ví điện tử</span>
            </h2>
            <p className="panel-subtitle" style={{ margin: '3px 0 0' }}>
              Theo dõi số dư tiền mặt, MoMo, ZaloPay, quỹ riêng, tự khớp giao dịch và điều chuyển nội bộ không tính trùng.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <CsvImportExportButtons
              exportUrl={api.exportWalletsCsvUrl()}
              onImportCsv={api.importWalletsCsv}
              onImported={() => void load()}
              entityLabel="ví"
            />
            <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => openTransferModal()}
              disabled={totalEndpointsCount < 2}
              title={
                totalEndpointsCount < 2
                  ? 'Cần ít nhất 2 nguồn tiền (ví hoặc tài khoản ngân hàng) để điều chuyển'
                  : 'Điều chuyển giữa các ví và tài khoản ngân hàng'
              }
            >
              <ArrowLeftRight size={14} aria-hidden="true" />
              <span>Điều chuyển</span>
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreateWallet}>
              <Plus size={14} aria-hidden="true" />
              <span>Thêm ví</span>
            </button>
          </div>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="metric-strip" style={{ marginBottom: 0 }}>
            <div className="metric-cell">
              <div className="metric-label">
                <span>Tổng số dư ví</span>
                <Wallet size={15} style={{ color: 'var(--brand)' }} aria-hidden="true" />
              </div>
              <div className="metric-value" style={{ color: 'var(--brand-ink)' }}>
                {formatVND(summary?.total_balance || 0)}
              </div>
              <div className="metric-foot">{summary?.active_count || 0} ví đang sử dụng</div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Tiền mặt</span>
                <Banknote size={15} style={{ color: 'var(--emerald-ink)' }} aria-hidden="true" />
              </div>
              <div className="metric-value" style={{ color: 'var(--emerald-ink)' }}>
                {formatVND(summary?.cash_balance || 0)}
              </div>
              <div className="metric-foot">Tiền mặt, két, tiền lẻ</div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Ví điện tử</span>
                <Smartphone size={15} style={{ color: 'var(--ink-secondary)' }} aria-hidden="true" />
              </div>
              <div className="metric-value">{formatVND(summary?.ewallet_balance || 0)}</div>
              <div className="metric-foot">MoMo, ZaloPay, ShopeePay</div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Quỹ riêng</span>
                <ArrowLeftRight size={15} style={{ color: 'var(--ink-secondary)' }} aria-hidden="true" />
              </div>
              <div className="metric-value">{formatVND(summary?.fund_balance || 0)}</div>
              <div className="metric-foot">{summary?.transfer_count || 0} lệnh điều chuyển</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
            <div className="segmented" role="tablist" aria-label="Lọc loại ví">
              <button
                type="button"
                className={filterType === 'all' ? 'is-active' : ''}
                onClick={() => setFilterType('all')}
              >
                Đang dùng ({summary?.active_count || 0})
              </button>
              <button
                type="button"
                className={filterType === 'cash' ? 'is-active' : ''}
                onClick={() => setFilterType('cash')}
              >
                Tiền mặt
              </button>
              <button
                type="button"
                className={filterType === 'ewallet' ? 'is-active' : ''}
                onClick={() => setFilterType('ewallet')}
              >
                Ví điện tử
              </button>
              <button
                type="button"
                className={filterType === 'fund' ? 'is-active' : ''}
                onClick={() => setFilterType('fund')}
              >
                Quỹ riêng
              </button>
              {(summary?.archived_count || 0) > 0 && (
                <button
                  type="button"
                  className={filterType === 'archived' ? 'is-active' : ''}
                  onClick={() => setFilterType('archived')}
                >
                  Lưu trữ ({summary?.archived_count})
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
                placeholder="Tìm tên ví, MoMo, SĐT..."
                style={{ paddingLeft: 30, height: 34 }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Wallets Grid */}
      {loading && !data ? (
        <div className="panel" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
          Đang tải danh sách ví...
        </div>
      ) : filteredWallets.length === 0 ? (
        <div className="panel" style={{ padding: 32, textAlign: 'center' }}>
          <Wallet size={36} strokeWidth={1.6} style={{ color: 'var(--ink-muted)', marginBottom: 8 }} />
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Chưa có ví tiền nào</div>
          <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 14 }}>
            Tạo nhiều ví như Tiền mặt cá nhân, Ví MoMo, ZaloPay, ShopeePay hoặc Quỹ gia đình để theo dõi số dư theo thời gian thực, liên kết giao dịch cũ và điều chuyển nội bộ chặt chẽ.
          </div>
          <button type="button" className="btn btn-primary" onClick={openCreateWallet}>
            <Plus size={14} aria-hidden="true" />
            <span>Tạo ví đầu tiên</span>
          </button>
        </div>
      ) : (
        <div className="card-grid-responsive">
          {filteredWallets.map((item) => {
            const w = item.wallet;
            return (
              <div
                key={w.id}
                className="panel"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  borderTop: `3px solid ${w.color}`,
                }}
              >
                <div
                  className="panel-header"
                  style={{ padding: '12px 14px', alignItems: 'flex-start', gap: 8 }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        className="bank-pill"
                        style={{ background: `${w.color}1a`, color: w.color, borderColor: `${w.color}44` }}
                      >
                        {w.provider_code}
                      </span>
                      <strong style={{ fontSize: 14.5 }}>{w.name}</strong>
                      {w.is_default && (
                        <Star size={13} fill="var(--warning)" color="var(--warning)" aria-label="Ví mặc định" />
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 3 }}>
                      {WALLET_TYPE_LABELS[w.wallet_type]}
                      {w.account_ref ? ` · ${w.account_ref}` : ''}
                    </div>
                  </div>
                  <span className="badge badge-neutral">{item.tx_count} GD</span>
                </div>

                <div
                  className="panel-body"
                  style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Số dư hiện tại</div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 'clamp(16px, 4.6vw, 20px)',
                        fontWeight: 700,
                        overflowWrap: 'anywhere',
                        color: item.current_balance < 0 ? 'var(--danger)' : 'var(--ink-primary)',
                      }}
                    >
                      {formatVND(item.current_balance)}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>
                      Số dư ban đầu: <span className="mono">{formatVND(w.initial_balance)}</span>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-well)',
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Tổng vào</div>
                      <div className="mono" style={{ fontWeight: 600, color: 'var(--emerald-ink)', overflowWrap: 'anywhere' }}>
                        +{formatVND(item.total_in)}
                      </div>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Tổng ra</div>
                      <div className="mono" style={{ fontWeight: 600, color: 'var(--danger)', overflowWrap: 'anywhere' }}>
                        -{formatVND(item.total_out)}
                      </div>
                    </div>
                  </div>

                  {w.note && (
                    <div style={{ fontSize: 12, color: 'var(--ink-secondary)', fontStyle: 'italic' }}>
                      {w.note}
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 6,
                      marginTop: 'auto',
                      paddingTop: 6,
                      borderTop: '1px solid var(--border-subtle)',
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openQuickTxModal(item, 'debit')}
                    >
                      <Plus size={12} />
                      <span>Thu / Chi</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => openTransferModal({ kind: 'wallet', id: w.id })}
                      disabled={totalEndpointsCount < 2}
                    >
                      <ArrowLeftRight size={12} />
                      <span>Chuyển</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setLinkSearch('');
                        setLedgerWallet(item);
                      }}
                    >
                      <List size={12} />
                      <span>GD &amp; Liên kết</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => openEditWallet(item)}
                      aria-label={`Sửa ví ${w.name}`}
                    >
                      <Edit3 size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => void handleDeleteWallet(item)}
                      aria-label={`Xóa ví ${w.name}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Internal Transfers History */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 style={{ margin: 0, fontSize: 15 }}>Lịch sử điều chuyển nội bộ (Ví ⇄ Ví ⇄ Tài khoản ngân hàng)</h3>
            <p className="panel-sub" style={{ margin: '2px 0 0' }}>
              Mỗi lệnh điều chuyển tự động tạo cặp giao dịch đối ứng (ẩn khỏi báo cáo thu/chi để không tính trùng). Phí chuyển khoản (nếu có) vẫn tính vào chi tiêu thực tế.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => openTransferModal()}
            disabled={totalEndpointsCount < 2}
          >
            <ArrowLeftRight size={13} />
            <span>Tạo lệnh mới</span>
          </button>
        </div>

        <div className="panel-body">
          {!data?.transfers || data.transfers.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--ink-muted)', textAlign: 'center', padding: '12px 0' }}>
              Chưa có lệnh điều chuyển nội bộ nào.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.transfers.map((tr) => (
                <div
                  key={tr.id}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-well)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 220 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 13 }}>
                      <strong>{tr.from_label}</strong>
                      <ArrowRight size={13} color="var(--ink-muted)" />
                      <strong>{tr.to_label}</strong>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <span>Ngày {tr.transfer_date}</span>
                      {tr.fee > 0 && <span>· Phí {formatVND(tr.fee)}</span>}
                      {tr.note && <span>· {tr.note}</span>}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                      {tr.debit_tx_id && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: 11, padding: '2px 7px', height: 'auto' }}
                          onClick={() => onInspectTransaction?.(tr.debit_tx_id!)}
                        >
                          <Link2 size={10} /> GD ra
                          {onInspectTransaction && <ExternalLink size={9} />}
                        </button>
                      )}
                      {tr.credit_tx_id && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: 11, padding: '2px 7px', height: 'auto' }}
                          onClick={() => onInspectTransaction?.(tr.credit_tx_id!)}
                        >
                          <Link2 size={10} /> GD vào
                          {onInspectTransaction && <ExternalLink size={9} />}
                        </button>
                      )}
                      {tr.fee_tx_id && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: 11, padding: '2px 7px', height: 'auto' }}
                          onClick={() => onInspectTransaction?.(tr.fee_tx_id!)}
                        >
                          <Link2 size={10} /> Phí
                          {onInspectTransaction && <ExternalLink size={9} />}
                        </button>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--brand-ink)' }}>
                      {formatVND(tr.amount)}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => void handleDeleteTransfer(tr.id)}
                      title="Hoàn tác lệnh điều chuyển và xóa cặp giao dịch đối ứng"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Wallet Modal */}
      {walletModalOpen &&
        createPortal(
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !savingWallet && setWalletModalOpen(false)}>
            <div
              className="modal-card"
              style={{ maxWidth: 540 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {editingWalletId ? 'Cập nhật ví tiền' : 'Thêm ví tiền / ví điện tử mới'}
                </h3>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => !savingWallet && setWalletModalOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={(e) => void handleSaveWallet(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
                    <label className="field">
                      <span>Loại ví / Nhà cung cấp</span>
                      <select
                        className="input"
                        value={walletForm.provider_code}
                        onChange={(e) => {
                          const code = e.target.value;
                          const preset = findWalletProvider(code);
                          setWalletForm((prev) => ({
                            ...prev,
                            provider_code: code,
                            wallet_type: preset?.defaultType || prev.wallet_type,
                            color: preset?.color || prev.color,
                            name: prev.name.trim() ? prev.name : preset?.name || '',
                          }));
                        }}
                      >
                        {WALLET_PROVIDER_PRESETS.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.name} ({p.code})
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span>Phân nhóm</span>
                      <select
                        className="input"
                        value={walletForm.wallet_type}
                        onChange={(e) =>
                          setWalletForm((prev) => ({ ...prev, wallet_type: e.target.value as WalletType }))
                        }
                      >
                        <option value="cash">Tiền mặt</option>
                        <option value="ewallet">Ví điện tử</option>
                        <option value="fund">Quỹ riêng / Nhóm</option>
                      </select>
                    </label>
                  </div>

                  <label className="field">
                    <span>Tên ví *</span>
                    <input
                      className="input"
                      required
                      value={walletForm.name}
                      onChange={(e) => setWalletForm((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="VD: Ví tiền mặt đi chợ, MoMo cá nhân, ZaloPay..."
                    />
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Số dư ban đầu (VNĐ)</span>
                      <input
                        className="input mono"
                        inputMode="numeric"
                        value={walletForm.initial_balance}
                        onChange={(e) =>
                          setWalletForm((prev) => ({
                            ...prev,
                            initial_balance: e.target.value.replace(/[^\d-]/g, ''),
                          }))
                        }
                        placeholder="0"
                      />
                    </label>

                    <label className="field">
                      <span>SĐT / Mã ví (tuỳ chọn)</span>
                      <input
                        className="input"
                        value={walletForm.account_ref}
                        onChange={(e) => setWalletForm((prev) => ({ ...prev, account_ref: e.target.value }))}
                        placeholder="VD: 0901234567"
                      />
                    </label>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                      <span>Màu nhận diện:</span>
                      <input
                        type="color"
                        value={walletForm.color}
                        onChange={(e) => setWalletForm((prev) => ({ ...prev, color: e.target.value }))}
                        style={{ width: 32, height: 28, border: 'none', background: 'transparent', cursor: 'pointer' }}
                      />
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={walletForm.is_default}
                        onChange={(e) => setWalletForm((prev) => ({ ...prev, is_default: e.target.checked }))}
                      />
                      <span>Đặt làm ví mặc định</span>
                    </label>
                    {editingWalletId && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                        <input
                          type="checkbox"
                          checked={walletForm.is_archived}
                          onChange={(e) => setWalletForm((prev) => ({ ...prev, is_archived: e.target.checked }))}
                        />
                        <span>Lưu trữ (ẩn khỏi tổng)</span>
                      </label>
                    )}
                  </div>

                  <label className="field">
                    <span>Ghi chú</span>
                    <input
                      className="input"
                      value={walletForm.note}
                      onChange={(e) => setWalletForm((prev) => ({ ...prev, note: e.target.value }))}
                      placeholder="VD: Dùng chi ăn trưa và xăng xe hàng ngày"
                    />
                  </label>
                </div>

                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setWalletModalOpen(false)} disabled={savingWallet}>
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={savingWallet}>
                    {savingWallet ? 'Đang lưu...' : editingWalletId ? 'Lưu thay đổi' : 'Tạo ví'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Transfer Modal */}
      {transferModalOpen &&
        createPortal(
          <div className="modal-backdrop" onClick={() => !submittingTransfer && setTransferModalOpen(false)}>
            <div
              className="modal-card"
              style={{ maxWidth: 540 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 style={{ margin: 0, fontSize: 16 }}>Điều chuyển tiền nội bộ</h3>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => !submittingTransfer && setTransferModalOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={(e) => void handleSubmitTransfer(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 8, alignItems: 'end' }}>
                    <label className="field">
                      <span>Từ nguồn *</span>
                      <select
                        className="input"
                        value={fromEndpoint}
                        onChange={(e) => setFromEndpoint(e.target.value)}
                        required
                      >
                        <option value="">-- Chọn nguồn --</option>
                        {activeWallets.length > 0 && (
                          <optgroup label="Ví tiền & Ví điện tử">
                            {activeWallets.map((w) => (
                              <option key={`w-${w.wallet.id}`} value={encodeEndpoint('wallet', w.wallet.id)}>
                                {w.wallet.name} ({formatVND(w.current_balance)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {bankAccounts.length > 0 && (
                          <optgroup label="Tài khoản ngân hàng">
                            {bankAccounts.map((a) => (
                              <option key={`b-${a.id}`} value={encodeEndpoint('bank_account', a.id)}>
                                {a.bank_name} · {a.account_number}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </label>

                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ height: 36 }}
                      onClick={() => {
                        const tmp = fromEndpoint;
                        setFromEndpoint(toEndpoint);
                        setToEndpoint(tmp);
                      }}
                      title="Đảo chiều nguồn / đích"
                    >
                      <ArrowLeftRight size={14} />
                    </button>

                    <label className="field">
                      <span>Đến đích *</span>
                      <select
                        className="input"
                        value={toEndpoint}
                        onChange={(e) => setToEndpoint(e.target.value)}
                        required
                      >
                        <option value="">-- Chọn đích --</option>
                        {activeWallets.length > 0 && (
                          <optgroup label="Ví tiền & Ví điện tử">
                            {activeWallets.map((w) => (
                              <option key={`w-${w.wallet.id}`} value={encodeEndpoint('wallet', w.wallet.id)}>
                                {w.wallet.name} ({formatVND(w.current_balance)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {bankAccounts.length > 0 && (
                          <optgroup label="Tài khoản ngân hàng">
                            {bankAccounts.map((a) => (
                              <option key={`b-${a.id}`} value={encodeEndpoint('bank_account', a.id)}>
                                {a.bank_name} · {a.account_number}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Số tiền điều chuyển (VNĐ) *</span>
                      <input
                        className="input mono"
                        required
                        inputMode="numeric"
                        value={transferAmount}
                        onChange={(e) => setTransferAmount(e.target.value.replace(/[^\d]/g, ''))}
                        placeholder="1000000"
                      />
                    </label>

                    <label className="field">
                      <span>Phí chuyển (nếu có)</span>
                      <input
                        className="input mono"
                        inputMode="numeric"
                        value={transferFee}
                        onChange={(e) => setTransferFee(e.target.value.replace(/[^\d]/g, ''))}
                        placeholder="0"
                      />
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
                    <label className="field">
                      <span>Ngày điều chuyển</span>
                      <input
                        className="input"
                        type="date"
                        required
                        value={transferDate}
                        onChange={(e) => setTransferDate(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Ghi chú</span>
                      <input
                        className="input"
                        value={transferNote}
                        onChange={(e) => setTransferNote(e.target.value)}
                        placeholder="VD: Nạp ví MoMo, rút tiền mặt ATM..."
                      />
                    </label>
                  </div>

                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-well)',
                      fontSize: 12,
                      color: 'var(--ink-muted)',
                    }}
                  >
                    Cặp giao dịch ra/vào sẽ được đánh dấu <strong>ẩn khỏi báo cáo thu/chi</strong> để không làm sai lệch thống kê chi tiêu. Nếu có phí chuyển, khoản phí sẽ ghi nhận riêng là chi tiêu.
                  </div>
                </div>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setTransferModalOpen(false)}
                    disabled={submittingTransfer}
                  >
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submittingTransfer}>
                    {submittingTransfer ? 'Đang xử lý...' : 'Xác nhận điều chuyển'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Quick Income / Expense Modal */}
      {quickTxWallet &&
        createPortal(
          <div className="modal-backdrop" onClick={() => !savingQuickTx && setQuickTxWallet(null)}>
            <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  Ghi giao dịch — {quickTxWallet.wallet.name}
                </h3>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => !savingQuickTx && setQuickTxWallet(null)}
                  aria-label="Đóng"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={(e) => void handleSubmitQuickTx(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="segmented">
                    <button
                      type="button"
                      className={quickTxType === 'debit' ? 'is-active' : ''}
                      onClick={() => setQuickTxType('debit')}
                    >
                      Chi tiền (-)
                    </button>
                    <button
                      type="button"
                      className={quickTxType === 'credit' ? 'is-active' : ''}
                      onClick={() => setQuickTxType('credit')}
                    >
                      Thu tiền (+)
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Số tiền (VNĐ) *</span>
                      <input
                        className="input mono"
                        required
                        inputMode="numeric"
                        value={quickTxAmount}
                        onChange={(e) => setQuickTxAmount(e.target.value.replace(/[^\d]/g, ''))}
                        placeholder="50000"
                      />
                    </label>
                    <label className="field">
                      <span>Ngày</span>
                      <input
                        className="input"
                        type="date"
                        required
                        value={quickTxDate}
                        onChange={(e) => setQuickTxDate(e.target.value)}
                      />
                    </label>
                  </div>

                  <label className="field">
                    <span>Nội dung giao dịch</span>
                    <input
                      className="input"
                      value={quickTxDesc}
                      onChange={(e) => setQuickTxDesc(e.target.value)}
                      placeholder="VD: Ăn sáng, đổ xăng, thanh toán điện nước..."
                    />
                  </label>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                    <input
                      type="checkbox"
                      checked={quickTxExclude}
                      onChange={(e) => setQuickTxExclude(e.target.checked)}
                    />
                    <span>Ẩn khỏi báo cáo thu/chi tổng hợp</span>
                  </label>
                </div>

                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setQuickTxWallet(null)} disabled={savingQuickTx}>
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={savingQuickTx}>
                    {savingQuickTx ? 'Đang lưu...' : 'Lưu giao dịch'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Wallet Ledger & Link Old Transactions Modal */}
      {ledgerWallet &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setLedgerWallet(null)}>
            <div
              className="modal-card"
              style={{ maxWidth: 680 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>
                    Giao dịch &amp; Liên kết — {ledgerWallet.wallet.name}
                  </h3>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                    Số dư hiện tại:{' '}
                    <strong className="mono" style={{ color: 'var(--brand-ink)' }}>
                      {formatVND(ledgerWallet.current_balance)}
                    </strong>{' '}
                    · {ledgerWallet.tx_count} giao dịch đang gắn
                  </div>
                </div>
                <button type="button" className="icon-btn" onClick={() => setLedgerWallet(null)} aria-label="Đóng">
                  <X size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* Linked transactions */}
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                    Giao dịch đang gắn với ví này ({ledgerTxs.length})
                  </div>
                  {ledgerLoading ? (
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>Đang tải...</div>
                  ) : ledgerTxs.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                      Chưa có giao dịch nào gắn vào ví này. Bạn có thể ghi mới hoặc tìm giao dịch cũ bên dưới để liên kết.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                      {ledgerTxs.map((tx) => (
                        <div
                          key={tx.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '7px 10px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-well)',
                            fontSize: 12.5,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <strong>{tx.bank_name || tx.bank_code}</strong>
                              <span style={{ color: 'var(--ink-muted)' }}>{tx.transaction_date.slice(0, 10)}</span>
                              {tx.exclude_from_report && (
                                <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                                  Nội bộ
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                maxWidth: 360,
                                color: 'var(--ink-secondary)',
                              }}
                            >
                              {tx.description || '(Không có nội dung)'}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                            <span
                              className="mono"
                              style={{
                                fontWeight: 700,
                                color: tx.transaction_type === 'credit' ? 'var(--emerald-ink)' : 'var(--danger)',
                              }}
                            >
                              {tx.transaction_type === 'credit' ? '+' : '-'}
                              {formatVND(tx.amount)}
                            </span>
                            {onInspectTransaction && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => onInspectTransaction(tx.id)}
                                title="Xem chi tiết giao dịch"
                              >
                                <ExternalLink size={11} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={linkingBusyId === tx.id}
                              onClick={() => void handleLinkAction(tx.id, 'unlink')}
                              title="Gỡ giao dịch khỏi ví"
                            >
                              <Unlink size={11} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Link existing/old transactions */}
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    Liên kết giao dịch cũ từ Sổ giao dịch vào ví này
                  </div>
                  <div style={{ position: 'relative', marginBottom: 8 }}>
                    <Search
                      size={13}
                      style={{
                        position: 'absolute',
                        left: 9,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--ink-muted)',
                      }}
                    />
                    <input
                      type="search"
                      className="input"
                      value={linkSearch}
                      onChange={(e) => setLinkSearch(e.target.value)}
                      placeholder="Tìm theo từ khóa (MoMo, ZaloPay, tiền mặt, số tiền...)"
                      style={{ paddingLeft: 28, height: 32, fontSize: 12.5 }}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 210, overflowY: 'auto' }}>
                    {linkLoading ? (
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Đang tìm giao dịch...</div>
                    ) : linkCandidates.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        Không có giao dịch nào khác khớp từ khóa.
                      </div>
                    ) : (
                      linkCandidates.map((tx) => (
                        <div
                          key={tx.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '6px 9px',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-subtle)',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <span className="bank-pill" style={{ fontSize: 10 }}>
                                {tx.bank_code || 'TX'}
                              </span>
                              <span style={{ color: 'var(--ink-muted)' }}>
                                {tx.transaction_date.slice(0, 10)}
                              </span>
                            </div>
                            <div
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                maxWidth: 340,
                              }}
                            >
                              {tx.description || '(Không có nội dung)'}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                            <span
                              className="mono"
                              style={{
                                fontWeight: 700,
                                color: tx.transaction_type === 'credit' ? 'var(--emerald-ink)' : 'var(--ink-primary)',
                              }}
                            >
                              {tx.transaction_type === 'credit' ? '+' : '-'}
                              {formatVND(tx.amount)}
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={linkingBusyId === tx.id}
                              onClick={() => void handleLinkAction(tx.id, 'link')}
                            >
                              <Link2 size={11} /> Gắn vào ví
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-primary" onClick={() => setLedgerWallet(null)}>
                  Xong
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
