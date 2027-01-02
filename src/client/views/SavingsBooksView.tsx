import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  Edit3,
  Image as ImageIcon,
  ExternalLink,
  Camera,
  Link2,
  PiggyBank,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { VIETQR_BANKS } from '../../shared/banks';
import {
  SAVINGS_INTEREST_PAYMENT_LABELS,
  SAVINGS_ROLLOVER_LABELS,
  SAVINGS_TERM_PRESETS,
  calculateSimpleInterest,
  computeMaturityDate,
  diffDaysYmd,
  toVnDateString,
} from '../../shared/savings';
import type {
  SavingsBookSummary,
  SavingsBookVisionExtraction,
  SavingsInterestPaymentMode,
  SavingsLinkedTxPreview,
  SavingsOverviewResponse,
  SavingsRolloverMode,
  TransactionRecord,
} from '../../shared/types';
import { formatVND } from '../../shared/vietqr';
import { api } from '../api';
import { CsvImportExportButtons } from '../components/CsvImportExportButtons';
import { fileToBoundedDataUrl } from '../push';
import type { ToastTone } from '../components/Toast';

interface SavingsBooksViewProps {
  refreshTrigger?: number;
  onTransactionCreated?: () => void;
  onInspectTransaction?: (id: number) => void;
  notify: (msg: string, type?: ToastTone) => void;
}

type OpenTxMode = 'none' | 'create' | 'link';
type SettleTxMode = 'create' | 'link' | 'none';
type InterestTxMode = 'none' | 'create' | 'link';
interface ScannedBookDraft {
  uid: string;
  fileName: string;
  selected: boolean;
  bank_code: string;
  bank_name: string;
  book_name: string;
  account_number: string;
  principal: string;
  interest_rate_pct: string;
  term_months: number;
  open_date: string;
  interest_payment_mode: SavingsInterestPaymentMode;
  rollover_mode: SavingsRolloverMode;
  note: string;
  image_data_url?: string | null;
  confidence: number;
  error?: string;
}

type TermFilter = 'all' | 'term' | 'demand' | 'due_soon' | 'linked' | 'unlinked' | 'upfront' | 'end_of_term' | 'monthly';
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
  interest_payment_mode: SavingsInterestPaymentMode;
  early_withdrawal_rate_pct: string;
  reminder_enabled: boolean;
  reminder_days_before: number;
  note: string;
  image_data_url: string | null;
  open_tx_mode: OpenTxMode;
  linked_open_tx: SavingsLinkedTxPreview | null;
  exclude_linked_open_from_report: boolean;
  interest_tx_mode: InterestTxMode;
  linked_interest_tx: SavingsLinkedTxPreview | null;
  exclude_linked_interest_from_report: boolean;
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
    interest_payment_mode: 'end_of_term',
    early_withdrawal_rate_pct: '0.1',
    reminder_enabled: true,
    reminder_days_before: 3,
    note: '',
    image_data_url: null,
    open_tx_mode: 'none',
    linked_open_tx: null,
    exclude_linked_open_from_report: true,
    interest_tx_mode: 'none',
    linked_interest_tx: null,
    exclude_linked_interest_from_report: false,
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
              <strong>{selected.bank_code}</strong>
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
                        {formatShortDate(tx.transaction_date)}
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
  const [filterStatus, setFilterStatus] = useState<'active' | 'settled' | 'all'>(() => {
    try {
      const saved = window.localStorage.getItem('pp_savings_filter_status');
      return saved === 'active' || saved === 'settled' || saved === 'all' ? saved : 'active';
    } catch {
      return 'active';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('pp_savings_filter_status', filterStatus);
    } catch {
      // ignore storage errors
    }
  }, [filterStatus]);
  const [filterBank, setFilterBank] = useState<string>('all');
  const [showSavingsFilters, setShowSavingsFilters] = useState(false);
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
  const [rolloverInterestTxMode, setRolloverInterestTxMode] = useState<SettleTxMode>('none');
  const [rolloverLinkedTx, setRolloverLinkedTx] = useState<SavingsLinkedTxPreview | null>(null);
  const [rollingOver, setRollingOver] = useState(false);

  // AI Vision Scan state (both single-form & batch modal)
  const [formScanning, setFormScanning] = useState(false);
  const [batchScanOpen, setBatchScanOpen] = useState(false);
  const [batchScanning, setBatchScanning] = useState(false);
  const [batchScanProgress, setBatchScanProgress] = useState('');
  const [batchDrafts, setBatchDrafts] = useState<ScannedBookDraft[]>([]);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [editImageTouched, setEditImageTouched] = useState(false);
  const activeEditBookIdRef = useRef<number | null>(null);
  const [batchImporting, setBatchImporting] = useState(false);
  const [batchCreateOpenTx, setBatchCreateOpenTx] = useState(false);
  const [batchCreateInterestTx, setBatchCreateInterestTx] = useState(false);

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
      if (filterType === 'upfront' && b.interest_payment_mode !== 'upfront') return false;
      if (filterType === 'end_of_term' && b.interest_payment_mode !== 'end_of_term') return false;
      if (filterType === 'monthly' && b.interest_payment_mode !== 'monthly') return false;
      if (filterType === 'linked' && !b.linked_open_tx_id && !b.linked_interest_tx_id && !b.linked_settle_tx_id) return false;
      if (filterType === 'unlinked' && (b.linked_open_tx_id || b.linked_interest_tx_id || b.linked_settle_tx_id)) return false;
      if (!q) return true;
      return (
        b.book_name.toLowerCase().includes(q) ||
        b.bank_name.toLowerCase().includes(q) ||
        b.bank_code.toLowerCase().includes(q) ||
        b.account_number.toLowerCase().includes(q) ||
        b.note.toLowerCase().includes(q) ||
        (b.linked_open_tx?.description.toLowerCase().includes(q) ?? false) ||
        (b.linked_interest_tx?.description.toLowerCase().includes(q) ?? false) ||
        (b.linked_settle_tx?.description.toLowerCase().includes(q) ?? false) ||
        (b.linked_open_tx_id ? `#${b.linked_open_tx_id}`.includes(q) : false) ||
        (b.linked_interest_tx_id ? `#${b.linked_interest_tx_id}`.includes(q) : false) ||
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

  const applyVisionExtractionToForm = (ext: SavingsBookVisionExtraction) => {
    const matchedBank = ext.bank_code
      ? VIETQR_BANKS.find((bk) => bk.code === ext.bank_code)
      : ext.bank_name
        ? VIETQR_BANKS.find((bk) => bk.shortName.toLowerCase() === ext.bank_name!.toLowerCase())
        : undefined;
    setForm((prev) => ({
      ...prev,
      bank_code: matchedBank?.code || ext.bank_code || prev.bank_code,
      bank_name: matchedBank?.shortName || ext.bank_name || prev.bank_name,
      book_name: ext.book_name || prev.book_name,
      account_number: ext.account_number || prev.account_number,
      principal: ext.principal && ext.principal > 0 ? String(ext.principal) : prev.principal,
      interest_rate_pct:
        ext.interest_rate_pct !== null && ext.interest_rate_pct !== undefined
          ? String(ext.interest_rate_pct)
          : prev.interest_rate_pct,
      term_months:
        ext.term_months !== null && ext.term_months !== undefined ? ext.term_months : prev.term_months,
      open_date: ext.open_date || prev.open_date,
      interest_payment_mode: ext.interest_payment_mode || prev.interest_payment_mode,
      rollover_mode: ext.rollover_mode || prev.rollover_mode,
      note: ext.note || prev.note,
    }));
  };

  const scanImageIntoForm = async (blob: Blob) => {
    setFormScanning(true);
    try {
      const dataUrl = await fileToBoundedDataUrl(blob);
      const res = await api.extractSavingsBook({ image_data_url: dataUrl });
      const ext = res.data;
      if (!ext.is_savings_book && (!ext.principal || ext.principal <= 0)) {
        notify('Không nhận diện được thông tin sổ tiết kiệm rõ ràng từ ảnh này', 'info');
        return;
      }
      applyVisionExtractionToForm(ext);
      setEditImageTouched(true);
      setForm((prev) => ({ ...prev, image_data_url: dataUrl }));
      notify(
        `AI đã điền thông tin${ext.principal ? ` (${formatVND(ext.principal)})` : ''} — kiểm tra lại trước khi lưu`,
        'ok',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không quét được ảnh sổ tiết kiệm', 'error');
    } finally {
      setFormScanning(false);
    }
  };

  const handleBatchFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) {
      notify('Vui lòng chọn ít nhất 1 file ảnh', 'info');
      return;
    }
    setBatchScanning(true);
    const nextDrafts: ScannedBookDraft[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const f = list[i];
      setBatchScanProgress(`Đang quét ảnh ${i + 1}/${list.length}: ${f.name}`);
      try {
        const dataUrl = await fileToBoundedDataUrl(f);
        const res = await api.extractSavingsBook({ image_data_url: dataUrl });
        const ext = res.data;
        const matchedBank = ext.bank_code
          ? VIETQR_BANKS.find((bk) => bk.code === ext.bank_code)
          : undefined;
        nextDrafts.push({
          uid: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          fileName: f.name,
          selected: Boolean(ext.principal && ext.principal > 0),
          bank_code: matchedBank?.code || ext.bank_code || 'VCB',
          bank_name: matchedBank?.shortName || ext.bank_name || 'Vietcombank',
          book_name: ext.book_name || `Sổ tiết kiệm ${ext.bank_name || ''}`.trim(),
          account_number: ext.account_number || '',
          principal: ext.principal ? String(ext.principal) : '',
          interest_rate_pct: ext.interest_rate_pct !== null ? String(ext.interest_rate_pct) : '0',
          term_months: ext.term_months ?? 6,
          open_date: ext.open_date || toVnDateString(),
          interest_payment_mode: ext.interest_payment_mode || 'end_of_term',
          rollover_mode: ext.rollover_mode || 'principal_and_interest',
          note: ext.note || '',
          image_data_url: dataUrl,
          confidence: ext.confidence,
          error: !ext.principal ? 'Không đọc được số tiền gốc — vui lòng nhập tay' : undefined,
        });
      } catch (err) {
        nextDrafts.push({
          uid: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          fileName: f.name,
          selected: false,
          bank_code: 'VCB',
          bank_name: 'Vietcombank',
          book_name: f.name.replace(/\.[^.]+$/, ''),
          account_number: '',
          principal: '',
          interest_rate_pct: '0',
          term_months: 6,
          open_date: toVnDateString(),
          interest_payment_mode: 'end_of_term',
          rollover_mode: 'principal_and_interest',
          note: '',
          confidence: 0,
          error: err instanceof Error ? err.message : 'Lỗi quét ảnh',
        });
      }
    }
    setBatchDrafts((prev) => [...prev, ...nextDrafts]);
    setBatchScanning(false);
    setBatchScanProgress('');
  };

  const handleImportBatchDrafts = async () => {
    const selected = batchDrafts.filter((d) => d.selected);
    if (selected.length === 0) {
      notify('Vui lòng chọn ít nhất 1 sổ hợp lệ để nhập', 'info');
      return;
    }
    setBatchImporting(true);
    let okCount = 0;
    let failCount = 0;
    let createdTxAny = false;
    for (const d of selected) {
      const principalNum = Math.round(Number(String(d.principal).replace(/[^\d]/g, '')));
      if (!d.book_name.trim() || !Number.isFinite(principalNum) || principalNum <= 0) {
        failCount += 1;
        continue;
      }
      try {
        await api.createSavingsBook({
          bank_code: d.bank_code,
          bank_name: d.bank_name,
          book_name: d.book_name.trim(),
          account_number: d.account_number.trim(),
          principal: principalNum,
          interest_rate_pct: Number(d.interest_rate_pct) || 0,
          term_months: Number(d.term_months) || 0,
          open_date: d.open_date,
          interest_payment_mode: d.interest_payment_mode,
          rollover_mode: d.rollover_mode,
          note: d.note.trim(),
          image_data_url: d.image_data_url ?? null,
          create_transaction: batchCreateOpenTx,
          create_interest_transaction:
            batchCreateInterestTx && d.interest_payment_mode === 'upfront',
        });
        okCount += 1;
        if (batchCreateOpenTx || (batchCreateInterestTx && d.interest_payment_mode === 'upfront')) {
          createdTxAny = true;
        }
      } catch {
        failCount += 1;
      }
    }
    setBatchImporting(false);
    if (okCount > 0) {
      notify(
        `Đã nhập ${okCount} sổ tiết kiệm${failCount > 0 ? ` (${failCount} sổ lỗi)` : ''}`,
        failCount > 0 ? 'info' : 'ok',
      );
      if (createdTxAny) onTransactionCreated?.();
      setBatchScanOpen(false);
      setBatchDrafts([]);
      await load();
    } else {
      notify('Không nhập được sổ nào — kiểm tra lại tên sổ và tiền gốc', 'error');
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    setForm(defaultForm());
    setModalOpen(true);
  };

  const openEditModal = (item: SavingsBookSummary) => {
    const b = item.book;
    activeEditBookIdRef.current = b.id;
    setEditingId(b.id);
    setEditImageTouched(false);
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
      interest_payment_mode: b.interest_payment_mode || 'end_of_term',
      early_withdrawal_rate_pct: String(b.early_withdrawal_rate_pct),
      reminder_enabled: b.reminder_enabled,
      reminder_days_before: b.reminder_days_before,
      note: b.note,
      image_data_url: b.image_data_url ?? null,
      open_tx_mode: b.linked_open_tx_id ? 'link' : 'none',
      linked_open_tx: b.linked_open_tx || null,
      exclude_linked_open_from_report: b.linked_open_tx?.exclude_from_report ?? true,
      interest_tx_mode: b.linked_interest_tx_id ? 'link' : 'none',
      linked_interest_tx: b.linked_interest_tx || null,
      exclude_linked_interest_from_report: b.linked_interest_tx?.exclude_from_report ?? false,
    });
    setModalOpen(true);
    if (b.has_image && !b.image_data_url) {
      void api.getSavingsBook(b.id).then((res) => {
        if (activeEditBookIdRef.current !== b.id) return;
        const fetchedImg = res.data.book.image_data_url ?? null;
        if (fetchedImg) {
          setForm((prev) => (prev.image_data_url ? prev : { ...prev, image_data_url: fetchedImg }));
        }
      }).catch(() => {});
    }
  };

  const computeDefaultSettleAmount = (item: SavingsBookSummary, early: boolean) => {
    if (!early) return item.expected_maturity_total;
    const payMode = item.book.interest_payment_mode || 'end_of_term';
    if (payMode === 'upfront') {
      return Math.max(
        0,
        item.book.principal - Math.max(0, item.expected_interest - item.early_withdrawal_interest),
      );
    }
    if (payMode === 'monthly') return item.book.principal;
    return item.book.principal + item.early_withdrawal_interest;
  };

  const openSettleModal = (item: SavingsBookSummary) => {
    const early = !item.is_matured && item.book.term_months > 0;
    setSettleTarget(item);
    setSettleEarly(early);
    const defaultAmt = computeDefaultSettleAmount(item, early);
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
    setRolloverInterestTxMode('none');
    setRolloverLinkedTx(null);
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
      notify('Vui lòng chọn giao dịch mở sổ cũ để liên kết hoặc đổi chế độ', 'error');
      return;
    }
    if (form.interest_payment_mode === 'upfront' && form.interest_tx_mode === 'link' && !form.linked_interest_tx) {
      notify('Vui lòng chọn giao dịch nhận lãi đầu kỳ cũ để liên kết hoặc đổi chế độ', 'error');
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
        interest_payment_mode: form.interest_payment_mode,
        early_withdrawal_rate_pct: Number(form.early_withdrawal_rate_pct) || 0.1,
        reminder_enabled: form.reminder_enabled,
        reminder_days_before: Number(form.reminder_days_before) || 3,
        note: form.note.trim(),
        ...(editingId && !editImageTouched ? {} : { image_data_url: form.image_data_url ?? null }),
      };
      const upfrontInterestTxLink =
        form.interest_payment_mode === 'upfront' && form.interest_tx_mode === 'link'
          ? form.linked_interest_tx?.id ?? null
          : null;
      const excludeInterestFromReport =
        form.interest_payment_mode === 'upfront' && form.interest_tx_mode === 'link'
          ? form.exclude_linked_interest_from_report
          : false;

      if (editingId) {
        await api.updateSavingsBook(editingId, {
          ...basePayload,
          linked_open_tx_id: form.open_tx_mode === 'link' ? form.linked_open_tx?.id ?? null : null,
          exclude_linked_open_from_report:
            form.open_tx_mode === 'link' ? form.exclude_linked_open_from_report : false,
          linked_interest_tx_id: upfrontInterestTxLink,
          exclude_linked_interest_from_report: excludeInterestFromReport,
        });
        notify('Đã cập nhật sổ tiết kiệm', 'ok');
        if (
          (form.open_tx_mode === 'link' && form.exclude_linked_open_from_report) ||
          excludeInterestFromReport
        ) {
          onTransactionCreated?.();
        }
      } else {
        const createUpfrontInterestTx =
          form.interest_payment_mode === 'upfront' && form.interest_tx_mode === 'create';
        await api.createSavingsBook({
          ...basePayload,
          create_transaction: form.open_tx_mode === 'create',
          linked_open_tx_id: form.open_tx_mode === 'link' ? form.linked_open_tx?.id ?? null : null,
          exclude_linked_open_from_report:
            form.open_tx_mode === 'link' ? form.exclude_linked_open_from_report : false,
          create_interest_transaction: createUpfrontInterestTx,
          linked_interest_tx_id: upfrontInterestTxLink,
          exclude_linked_interest_from_report: excludeInterestFromReport,
        });
        notify('Đã mở sổ tiết kiệm mới', 'ok');
        if (
          form.open_tx_mode === 'create' ||
          createUpfrontInterestTx ||
          (form.open_tx_mode === 'link' && form.exclude_linked_open_from_report) ||
          excludeInterestFromReport
        ) {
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
      {/* Unified Header + 2x2/4-col Metric Strip + Compact Filter Grid */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <PiggyBank size={17} aria-hidden="true" />
              <span>Quản lý sổ tiết kiệm &amp; Đáo hạn</span>
            </h2>
            <p className="panel-subtitle" style={{ margin: '3px 0 0' }}>
              Theo dõi gốc, lãi tạm tính, ngày đáo hạn, liên kết giao dịch mở/tất toán và nhắc lịch tự động.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <CsvImportExportButtons
              exportUrl={api.exportSavingsBooksCsvUrl()}
              onImportCsv={api.importSavingsBooksCsv}
              onImported={() => void load()}
              entityLabel="sổ tiết kiệm"
            />
            <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setBatchDrafts([]);
                setBatchScanOpen(true);
              }}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>Quét ảnh AI</span>
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreateModal}>
              <Plus size={14} aria-hidden="true" />
              <span>Mở sổ mới</span>
            </button>
          </div>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="metric-strip" style={{ marginBottom: 0 }}>
            <div className="metric-cell">
              <div className="metric-label">
                <span>Tổng tiền gốc</span>
                <PiggyBank size={15} style={{ color: 'var(--brand)' }} aria-hidden="true" />
              </div>
              <div className="metric-value" style={{ color: 'var(--brand-ink)' }}>
                {formatVND(summary?.total_principal || 0)}
              </div>
              <div className="metric-foot">{summary?.active_count || 0} sổ đang gửi</div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Lãi tạm tính</span>
                <CheckCircle2 size={15} style={{ color: 'var(--emerald-ink)' }} aria-hidden="true" />
              </div>
              <div className="metric-value" style={{ color: 'var(--emerald-ink)' }}>
                +{formatVND(summary?.total_accrued_interest || 0)}
              </div>
              <div className="metric-foot">Theo số ngày đã gửi</div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Lãi đáo hạn</span>
                <Calendar size={15} style={{ color: 'var(--ink-secondary)' }} aria-hidden="true" />
              </div>
              <div className="metric-value">+{formatVND(summary?.total_expected_interest || 0)}</div>
              <div className="metric-foot">
                Tổng: {formatVND((summary?.total_principal || 0) + (summary?.total_expected_interest || 0))}
              </div>
            </div>

            <div className="metric-cell">
              <div className="metric-label">
                <span>Sắp đáo hạn</span>
                <Bell
                  size={15}
                  style={{ color: (summary?.due_soon_count || 0) > 0 ? 'var(--warning)' : 'var(--ink-secondary)' }}
                  aria-hidden="true"
                />
              </div>
              <div
                className="metric-value"
                style={{ color: (summary?.due_soon_count || 0) > 0 ? 'var(--warning)' : undefined }}
              >
                {summary?.due_soon_count || 0} sổ
              </div>
              <div className="metric-foot">{summary?.settled_count || 0} sổ đã tất toán</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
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

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 220px', maxWidth: 380 }}>
              <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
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
              {(() => {
                const advCount =
                  (filterBank !== 'all' ? 1 : 0) +
                  (filterType !== 'all' ? 1 : 0) +
                  (sortBy !== 'maturity_asc' ? 1 : 0);
                return (
                  <button
                    type="button"
                    className={`btn btn-sm ${showSavingsFilters || advCount > 0 ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ height: 34, flexShrink: 0 }}
                    aria-expanded={showSavingsFilters}
                    onClick={() => setShowSavingsFilters((v) => !v)}
                  >
                    <SlidersHorizontal size={13} aria-hidden="true" />
                    <span>Lọc{advCount > 0 ? ` (${advCount})` : ''}</span>
                  </button>
                );
              })()}
              {hasSecondaryFilters && (
                <button type="button" className="btn btn-sm btn-ghost" style={{ height: 34, flexShrink: 0 }} onClick={resetFilters}>
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Collapsible secondary filter grid: Bank, Term/Alert/Link, Sort */}
          {showSavingsFilters && (
            <div className="compact-filter-grid" style={{ paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
              <select
                className="input"
                aria-label="Lọc theo ngân hàng"
                value={filterBank}
                onChange={(e) => setFilterBank(e.target.value)}
                style={{ height: 32, fontSize: 12.5 }}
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
                style={{ height: 32, fontSize: 12.5 }}
              >
                <option value="all">Tất cả kỳ hạn</option>
                <option value="term">Có kỳ hạn</option>
                <option value="demand">Không kỳ hạn</option>
                <option value="due_soon">Sắp / Đã đáo hạn</option>
                <option value="linked">Đã liên kết GD</option>
                <option value="unlinked">Chưa liên kết GD</option>
              </select>

              <select
                className="input"
                aria-label="Sắp xếp sổ tiết kiệm"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                style={{ height: 32, fontSize: 12.5 }}
              >
                <option value="maturity_asc">Sắp xếp: Đáo hạn gần nhất</option>
                <option value="principal_desc">Sắp xếp: Tiền gốc cao nhất</option>
                <option value="rate_desc">Sắp xếp: Lãi suất cao nhất</option>
                <option value="newest">Sắp xếp: Mới mở gần đây</option>
              </select>
            </div>
          )}

          {hasSecondaryFilters && filteredItems.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              Đang hiện <strong>{filteredItems.length}</strong> sổ · Gốc{' '}
              <strong className="mono">{formatVND(filteredTotals.principal)}</strong> · Lãi dự kiến{' '}
              <strong className="mono" style={{ color: 'var(--emerald-ink)' }}>
                +{formatVND(filteredTotals.expectedInterest)}
              </strong>
            </div>
          )}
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
        <div className="card-grid-responsive">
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
                      {b.interest_payment_mode !== 'end_of_term' && (
                        <span className="badge badge-info" style={{ fontSize: 11 }}>
                          {SAVINGS_INTEREST_PAYMENT_LABELS[b.interest_payment_mode]}
                        </span>
                      )}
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Tiền gốc</div>
                      <div className="mono" style={{ fontSize: 'clamp(16px, 4.4vw, 18px)', fontWeight: 700, overflowWrap: 'anywhere' }}>
                        {formatVND(b.principal)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', minWidth: 0 }}>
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
                          gap: 6,
                          flexWrap: 'wrap',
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
                      gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-well)',
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {b.status === 'settled'
                          ? 'Lãi thực nhận'
                          : b.interest_payment_mode === 'upfront'
                            ? 'Lãi đầu kỳ đã nhận'
                            : 'Lãi tạm tính'}
                      </div>
                      <div className="mono" style={{ fontWeight: 600, color: 'var(--emerald-ink)', overflowWrap: 'anywhere' }}>
                        +{formatVND(item.accrued_interest)}
                      </div>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {b.status === 'settled'
                          ? 'Tổng đã tất toán'
                          : b.interest_payment_mode === 'upfront' || b.interest_payment_mode === 'monthly'
                            ? 'Gốc nhận khi đáo hạn'
                            : 'Dự kiến nhận cả kỳ'}
                      </div>
                      <div className="mono" style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                        {formatVND(
                          b.status === 'settled' && b.settled_amount !== null
                            ? b.settled_amount
                            : item.expected_maturity_total,
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Linked Transactions Chips */}
                  {(b.linked_open_tx || b.linked_interest_tx || b.linked_settle_tx) && (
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
                            GD mở ({formatVND(b.linked_open_tx.amount)})
                          </span>
                          {onInspectTransaction && <ExternalLink size={10} />}
                        </button>
                      )}
                      {b.linked_interest_tx && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: 11.5, padding: '3px 8px', height: 'auto' }}
                          onClick={() => onInspectTransaction?.(b.linked_interest_tx!.id)}
                          title={b.linked_interest_tx.description || `Xem giao dịch nhận lãi #${b.linked_interest_tx.id}`}
                        >
                          <Link2 size={11} />
                          <span>
                            GD lãi (+{formatVND(b.linked_interest_tx.amount)})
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
                            GD tất toán (+{formatVND(b.linked_settle_tx.amount)})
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
                    <span>
                      {SAVINGS_INTEREST_PAYMENT_LABELS[b.interest_payment_mode || 'end_of_term']} ·{' '}
                      {SAVINGS_ROLLOVER_LABELS[b.rollover_mode]}
                    </span>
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
                    {(b.has_image || b.image_data_url) && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Xem ảnh chụp sổ tiết kiệm"
                        onClick={() => {
                          if (b.image_data_url) {
                            setPreviewImageUrl(b.image_data_url);
                            return;
                          }
                          void api
                            .getSavingsBook(b.id)
                            .then((res) => {
                              if (res.data.book.image_data_url) {
                                setPreviewImageUrl(res.data.book.image_data_url);
                              } else {
                                notify('Không tìm thấy ảnh đính kèm của sổ này', 'info');
                              }
                            })
                            .catch((err) => {
                              notify(err instanceof Error ? err.message : 'Không tải được ảnh sổ tiết kiệm', 'error');
                            });
                        }}
                      >
                        <ImageIcon size={13} aria-hidden="true" />
                      </button>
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
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !submitting && setModalOpen(false)}>
            <div
              className="modal-card"
              style={{ maxWidth: 620 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>
                    {editingId ? 'Cập nhật sổ tiết kiệm' : 'Mở sổ tiết kiệm mới'}
                  </h3>
                  <p className="panel-sub" style={{ margin: '2px 0 0' }}>
                    Theo dõi tiền gốc, lãi dự kiến, ngày đáo hạn và nhắc lịch tự động qua Telegram.
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => !submitting && setModalOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <form
                onSubmit={(e) => void handleSaveBook(e)}
                onPaste={(e) => {
                  const items = e.clipboardData?.items;
                  if (!items) return;
                  for (const item of Array.from(items)) {
                    if (item.type.startsWith('image/')) {
                      const blob = item.getAsFile();
                      if (blob) {
                        e.preventDefault();
                        void scanImageIntoForm(blob);
                      }
                      break;
                    }
                  }
                }}
              >
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {!editingId && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-well)',
                        border: '1px dashed var(--border-strong)',
                        fontSize: 12.5,
                      }}
                    >
                      <span style={{ color: 'var(--ink-muted)' }}>
                        Chụp màn hình sổ tiết kiệm (Vikki, CAKE...) hoặc dán Ctrl+V để AI điền tự động
                      </span>
                      <label className="btn btn-sm" style={{ cursor: formScanning ? 'wait' : 'pointer' }}>
                        <Camera size={13} aria-hidden="true" />
                        <span>{formScanning ? 'Đang quét...' : 'Quét ảnh sổ (AI)'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          disabled={formScanning}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void scanImageIntoForm(f);
                          }}
                        />
                      </label>
                    </div>
                  )}
                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Ngân hàng</span>
                      <select
                        className="select"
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
                      <span className="field-label">Số sổ / Số TK (tuỳ chọn)</span>
                      <input
                        className="input mono"
                        value={form.account_number}
                        onChange={(e) => setForm((prev) => ({ ...prev, account_number: e.target.value }))}
                        placeholder="VD: 1029384756"
                      />
                    </label>

                    <label className="field" style={{ gridColumn: '1 / -1' }}>
                      <span className="field-label">Tên sổ tiết kiệm *</span>
                      <input
                        className="input"
                        required
                        value={form.book_name}
                        onChange={(e) => setForm((prev) => ({ ...prev, book_name: e.target.value }))}
                        placeholder="VD: Quỹ dự phòng 6 tháng, Tiết kiệm mua nhà..."
                      />
                    </label>

                    <label className="field">
                      <span className="field-label">Số tiền gốc (VNĐ) *</span>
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
                      <span className="field-label">Lãi suất (%/năm) *</span>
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

                    <label className="field">
                      <span className="field-label">Kỳ hạn</span>
                      <select
                        className="select"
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
                      <span className="field-label">Ngày mở sổ</span>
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
                      {form.interest_payment_mode === 'upfront' ? 'Lãi đầu kỳ:' : 'Lãi dự kiến:'}{' '}
                      <strong className="mono" style={{ color: 'var(--emerald-ink)' }}>
                        +{formatVND(previewInterest)}
                      </strong>
                    </span>
                  </div>

                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Hình thức trả lãi</span>
                      <select
                        className="select"
                        value={form.interest_payment_mode}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            interest_payment_mode: e.target.value as SavingsInterestPaymentMode,
                          }))
                        }
                      >
                        <option value="end_of_term">Lãi cuối kỳ</option>
                        <option value="upfront">Lãi đầu kỳ</option>
                        <option value="monthly">Lãi định kỳ hàng tháng</option>
                      </select>
                    </label>

                    <label className="field">
                      <span className="field-label">Phương thức đáo hạn</span>
                      <select
                        className="select"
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

                  </div>

                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Lãi rút trước hạn (%/năm)</span>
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

                  {form.interest_payment_mode === 'upfront' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                        Giao dịch nhận lãi đầu kỳ (+{formatVND(previewInterest)})
                      </div>
                      <div className="segmented" role="radiogroup" aria-label="Liên kết giao dịch nhận lãi đầu kỳ">
                        <button
                          type="button"
                          className={form.interest_tx_mode === 'none' ? 'is-active' : ''}
                          onClick={() =>
                            setForm((prev) => ({ ...prev, interest_tx_mode: 'none', linked_interest_tx: null }))
                          }
                        >
                          Không liên kết
                        </button>
                        <button
                          type="button"
                          className={form.interest_tx_mode === 'link' ? 'is-active' : ''}
                          onClick={() => setForm((prev) => ({ ...prev, interest_tx_mode: 'link' }))}
                        >
                          Liên kết giao dịch cũ
                        </button>
                        {!editingId && (
                          <button
                            type="button"
                            className={form.interest_tx_mode === 'create' ? 'is-active' : ''}
                            onClick={() =>
                              setForm((prev) => ({ ...prev, interest_tx_mode: 'create', linked_interest_tx: null }))
                            }
                          >
                            Tạo giao dịch thu mới
                          </button>
                        )}
                      </div>

                      {form.interest_tx_mode === 'link' && (
                        <TransactionPicker
                          direction="credit"
                          selected={form.linked_interest_tx}
                          onSelect={(tx) => setForm((prev) => ({ ...prev, linked_interest_tx: tx }))}
                        />
                      )}

                      {form.interest_tx_mode === 'create' && (
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                          Hệ thống sẽ tự tạo giao dịch thu +{formatVND(previewInterest)} vào ngày mở sổ và liên kết vào sổ này.
                        </div>
                      )}
                    </div>
                  )}

                  <label className="field">
                    <span className="field-label">Ghi chú</span>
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

      {previewImageUrl &&
        createPortal(
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setPreviewImageUrl(null)}>
            <div className="modal-card" style={{ maxWidth: 640, padding: 16 }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>Ảnh chụp sổ tiết kiệm</h3>
                <button type="button" className="btn btn-sm" onClick={() => setPreviewImageUrl(null)}>
                  Đóng
                </button>
              </div>
              <img
                src={previewImageUrl}
                alt="Ảnh chụp sổ tiết kiệm"
                style={{ maxWidth: '100%', maxHeight: '75vh', objectFit: 'contain', borderRadius: 10, display: 'block', margin: '0 auto' }}
              />
            </div>
          </div>,
          document.body,
        )}

      {/* Settle Modal */}
      {settleTarget &&
        createPortal(
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !settling && setSettleTarget(null)}>
            <div
              className="modal-card"
              style={{ maxWidth: 520 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 style={{ margin: 0, fontSize: 16 }}>Tất toán sổ tiết kiệm</h3>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => !settling && setSettleTarget(null)}
                  aria-label="Đóng"
                >
                  <X size={16} aria-hidden="true" />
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
                          setSettleAmount(String(computeDefaultSettleAmount(settleTarget, true)));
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
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !rollingOver && setRolloverTarget(null)}>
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

                  {rolloverMode === 'principal_only' &&
                    rolloverTarget.book.interest_payment_mode === 'end_of_term' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                          Giao dịch nhận lãi về TK (+{formatVND(rolloverTarget.expected_interest)})
                        </div>
                        <div className="segmented" role="radiogroup" aria-label="Giao dịch lãi tái tục gốc">
                          <button
                            type="button"
                            className={rolloverInterestTxMode === 'none' ? 'is-active' : ''}
                            onClick={() => {
                              setRolloverInterestTxMode('none');
                              setRolloverLinkedTx(null);
                            }}
                          >
                            Không ghi GD
                          </button>
                          <button
                            type="button"
                            className={rolloverInterestTxMode === 'create' ? 'is-active' : ''}
                            onClick={() => {
                              setRolloverInterestTxMode('create');
                              setRolloverLinkedTx(null);
                            }}
                          >
                            Tạo giao dịch thu mới
                          </button>
                          <button
                            type="button"
                            className={rolloverInterestTxMode === 'link' ? 'is-active' : ''}
                            onClick={() => setRolloverInterestTxMode('link')}
                          >
                            Liên kết giao dịch cũ
                          </button>
                        </div>
                        {rolloverInterestTxMode === 'link' && (
                          <TransactionPicker
                            direction="credit"
                            selected={rolloverLinkedTx}
                            onSelect={setRolloverLinkedTx}
                          />
                        )}
                      </div>
                    )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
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

      {/* Batch AI Vision Scan Modal */}
      {batchScanOpen &&
        createPortal(
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !batchScanning && !batchImporting && setBatchScanOpen(false)}>
            <div
              className="modal-card"
              style={{ maxWidth: 760, width: '95vw' }}
              onClick={(e) => e.stopPropagation()}
              onPaste={(e) => {
                if (batchScanning || batchImporting) return;
                const items = e.clipboardData?.items;
                if (!items) return;
                const pastedFiles: File[] = [];
                for (const item of Array.from(items)) {
                  if (item.type.startsWith('image/')) {
                    const f = item.getAsFile();
                    if (f) pastedFiles.push(f);
                  }
                }
                if (pastedFiles.length > 0) {
                  e.preventDefault();
                  void handleBatchFiles(pastedFiles);
                }
              }}
            >
              <div className="modal-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={16} aria-hidden="true" />
                    <span>Quét ảnh Sổ tiết kiệm bằng AI</span>
                  </h3>
                  <p className="panel-sub" style={{ margin: '2px 0 0' }}>
                    Chọn 1 hoặc nhiều ảnh chụp sổ tiết kiệm (Vikki, CAKE, VCB...) hoặc dán Ctrl+V để AI đọc &amp; nhập hàng loạt.
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => !batchScanning && !batchImporting && setBatchScanOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '72vh', overflowY: 'auto' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--border-strong)',
                    background: 'var(--bg-well)',
                  }}
                >
                  <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                    {batchScanning
                      ? batchScanProgress || 'Đang quét ảnh...'
                      : 'Hỗ trợ chọn nhiều ảnh cùng lúc. AI tự nhận diện ngân hàng, mã sổ, tiền gốc, lãi suất, ngày mở/đáo hạn và lãi đầu kỳ / cuối kỳ.'}
                  </div>
                  <label className="btn btn-primary btn-sm" style={{ cursor: batchScanning ? 'wait' : 'pointer' }}>
                    <Upload size={14} aria-hidden="true" />
                    <span>{batchScanning ? 'Đang quét...' : 'Chọn ảnh sổ tiết kiệm'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      disabled={batchScanning || batchImporting}
                      onChange={(e) => {
                        const fl = e.target.files;
                        if (fl && fl.length > 0) void handleBatchFiles(fl);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {batchDrafts.length > 0 && (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={batchCreateOpenTx}
                          onChange={(e) => setBatchCreateOpenTx(e.target.checked)}
                        />
                        <span>Tự tạo giao dịch chi mở sổ (ẩn khỏi báo cáo chi tiêu) cho các sổ được chọn</span>
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={batchCreateInterestTx}
                          onChange={(e) => setBatchCreateInterestTx(e.target.checked)}
                        />
                        <span>Tự tạo giao dịch thu lãi đầu kỳ đối với sổ trả lãi đầu kỳ</span>
                      </label>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {batchDrafts.map((d, idx) => (
                        <div
                          key={d.uid}
                          className="panel"
                          style={{
                            padding: 10,
                            border: d.selected ? '1px solid var(--brand)' : '1px solid var(--border-subtle)',
                            opacity: d.selected ? 1 : 0.72,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                              <input
                                type="checkbox"
                                checked={d.selected}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) => (x.uid === d.uid ? { ...x, selected: e.target.checked } : x)),
                                  )
                                }
                              />
                              <span>#{idx + 1} · {d.fileName}</span>
                            </label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {d.error && (
                                <span className="badge badge-danger" style={{ fontSize: 11 }}>{d.error}</span>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
                                  setEditingId(null);
                                  setForm({
                                    ...defaultForm(),
                                    bank_code: d.bank_code,
                                    bank_name: d.bank_name,
                                    book_name: d.book_name,
                                    account_number: d.account_number,
                                    principal: d.principal,
                                    interest_rate_pct: d.interest_rate_pct,
                                    term_months: d.term_months,
                                    open_date: d.open_date,
                                    interest_payment_mode: d.interest_payment_mode,
                                    rollover_mode: d.rollover_mode,
                                    note: d.note,
                                  });
                                  setBatchScanOpen(false);
                                  setModalOpen(true);
                                }}
                              >
                                Mở form chi tiết
                              </button>
                            </div>
                          </div>

                          <div className="form-grid">
                            <label className="field">
                              <span className="field-label">Ngân hàng</span>
                              <select
                                className="select"
                                value={d.bank_code}
                                onChange={(e) => {
                                  const code = e.target.value;
                                  const matched = VIETQR_BANKS.find((bk) => bk.code === code);
                                  setBatchDrafts((prev) =>
                                    prev.map((x) =>
                                      x.uid === d.uid
                                        ? { ...x, bank_code: code, bank_name: matched?.shortName || code }
                                        : x,
                                    ),
                                  );
                                }}
                              >
                                {VIETQR_BANKS.map((bk) => (
                                  <option key={bk.code} value={bk.code}>
                                    {bk.shortName} ({bk.code})
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="field">
                              <span className="field-label">Tên sổ</span>
                              <input
                                className="input"
                                value={d.book_name}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) => (x.uid === d.uid ? { ...x, book_name: e.target.value } : x)),
                                  )
                                }
                              />
                            </label>

                            <label className="field">
                              <span className="field-label">Số sổ / Mã GD</span>
                              <input
                                className="input mono"
                                value={d.account_number}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) => (x.uid === d.uid ? { ...x, account_number: e.target.value } : x)),
                                  )
                                }
                              />
                            </label>

                            <label className="field">
                              <span className="field-label">Tiền gốc (VND)</span>
                              <input
                                className="input mono"
                                inputMode="numeric"
                                value={d.principal}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) =>
                                      x.uid === d.uid
                                        ? { ...x, principal: e.target.value.replace(/[^\d]/g, '') }
                                        : x,
                                    ),
                                  )
                                }
                              />
                            </label>

                            <label className="field">
                              <span className="field-label">Lãi suất (%/năm)</span>
                              <input
                                className="input mono"
                                type="number"
                                step="0.01"
                                value={d.interest_rate_pct}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) =>
                                      x.uid === d.uid ? { ...x, interest_rate_pct: e.target.value } : x,
                                    ),
                                  )
                                }
                              />
                            </label>

                            <label className="field">
                              <span className="field-label">Kỳ hạn (tháng)</span>
                              <input
                                className="input mono"
                                type="number"
                                min="0"
                                max="120"
                                value={d.term_months}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) =>
                                      x.uid === d.uid ? { ...x, term_months: Number(e.target.value) || 0 } : x,
                                    ),
                                  )
                                }
                              />
                            </label>

                            <label className="field">
                              <span className="field-label">Ngày mở</span>
                              <input
                                className="input"
                                type="date"
                                value={d.open_date}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) => (x.uid === d.uid ? { ...x, open_date: e.target.value } : x)),
                                  )
                                }
                              />
                            </label>

                            <label className="field">
                              <span className="field-label">Hình thức trả lãi</span>
                              <select
                                className="select"
                                value={d.interest_payment_mode}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((x) =>
                                      x.uid === d.uid
                                        ? { ...x, interest_payment_mode: e.target.value as SavingsInterestPaymentMode }
                                        : x,
                                    ),
                                  )
                                }
                              >
                                <option value="end_of_term">Lãi cuối kỳ</option>
                                <option value="upfront">Lãi đầu kỳ</option>
                                <option value="monthly">Lãi định kỳ hàng tháng</option>
                              </select>
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setBatchScanOpen(false)}
                  disabled={batchScanning || batchImporting}
                >
                  Đóng
                </button>
                {batchDrafts.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={batchScanning || batchImporting || batchDrafts.filter((d) => d.selected).length === 0}
                    onClick={() => void handleImportBatchDrafts()}
                  >
                    {batchImporting
                      ? 'Đang nhập...'
                      : `Nhập ${batchDrafts.filter((d) => d.selected).length} sổ đã chọn`}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
