import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpDown,
  Bell,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Filter,
  Link2,
  PiggyBank,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { VIETQR_BANKS } from '../../shared/banks';
import {
  SAVINGS_ROLLOVER_LABELS,
  SAVINGS_TERM_PRESETS,
  calculateSimpleInterest,
  computeMaturityDate,
  diffDaysYmd,
  toVnDateString,
} from '../../shared/savings';
import type {
  SavingsBookSummary,
  SavingsLinkedTxPreview,
  SavingsOverviewResponse,
  SavingsRolloverMode,
  TransactionRecord,
} from '../../shared/types';
import { formatVND } from '../../shared/vietqr';
import { api } from '../api';
import type { ToastTone } from '../components/Toast';

interface SavingsBooksViewProps {
  refreshTrigger?: number;
  onTransactionCreated?: () => void;
  onInspectTransaction?: (id: number) => void;
  notify: (msg: string, type?: ToastTone) => void;
}

type OpenTxMode = 'none' | 'create' | 'link';
type SettleTxMode = 'create' | 'link' | 'none';
type TermFilter = 'all' | 'term' | 'demand' | 'due_soon' | 'linked' | 'unlinked';
type SortKey = 'maturity_asc' | 'principal_desc' | 'rate_desc' | 'newest';

interface BookFormState {
  bank_code: string;
  bank_name: string;
  book_name: string;
  account_number: string;
  principal: string;
  interest_rate_pct: string;
  term_months: number;
  open_date: string;
  rollover_mode: SavingsRolloverMode;
  early_withdrawal_rate_pct: string;
  reminder_enabled: boolean;
  reminder_days_before: number;
  note: string;
  open_tx_mode: OpenTxMode;
  linked_open_tx: SavingsLinkedTxPreview | null;
  exclude_linked_open_from_report: boolean;
}

function defaultForm(): BookFormState {
  return {
    bank_code: 'VCB',
    bank_name: 'Vietcombank',
    book_name: '',
    account_number: '',
    principal: '',
    interest_rate_pct: '5.5',
    term_months: 6,
    open_date: toVnDateString(),
    rollover_mode: 'principal_and_interest',
    early_withdrawal_rate_pct: '0.1',
    reminder_enabled: true,
    reminder_days_before: 3,
    note: '',
    open_tx_mode: 'none',
    linked_open_tx: null,
    exclude_linked_open_from_report: true,
  };
}

function txToPreview(tx: TransactionRecord): SavingsLinkedTxPreview {
  return {
    id: tx.id,
    amount: tx.amount,
    transaction_type: tx.transaction_type === 'credit' ? 'credit' : 'debit',
    bank_code: tx.bank_code || '',
    description: tx.description || '',
    transaction_date: tx.transaction_date || '',
    exclude_from_report: Boolean(tx.exclude_from_report),
  };
}

function formatShortDate(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

interface TransactionPickerProps {
  direction: 'debit' | 'credit';
  selected: SavingsLinkedTxPreview | null;
  onSelect: (tx: SavingsLinkedTxPreview | null) => void;
  onAutofill?: (tx: SavingsLinkedTxPreview) => void;
  autofillLabel?: string;
}

function TransactionPicker({
  direction,
  selected,
  onSelect,
  onAutofill,
  autofillLabel,
}: TransactionPickerProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TransactionRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.listTransactions({
          type: direction,
          search: query.trim() || undefined,
          limit: 12,
          page: 1,
        });
        if (active) setResults(res.data || []);
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 280);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [direction, query]);

  return (
    <div
      style={{
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-sm)',
        padding: 10,
        background: 'var(--bg-well)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {selected ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-surface)',
            border: '1px solid var(--brand-ink)',
            fontSize: 12.5,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="bank-pill">{selected.bank_code || 'TX'}</span>
              <strong>#{selected.id}</strong>
              <span className="mono" style={{ fontWeight: 700 }}>
                {selected.transaction_type === 'credit' ? '+' : '-'}
                {formatVND(selected.amount)}
              </span>
              <span style={{ color: 'var(--ink-muted)' }}>{formatShortDate(selected.transaction_date)}</span>
            </div>
            {selected.description && (
              <div
                style={{
                  color: 'var(--ink-secondary)',
                  marginTop: 2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: 380,
                }}
              >
                {selected.description}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            {onAutofill && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onAutofill(selected)}
                title="Điền tự động thông tin từ giao dịch này"
              >
                {autofillLabel || 'Điền nhanh'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onSelect(null)}
              title="Bỏ chọn giao dịch"
            >
              <Unlink size={12} />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              aria-hidden="true"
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
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                direction === 'debit'
                  ? 'Tìm giao dịch chi/chuyển tiền mở sổ cũ (tên, số tiền, ngân hàng)...'
                  : 'Tìm giao dịch thu/tất toán sổ cũ...'
              }
              style={{ paddingLeft: 28, height: 32, fontSize: 12.5 }}
            />
          </div>

          <div
            style={{
              maxHeight: 168,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {loading ? (
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '6px 4px' }}>
                Đang tìm giao dịch...
              </div>
            ) : results.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '6px 4px' }}>
                Không tìm thấy giao dịch {direction === 'debit' ? 'chi' : 'thu'} phù hợp.
              </div>
            ) : (
              results.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onSelect(txToPreview(tx))}
                  style={{
                    textAlign: 'left',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface)',
                    padding: '6px 8px',
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span className="bank-pill" style={{ fontSize: 10.5 }}>
                        {tx.bank_code || 'TX'}
                      </span>
                      <span style={{ color: 'var(--ink-muted)' }}>
                        #{tx.id} · {formatShortDate(tx.transaction_date)}
                      </span>
                    </div>
                    <div
                      style={{
                        color: 'var(--ink-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: 320,
                        marginTop: 2,
                      }}
                    >
                      {tx.description || '(Không có nội dung)'}
                    </div>
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontWeight: 700,
                      flexShrink: 0,
                      color: direction === 'credit' ? 'var(--emerald-ink)' : 'var(--ink-primary)',
                    }}
                  >
                    {direction === 'credit' ? '+' : '-'}
                    {formatVND(tx.amount)}
                  </div>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function SavingsBooksView({
  refreshTrigger,
  onTransactionCreated,
  onInspectTransaction,
  notify,
}: SavingsBooksViewProps) {
  const [data, setData] = useState<SavingsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<'active' | 'settled' | 'all'>('active');
  const [filterBank, setFilterBank] = useState<string>('all');
  const [filterType, setFilterType] = useState<TermFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('maturity_asc');
  const [search, setSearch] = useState('');

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<BookFormState>(() => defaultForm());
  const [submitting, setSubmitting] = useState(false);

  // Settle modal
  const [settleTarget, setSettleTarget] = useState<SavingsBookSummary | null>(null);
  const [settleEarly, setSettleEarly] = useState(false);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleDate, setSettleDate] = useState(() => toVnDateString());
  const [settleTxMode, setSettleTxMode] = useState<SettleTxMode>('create');
  const [settleLinkedTx, setSettleLinkedTx] = useState<SavingsLinkedTxPreview | null>(null);
  const [settleNote, setSettleNote] = useState('');
  const [settling, setSettling] = useState(false);

  // Rollover modal
  const [rolloverTarget, setRolloverTarget] = useState<SavingsBookSummary | null>(null);
  const [rolloverMode, setRolloverMode] = useState<'principal_and_interest' | 'principal_only'>(
    'principal_and_interest',
  );
  const [rolloverRate, setRolloverRate] = useState('');
  const [rolloverTerm, setRolloverTerm] = useState(6);
  const [rollingOver, setRollingOver] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listSavingsBooks();
      setData(res.data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được danh sách sổ tiết kiệm', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  // Unique banks present in user's savings books (for bank filter dropdown)
  const bankOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of data?.items || []) {
      if (!map.has(item.book.bank_code)) {
        map.set(item.book.bank_code, item.book.bank_name);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  }, [data]);

  const hasSecondaryFilters =
    filterBank !== 'all' || filterType !== 'all' || search.trim() !== '' || sortBy !== 'maturity_asc';

  const resetFilters = () => {
    setFilterBank('all');
    setFilterType('all');
    setSortBy('maturity_asc');
    setSearch('');
  };

  const filteredItems = useMemo(() => {
    const list = data?.items || [];
    const q = search.trim().toLowerCase();
    const matched = list.filter((item) => {
      const b = item.book;
      if (filterStatus !== 'all' && b.status !== filterStatus) return false;
      if (filterBank !== 'all' && b.bank_code !== filterBank) return false;
      if (filterType === 'term' && b.term_months <= 0) return false;
      if (filterType === 'demand' && b.term_months > 0) return false;
      if (filterType === 'due_soon' && !item.is_due_soon && !item.is_matured) return false;
      if (filterType === 'linked' && !b.linked_open_tx_id && !b.linked_settle_tx_id) return false;
      if (filterType === 'unlinked' && (b.linked_open_tx_id || b.linked_settle_tx_id)) return false;
      if (!q) return true;
      return (
        b.book_name.toLowerCase().includes(q) ||
        b.bank_name.toLowerCase().includes(q) ||
        b.bank_code.toLowerCase().includes(q) ||
        b.account_number.toLowerCase().includes(q) ||
        b.note.toLowerCase().includes(q) ||
        (b.linked_open_tx?.description.toLowerCase().includes(q) ?? false) ||
        (b.linked_settle_tx?.description.toLowerCase().includes(q) ?? false) ||
        (b.linked_open_tx_id ? `#${b.linked_open_tx_id}`.includes(q) : false) ||
        (b.linked_settle_tx_id ? `#${b.linked_settle_tx_id}`.includes(q) : false)
      );
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      if (sortBy === 'principal_desc') {
        return b.book.principal - a.book.principal || b.book.id - a.book.id;
      }
      if (sortBy === 'rate_desc') {
        return b.book.interest_rate_pct - a.book.interest_rate_pct || b.book.principal - a.book.principal;
      }
      if (sortBy === 'newest') {
        return b.book.open_date.localeCompare(a.book.open_date) || b.book.id - a.book.id;
      }
      // maturity_asc (active first, nearest maturity first)
      const sa = a.book.status === 'active' ? 0 : 1;
      const sb = b.book.status === 'active' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      const ma = a.book.maturity_date || '9999-12-31';
      const mb = b.book.maturity_date || '9999-12-31';
      return ma.localeCompare(mb) || b.book.id - a.book.id;
    });
    return sorted;
  }, [data, filterStatus, filterBank, filterType, sortBy, search]);

  const filteredTotals = useMemo(() => {
    let principal = 0;
    let expectedInterest = 0;
    for (const item of filteredItems) {
      principal += item.book.principal;
      expectedInterest += item.expected_interest;
    }
    return { principal, expectedInterest };
  }, [filteredItems]);

  const openCreateModal = () => {
    setEditingId(null);
    setForm(defaultForm());
    setModalOpen(true);
  };

  const openEditModal = (item: SavingsBookSummary) => {
    const b = item.book;
    setEditingId(b.id);
    setForm({
      bank_code: b.bank_code,
      bank_name: b.bank_name,
      book_name: b.book_name,
      account_number: b.account_number,
      principal: String(b.principal),
      interest_rate_pct: String(b.interest_rate_pct),
      term_months: b.term_months,
      open_date: b.open_date,
      rollover_mode: b.rollover_mode,
      early_withdrawal_rate_pct: String(b.early_withdrawal_rate_pct),
      reminder_enabled: b.reminder_enabled,
      reminder_days_before: b.reminder_days_before,
      note: b.note,
      open_tx_mode: b.linked_open_tx_id ? 'link' : 'none',
      linked_open_tx: b.linked_open_tx || null,
      exclude_linked_open_from_report: b.linked_open_tx?.exclude_from_report ?? true,
    });
    setModalOpen(true);
  };

  const openSettleModal = (item: SavingsBookSummary) => {
    const early = !item.is_matured && item.book.term_months > 0;
    setSettleTarget(item);
    setSettleEarly(early);
    const defaultAmt = early
      ? item.book.principal + item.early_withdrawal_interest
      : item.expected_maturity_total;
    setSettleAmount(String(defaultAmt));
    setSettleDate(toVnDateString());
    setSettleTxMode('create');
    setSettleLinkedTx(null);
    setSettleNote('');
  };

  const openRolloverModal = (item: SavingsBookSummary) => {
    setRolloverTarget(item);
    setRolloverMode(
      item.book.rollover_mode === 'principal_only' ? 'principal_only' : 'principal_and_interest',
    );
    setRolloverRate(String(item.book.interest_rate_pct));
    setRolloverTerm(item.book.term_months || 6);
  };

  const previewMaturityDate = useMemo(
    () => computeMaturityDate(form.open_date, form.term_months),
    [form.open_date, form.term_months],
  );

  const previewInterest = useMemo(() => {
    const principal = Number(form.principal.replace(/[^\d]/g, '')) || 0;
    const rate = Number(form.interest_rate_pct) || 0;
    if (principal <= 0 || rate <= 0) return 0;
    const days = previewMaturityDate ? Math.max(1, diffDaysYmd(form.open_date, previewMaturityDate)) : 30;
    return calculateSimpleInterest(principal, rate, days);
  }, [form.principal, form.interest_rate_pct, form.open_date, previewMaturityDate]);

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    const principal = Number(form.principal.replace(/[^\d]/g, ''));
    if (!form.book_name.trim()) {
      notify('Vui lòng nhập tên sổ tiết kiệm', 'error');
      return;
    }
    if (!Number.isFinite(principal) || principal <= 0) {
      notify('Số tiền gốc phải lớn hơn 0', 'error');
      return;
    }
    if (form.open_tx_mode === 'link' && !form.linked_open_tx) {
      notify('Vui lòng chọn giao dịch cũ để liên kết hoặc đổi chế độ', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const basePayload = {
        bank_code: form.bank_code,
        bank_name: form.bank_name,
        book_name: form.book_name.trim(),
        account_number: form.account_number.trim(),
        principal,
        interest_rate_pct: Number(form.interest_rate_pct) || 0,
        term_months: Number(form.term_months) || 0,
        open_date: form.open_date,
        rollover_mode: form.rollover_mode,
        early_withdrawal_rate_pct: Number(form.early_withdrawal_rate_pct) || 0.1,
        reminder_enabled: form.reminder_enabled,
        reminder_days_before: Number(form.reminder_days_before) || 3,
        note: form.note.trim(),
      };
      if (editingId) {
        await api.updateSavingsBook(editingId, {
          ...basePayload,
          linked_open_tx_id: form.open_tx_mode === 'link' ? form.linked_open_tx?.id ?? null : null,
          exclude_linked_open_from_report:
            form.open_tx_mode === 'link' ? form.exclude_linked_open_from_report : false,
        });
        notify('Đã cập nhật sổ tiết kiệm', 'ok');
        if (form.open_tx_mode === 'link' && form.exclude_linked_open_from_report) {
          onTransactionCreated?.();
        }
      } else {
        await api.createSavingsBook({
          ...basePayload,
          create_transaction: form.open_tx_mode === 'create',
          linked_open_tx_id: form.open_tx_mode === 'link' ? form.linked_open_tx?.id ?? null : null,
          exclude_linked_open_from_report:
            form.open_tx_mode === 'link' ? form.exclude_linked_open_from_report : false,
        });
        notify('Đã mở sổ tiết kiệm mới', 'ok');
        if (form.open_tx_mode === 'create' || (form.open_tx_mode === 'link' && form.exclude_linked_open_from_report)) {
          onTransactionCreated?.();
        }
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu sổ tiết kiệm thất bại', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;
    const amt = Number(settleAmount.replace(/[^\d]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Số tiền thực nhận không hợp lệ', 'error');
      return;
    }
    if (settleTxMode === 'link' && !settleLinkedTx) {
      notify('Vui lòng chọn giao dịch thu cũ để liên kết', 'error');
      return;
    }
    setSettling(true);
    try {
      await api.settleSavingsBook(settleTarget.book.id, {
        settled_amount: amt,
        settled_date: settleDate,
        is_early: settleEarly,
        create_transaction: settleTxMode === 'create',
        linked_settle_tx_id: settleTxMode === 'link' ? settleLinkedTx?.id ?? null : null,
        note: settleNote.trim() || undefined,
      });
      notify(`Đã tất toán sổ "${settleTarget.book.book_name}" (${formatVND(amt)})`, 'ok');
      if (settleTxMode === 'create') onTransactionCreated?.();
      setSettleTarget(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tất toán sổ thất bại', 'error');
    } finally {
      setSettling(false);
    }
  };

  const handleConfirmRollover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rolloverTarget) return;
    setRollingOver(true);
    try {
      await api.rolloverSavingsBook(rolloverTarget.book.id, {
        mode: rolloverMode,
        new_interest_rate_pct: Number(rolloverRate) || rolloverTarget.book.interest_rate_pct,
        new_term_months: Number(rolloverTerm) || rolloverTarget.book.term_months,
      });
      notify(`Đã tái tục sổ "${rolloverTarget.book.book_name}" sang kỳ mới`, 'ok');
      setRolloverTarget(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tái tục sổ thất bại', 'error');
    } finally {
      setRollingOver(false);
    }
  };

  const handleDelete = async (item: SavingsBookSummary) => {
    if (!window.confirm(`Xóa sổ tiết kiệm "${item.book.book_name}"? Hành động này không thể hoàn tác.`)) {
      return;
    }
    try {
      await api.deleteSavingsBook(item.book.id);
      notify('Đã xóa sổ tiết kiệm', 'ok');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xóa sổ thất bại', 'error');
    }
  };

  const summary = data?.summary;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* KPI Overview */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
          gap: 12,
        }}
      >
        <div className="panel" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 4 }}>Tổng tiền gốc đang gửi</div>
          <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--brand-ink)' }}>
            {formatVND(summary?.total_principal || 0)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 4 }}>
            {summary?.active_count || 0} sổ đang hoạt động
          </div>
        </div>

        <div className="panel" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 4 }}>Lãi tạm tính đến nay</div>
          <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--emerald-ink)' }}>
            +{formatVND(summary?.total_accrued_interest || 0)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 4 }}>
            Tính theo số ngày đã gửi
          </div>
        </div>

        <div className="panel" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 4 }}>Lãi dự kiến khi đáo hạn</div>
          <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--ink-primary)' }}>
            +{formatVND(summary?.total_expected_interest || 0)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 4 }}>
            Tổng nhận: {formatVND((summary?.total_principal || 0) + (summary?.total_expected_interest || 0))}
          </div>
        </div>

        <div className="panel" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 4 }}>Sắp đáo hạn / Đã tất toán</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span
              className="mono"
              style={{
                fontSize: 20,
                fontWeight: 700,
                color: (summary?.due_soon_count || 0) > 0 ? 'var(--warning)' : 'var(--ink-primary)',
              }}
            >
              {summary?.due_soon_count || 0} sắp hạn
            </span>
            <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
              · {summary?.settled_count || 0} đã tất toán
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 4 }}>
            Nhắc tự động qua Telegram
          </div>
        </div>
      </div>

      {/* Toolbar & Filters */}
      <div className="panel">
        <div
          className="panel-body"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <div className="segmented" role="tablist" aria-label="Lọc trạng thái sổ tiết kiệm">
                <button
                  type="button"
                  className={filterStatus === 'active' ? 'is-active' : ''}
                  onClick={() => setFilterStatus('active')}
                >
                  Đang gửi ({summary?.active_count || 0})
                </button>
                <button
                  type="button"
                  className={filterStatus === 'settled' ? 'is-active' : ''}
                  onClick={() => setFilterStatus('settled')}
                >
                  Đã tất toán ({summary?.settled_count || 0})
                </button>
                <button
                  type="button"
                  className={filterStatus === 'all' ? 'is-active' : ''}
                  onClick={() => setFilterStatus('all')}
                >
                  Tất cả ({data?.items.length || 0})
                </button>
              </div>

              <div style={{ position: 'relative', minWidth: 200 }}>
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
                  placeholder="Tìm tên sổ, ngân hàng, #GD..."
                  style={{ paddingLeft: 30, height: 34 }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
                <RefreshCw size={14} aria-hidden="true" />
                <span>Làm mới</span>
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={openCreateModal}>
                <Plus size={14} aria-hidden="true" />
                <span>Mở sổ tiết kiệm</span>
              </button>
            </div>
          </div>

          {/* Secondary filter row: Bank, Term/Alert/Link, Sort */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--ink-muted)' }}>
              <Filter size={12} /> Lọc:
            </span>
            <select
              className="input"
              aria-label="Lọc theo ngân hàng"
              value={filterBank}
              onChange={(e) => setFilterBank(e.target.value)}
              style={{ height: 32, fontSize: 12.5, width: 'auto', minWidth: 140 }}
            >
              <option value="all">Tất cả ngân hàng</option>
              {bankOptions.map(([code, name]) => (
                <option key={code} value={code}>
                  {name} ({code})
                </option>
              ))}
            </select>

            <select
              className="input"
              aria-label="Lọc theo kỳ hạn và trạng thái"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as TermFilter)}
              style={{ height: 32, fontSize: 12.5, width: 'auto', minWidth: 155 }}
            >
              <option value="all">Tất cả kỳ hạn</option>
              <option value="term">Có kỳ hạn</option>
              <option value="demand">Không kỳ hạn</option>
              <option value="due_soon">Sắp / Đã đáo hạn</option>
              <option value="linked">Đã liên kết giao dịch</option>
              <option value="unlinked">Chưa liên kết giao dịch</option>
            </select>

            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--ink-muted)', marginLeft: 4 }}>
              <ArrowUpDown size={12} /> Sắp xếp:
            </span>
            <select
              className="input"
              aria-label="Sắp xếp sổ tiết kiệm"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              style={{ height: 32, fontSize: 12.5, width: 'auto', minWidth: 155 }}
            >
              <option value="maturity_asc">Đáo hạn gần nhất</option>
              <option value="principal_desc">Tiền gốc cao nhất</option>
              <option value="rate_desc">Lãi suất cao nhất</option>
              <option value="newest">Mới mở gần đây</option>
            </select>

            {hasSecondaryFilters && (
              <button type="button" className="btn btn-sm" onClick={resetFilters}>
                <X size={12} /> Xóa bộ lọc
              </button>
            )}

            {hasSecondaryFilters && filteredItems.length > 0 && (
              <span style={{ fontSize: 12, color: 'var(--ink-muted)', marginLeft: 'auto' }}>
                Đang hiện <strong>{filteredItems.length}</strong> sổ · Gốc{' '}
                <strong className="mono">{formatVND(filteredTotals.principal)}</strong> · Lãi dự kiến{' '}
                <strong className="mono" style={{ color: 'var(--emerald-ink)' }}>
                  +{formatVND(filteredTotals.expectedInterest)}
                </strong>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Savings Books List */}
      {loading && !data ? (
        <div className="panel" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
          Đang tải danh sách sổ tiết kiệm...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="panel" style={{ padding: 32, textAlign: 'center' }}>
          <PiggyBank size={36} strokeWidth={1.6} style={{ color: 'var(--ink-muted)', marginBottom: 8 }} />
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            {hasSecondaryFilters ? 'Không có sổ tiết kiệm khớp bộ lọc' : 'Chưa có sổ tiết kiệm nào'}
          </div>
          <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 14 }}>
            {hasSecondaryFilters
              ? 'Thử xóa bộ lọc hoặc đổi từ khóa tìm kiếm.'
              : 'Thêm sổ tiết kiệm có kỳ hạn hoặc không kỳ hạn để theo dõi tiền lãi, liên kết giao dịch cũ và nhận nhắc lịch tự động qua Telegram.'}
          </div>
          {hasSecondaryFilters ? (
            <button type="button" className="btn" onClick={resetFilters}>
              <X size={14} aria-hidden="true" />
              <span>Xóa bộ lọc</span>
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={openCreateModal}>
              <Plus size={14} aria-hidden="true" />
              <span>Mở sổ tiết kiệm đầu tiên</span>
            </button>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
            gap: 14,
          }}
        >
          {filteredItems.map((item) => {
            const b = item.book;
            const d = item.days_until_maturity;
            const statusBadge =
              b.status === 'settled' ? (
                <span className="badge badge-neutral">Đã tất toán</span>
              ) : item.is_matured ? (
                <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <AlertTriangle size={12} />
                  {d === 0 ? 'Đáo hạn hôm nay' : `Quá hạn ${Math.abs(d || 0)} ngày`}
                </span>
              ) : item.is_due_soon ? (
                <span className="badge badge-warning">Còn {d} ngày đáo hạn</span>
              ) : b.term_months > 0 ? (
                <span className="badge badge-success">Còn {d} ngày</span>
              ) : (
                <span className="badge badge-neutral">Không kỳ hạn</span>
              );

            return (
              <div key={b.id} className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
                <div
                  className="panel-header"
                  style={{ padding: '12px 14px', alignItems: 'flex-start', gap: 8 }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className="bank-pill">{b.bank_code}</span>
                      <strong style={{ fontSize: 14.5 }}>{b.book_name}</strong>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 3 }}>
                      {b.bank_name}
                      {b.account_number ? ` · Số sổ ${b.account_number}` : ''}
                    </div>
                  </div>
                  {statusBadge}
                </div>

                <div
                  className="panel-body"
                  style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Tiền gốc</div>
                      <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                        {formatVND(b.principal)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        Lãi suất · {b.term_months > 0 ? `${b.term_months} tháng` : 'Không kỳ hạn'}
                      </div>
                      <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--emerald-ink)' }}>
                        {b.interest_rate_pct}% / năm
                      </div>
                    </div>
                  </div>

                  {/* Progress bar for term deposits */}
                  {b.term_months > 0 && b.maturity_date && (
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 11.5,
                          color: 'var(--ink-muted)',
                          marginBottom: 4,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Calendar size={11} /> {b.open_date}
                        </span>
                        <span>
                          {item.progress_pct}% ({item.days_elapsed}/{item.total_term_days} ngày)
                        </span>
                        <span>{b.maturity_date}</span>
                      </div>
                      <div
                        style={{
                          height: 6,
                          borderRadius: 999,
                          background: 'var(--bg-well)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${item.progress_pct}%`,
                            height: '100%',
                            background: item.is_matured
                              ? 'var(--danger)'
                              : item.is_due_soon
                                ? 'var(--warning)'
                                : 'var(--emerald-ink)',
                            transition: 'width 0.25s ease',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-well)',
                      fontSize: 12.5,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {b.status === 'settled' ? 'Lãi thực nhận' : 'Lãi tạm tính'}
                      </div>
                      <div className="mono" style={{ fontWeight: 600, color: 'var(--emerald-ink)' }}>
                        +{formatVND(item.accrued_interest)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {b.status === 'settled' ? 'Tổng đã tất toán' : 'Dự kiến nhận cả kỳ'}
                      </div>
                      <div className="mono" style={{ fontWeight: 600 }}>
                        {formatVND(
                          b.status === 'settled' && b.settled_amount !== null
                            ? b.settled_amount
                            : item.expected_maturity_total,
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Linked Transactions Chips */}
                  {(b.linked_open_tx || b.linked_settle_tx) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {b.linked_open_tx && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: 11.5, padding: '3px 8px', height: 'auto' }}
                          onClick={() => onInspectTransaction?.(b.linked_open_tx!.id)}
                          title={b.linked_open_tx.description || `Xem giao dịch mở sổ #${b.linked_open_tx.id}`}
                        >
                          <Link2 size={11} />
                          <span>
                            GD mở #{b.linked_open_tx.id} ({formatVND(b.linked_open_tx.amount)})
                          </span>
                          {onInspectTransaction && <ExternalLink size={10} />}
                        </button>
                      )}
                      {b.linked_settle_tx && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: 11.5, padding: '3px 8px', height: 'auto' }}
                          onClick={() => onInspectTransaction?.(b.linked_settle_tx!.id)}
                          title={b.linked_settle_tx.description || `Xem giao dịch tất toán #${b.linked_settle_tx.id}`}
                        >
                          <Link2 size={11} />
                          <span>
                            GD tất toán #{b.linked_settle_tx.id} (+{formatVND(b.linked_settle_tx.amount)})
                          </span>
                          {onInspectTransaction && <ExternalLink size={10} />}
                        </button>
                      )}
                    </div>
                  )}

                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--ink-muted)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
                    <span>{SAVINGS_ROLLOVER_LABELS[b.rollover_mode]}</span>
                    {b.reminder_enabled && b.status === 'active' && b.term_months > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        · <Bell size={11} /> Nhắc trước {b.reminder_days_before} ngày
                      </span>
                    )}
                  </div>

                  {b.note && (
                    <div style={{ fontSize: 12, color: 'var(--ink-secondary)', fontStyle: 'italic' }}>
                      Ghi chú: {b.note}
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
                    {b.status === 'active' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openSettleModal(item)}
                        >
                          <CheckCircle2 size={13} aria-hidden="true" />
                          <span>Tất toán</span>
                        </button>
                        {b.term_months > 0 && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openRolloverModal(item)}
                          >
                            <RotateCw size={13} aria-hidden="true" />
                            <span>Tái tục</span>
                          </button>
                        )}
                      </>
                    )}
                    <button type="button" className="btn btn-sm" onClick={() => openEditModal(item)}>
                      <Edit3 size={13} aria-hidden="true" />
                      <span>Sửa</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => void handleDelete(item)}
                      aria-label={`Xóa sổ ${b.book_name}`}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen &&
        createPortal(
          <div className="modal-backdrop" onClick={() => !submitting && setModalOpen(false)}>
            <div
              className="modal-card"
              style={{ maxWidth: 580, width: '94vw', maxHeight: '90vh', overflowY: 'auto' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {editingId ? 'Cập nhật sổ tiết kiệm' : 'Mở sổ tiết kiệm mới'}
                </h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => !submitting && setModalOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={15} />
                </button>
              </div>
              <form onSubmit={(e) => void handleSaveBook(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Ngân hàng</span>
                      <select
                        className="input"
                        value={form.bank_code}
                        onChange={(e) => {
                          const code = e.target.value;
                          const matched = VIETQR_BANKS.find((bk) => bk.code === code);
                          setForm((prev) => ({
                            ...prev,
                            bank_code: code,
                            bank_name: matched?.shortName || code,
                          }));
                        }}
                      >
                        {VIETQR_BANKS.map((bk) => (
                          <option key={bk.code} value={bk.code}>
                            {bk.shortName} ({bk.code})
                          </option>
                        ))}
                        <option value="OTHER">Khác</option>
                      </select>
                    </label>

                    <label className="field">
                      <span>Số sổ / Số TK tiết kiệm (tuỳ chọn)</span>
                      <input
                        className="input"
                        value={form.account_number}
                        onChange={(e) => setForm((prev) => ({ ...prev, account_number: e.target.value }))}
                        placeholder="VD: 1029384756"
                      />
                    </label>
                  </div>

                  <label className="field">
                    <span>Tên sổ tiết kiệm *</span>
                    <input
                      className="input"
                      required
                      value={form.book_name}
                      onChange={(e) => setForm((prev) => ({ ...prev, book_name: e.target.value }))}
                      placeholder="VD: Quỹ dự phòng 6 tháng, Tiết kiệm mua nhà..."
                    />
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Số tiền gốc (VNĐ) *</span>
                      <input
                        className="input mono"
                        required
                        inputMode="numeric"
                        value={form.principal}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, principal: e.target.value.replace(/[^\d]/g, '') }))
                        }
                        placeholder="50000000"
                      />
                    </label>

                    <label className="field">
                      <span>Lãi suất (%/năm) *</span>
                      <input
                        className="input mono"
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        required
                        value={form.interest_rate_pct}
                        onChange={(e) => setForm((prev) => ({ ...prev, interest_rate_pct: e.target.value }))}
                      />
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Kỳ hạn</span>
                      <select
                        className="input"
                        value={form.term_months}
                        onChange={(e) => setForm((prev) => ({ ...prev, term_months: Number(e.target.value) }))}
                      >
                        {SAVINGS_TERM_PRESETS.map((p) => (
                          <option key={p.months} value={p.months}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span>Ngày mở sổ</span>
                      <input
                        className="input"
                        type="date"
                        required
                        value={form.open_date}
                        onChange={(e) => setForm((prev) => ({ ...prev, open_date: e.target.value }))}
                      />
                    </label>
                  </div>

                  {/* Live calculation preview */}
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-well)',
                      fontSize: 12.5,
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <span>
                      Đáo hạn:{' '}
                      <strong>{previewMaturityDate || 'Không kỳ hạn'}</strong>
                    </span>
                    <span>
                      Lãi dự kiến:{' '}
                      <strong className="mono" style={{ color: 'var(--emerald-ink)' }}>
                        +{formatVND(previewInterest)}
                      </strong>
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Phương thức đáo hạn</span>
                      <select
                        className="input"
                        value={form.rollover_mode}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, rollover_mode: e.target.value as SavingsRolloverMode }))
                        }
                      >
                        <option value="principal_and_interest">Tái tục gốc & lãi</option>
                        <option value="principal_only">Tái tục gốc, lãi về TK</option>
                        <option value="none">Tất toán toàn bộ về TK</option>
                      </select>
                    </label>

                    <label className="field">
                      <span>Lãi rút trước hạn (%/năm)</span>
                      <input
                        className="input mono"
                        type="number"
                        step="0.05"
                        min="0"
                        max="50"
                        value={form.early_withdrawal_rate_pct}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, early_withdrawal_rate_pct: e.target.value }))
                        }
                      />
                    </label>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={form.reminder_enabled}
                        onChange={(e) => setForm((prev) => ({ ...prev, reminder_enabled: e.target.checked }))}
                      />
                      <span>Nhắc đáo hạn qua Telegram</span>
                    </label>
                    {form.reminder_enabled && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                        <span>trước</span>
                        <input
                          className="input mono"
                          type="number"
                          min="0"
                          max="30"
                          style={{ width: 64, height: 30 }}
                          value={form.reminder_days_before}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, reminder_days_before: Number(e.target.value) }))
                          }
                        />
                        <span>ngày</span>
                      </label>
                    )}
                  </div>

                  {/* Open Transaction Linking */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>Giao dịch chuyển tiền mở sổ</div>
                    <div className="segmented" role="radiogroup" aria-label="Liên kết giao dịch mở sổ">
                      <button
                        type="button"
                        className={form.open_tx_mode === 'none' ? 'is-active' : ''}
                        onClick={() => setForm((prev) => ({ ...prev, open_tx_mode: 'none', linked_open_tx: null }))}
                      >
                        Không liên kết
                      </button>
                      <button
                        type="button"
                        className={form.open_tx_mode === 'link' ? 'is-active' : ''}
                        onClick={() => setForm((prev) => ({ ...prev, open_tx_mode: 'link' }))}
                      >
                        Liên kết giao dịch cũ
                      </button>
                      {!editingId && (
                        <button
                          type="button"
                          className={form.open_tx_mode === 'create' ? 'is-active' : ''}
                          onClick={() => setForm((prev) => ({ ...prev, open_tx_mode: 'create', linked_open_tx: null }))}
                        >
                          Tạo giao dịch chi mới
                        </button>
                      )}
                    </div>

                    {form.open_tx_mode === 'link' && (
                      <>
                        <TransactionPicker
                          direction="debit"
                          selected={form.linked_open_tx}
                          onSelect={(tx) => setForm((prev) => ({ ...prev, linked_open_tx: tx }))}
                          autofillLabel="Điền gốc & ngày"
                          onAutofill={
                            !editingId
                              ? (tx) => {
                                  const matchedBank = VIETQR_BANKS.find((bk) => bk.code === tx.bank_code);
                                  setForm((prev) => ({
                                    ...prev,
                                    principal: String(tx.amount),
                                    open_date: formatShortDate(tx.transaction_date) || prev.open_date,
                                    bank_code: matchedBank?.code || prev.bank_code,
                                    bank_name: matchedBank?.shortName || prev.bank_name,
                                  }));
                                }
                              : undefined
                          }
                        />
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                          <input
                            type="checkbox"
                            checked={form.exclude_linked_open_from_report}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, exclude_linked_open_from_report: e.target.checked }))
                            }
                          />
                          <span>Ẩn giao dịch mở sổ này khỏi báo cáo chi tiêu (tránh tính nhầm là tiền tiêu)</span>
                        </label>
                      </>
                    )}

                    {form.open_tx_mode === 'create' && (
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        Hệ thống sẽ tự tạo giao dịch chi tương ứng (đã ẩn khỏi báo cáo chi tiêu) và liên kết vào sổ này.
                      </div>
                    )}
                  </div>

                  <label className="field">
                    <span>Ghi chú</span>
                    <input
                      className="input"
                      value={form.note}
                      onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                      placeholder="VD: Gửi online trên app, ưu đãi +0.2%..."
                    />
                  </label>
                </div>

                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setModalOpen(false)} disabled={submitting}>
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Tạo sổ tiết kiệm'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Settle Modal */}
      {settleTarget &&
        createPortal(
          <div className="modal-backdrop" onClick={() => !settling && setSettleTarget(null)}>
            <div
              className="modal-card"
              style={{ maxWidth: 520, width: '94vw', maxHeight: '90vh', overflowY: 'auto' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 style={{ margin: 0, fontSize: 16 }}>Tất toán sổ tiết kiệm</h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => !settling && setSettleTarget(null)}
                  aria-label="Đóng"
                >
                  <X size={15} />
                </button>
              </div>
              <form onSubmit={(e) => void handleConfirmSettle(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: 13 }}>
                    <strong>{settleTarget.book.book_name}</strong> ({settleTarget.book.bank_name}) · Gốc{' '}
                    <strong className="mono">{formatVND(settleTarget.book.principal)}</strong>
                  </div>

                  {settleTarget.book.term_months > 0 && (
                    <div className="segmented">
                      <button
                        type="button"
                        className={!settleEarly ? 'is-active' : ''}
                        onClick={() => {
                          setSettleEarly(false);
                          setSettleAmount(String(settleTarget.expected_maturity_total));
                        }}
                      >
                        Đúng hạn ({formatVND(settleTarget.expected_maturity_total)})
                      </button>
                      <button
                        type="button"
                        className={settleEarly ? 'is-active' : ''}
                        onClick={() => {
                          setSettleEarly(true);
                          setSettleAmount(
                            String(settleTarget.book.principal + settleTarget.early_withdrawal_interest),
                          );
                        }}
                      >
                        Rút trước hạn ({settleTarget.book.early_withdrawal_rate_pct}%/năm)
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Tổng tiền thực nhận (Gốc + Lãi)</span>
                      <input
                        className="input mono"
                        required
                        inputMode="numeric"
                        value={settleAmount}
                        onChange={(e) => setSettleAmount(e.target.value.replace(/[^\d]/g, ''))}
                      />
                    </label>
                    <label className="field">
                      <span>Ngày tất toán</span>
                      <input
                        className="input"
                        type="date"
                        required
                        value={settleDate}
                        onChange={(e) => setSettleDate(e.target.value)}
                      />
                    </label>
                  </div>

                  {/* Settle Transaction Linking */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>Giao dịch nhận tiền tất toán</div>
                    <div className="segmented" role="radiogroup" aria-label="Giao dịch tất toán">
                      <button
                        type="button"
                        className={settleTxMode === 'create' ? 'is-active' : ''}
                        onClick={() => {
                          setSettleTxMode('create');
                          setSettleLinkedTx(null);
                        }}
                      >
                        Tạo giao dịch thu mới
                      </button>
                      <button
                        type="button"
                        className={settleTxMode === 'link' ? 'is-active' : ''}
                        onClick={() => setSettleTxMode('link')}
                      >
                        Liên kết giao dịch cũ
                      </button>
                      <button
                        type="button"
                        className={settleTxMode === 'none' ? 'is-active' : ''}
                        onClick={() => {
                          setSettleTxMode('none');
                          setSettleLinkedTx(null);
                        }}
                      >
                        Không ghi GD
                      </button>
                    </div>

                    {settleTxMode === 'link' && (
                      <TransactionPicker
                        direction="credit"
                        selected={settleLinkedTx}
                        onSelect={setSettleLinkedTx}
                        autofillLabel="Lấy số tiền & ngày"
                        onAutofill={(tx) => {
                          setSettleAmount(String(tx.amount));
                          const d = formatShortDate(tx.transaction_date);
                          if (d) setSettleDate(d);
                        }}
                      />
                    )}
                  </div>

                  <label className="field">
                    <span>Ghi chú tất toán (tuỳ chọn)</span>
                    <input
                      className="input"
                      value={settleNote}
                      onChange={(e) => setSettleNote(e.target.value)}
                      placeholder="VD: Chuyển về TK thanh toán VCB..."
                    />
                  </label>
                </div>

                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setSettleTarget(null)} disabled={settling}>
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={settling}>
                    {settling ? 'Đang xử lý...' : 'Xác nhận tất toán'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Rollover Modal */}
      {rolloverTarget &&
        createPortal(
          <div className="modal-backdrop" onClick={() => !rollingOver && setRolloverTarget(null)}>
            <div className="modal-card" style={{ maxWidth: 460, width: '92vw' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3 style={{ margin: 0, fontSize: 16 }}>Tái tục sổ tiết kiệm sang kỳ mới</h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => !rollingOver && setRolloverTarget(null)}
                  aria-label="Đóng"
                >
                  <X size={15} />
                </button>
              </div>
              <form onSubmit={(e) => void handleConfirmRollover(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: 13 }}>
                    Sổ cũ <strong>{rolloverTarget.book.book_name}</strong> sẽ được đánh dấu đã tất toán và tạo sổ mới nối tiếp từ ngày{' '}
                    <strong>{rolloverTarget.book.maturity_date || toVnDateString()}</strong>.
                  </div>

                  <label className="field">
                    <span>Hình thức tái tục</span>
                    <select
                      className="input"
                      value={rolloverMode}
                      onChange={(e) =>
                        setRolloverMode(e.target.value as 'principal_and_interest' | 'principal_only')
                      }
                    >
                      <option value="principal_and_interest">
                        Gốc + Lãi ({formatVND(rolloverTarget.expected_maturity_total)})
                      </option>
                      <option value="principal_only">
                        Chỉ tái tục Gốc ({formatVND(rolloverTarget.book.principal)})
                      </option>
                    </select>
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label className="field">
                      <span>Kỳ hạn mới</span>
                      <select
                        className="input"
                        value={rolloverTerm}
                        onChange={(e) => setRolloverTerm(Number(e.target.value))}
                      >
                        {SAVINGS_TERM_PRESETS.filter((p) => p.months > 0).map((p) => (
                          <option key={p.months} value={p.months}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Lãi suất kỳ mới (%/năm)</span>
                      <input
                        className="input mono"
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={rolloverRate}
                        onChange={(e) => setRolloverRate(e.target.value)}
                      />
                    </label>
                  </div>
                </div>

                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setRolloverTarget(null)} disabled={rollingOver}>
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={rollingOver}>
                    {rollingOver ? 'Đang tái tục...' : 'Xác nhận tái tục'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
