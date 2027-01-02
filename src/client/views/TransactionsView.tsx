import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  RefreshCw,
  RotateCw,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
  Search,
  ListFilter,
  SlidersHorizontal,
  Tag,
  Plus,
  Upload,
  Check,
  ChevronDown,
  Wallet,
  Camera,
  ArrowLeftRight,
} from 'lucide-react';
import type { BankAccountRecord, CategoryRecord, KnownAccountOption, TransactionRecord, TransactionTagRecord, WalletSummary } from '../../shared/types';
import { getParseMethodBadge } from '../parse-method';
import { doesTransactionMatchCard } from '../../shared/credit-cards';
import { VIETQR_BANKS } from '../../shared/banks';
import { formatVND } from '../../shared/vietqr';
import { api } from '../api';
import { parseXlsxSheets, sheetToGenericCsv } from '../xlsx-reader';
import { fileToBoundedDataUrl } from '../push';
import { CopyChip, useToast } from '../components/Toast';
import {
  MobileTableSortBar,
  SortableFilterHeader,
  toggleSortState,
  type SortState,
} from '../components/TableHeaderControl';
import { CategoryIcon } from '../components/CategoryIcon';
import { BankBadge, formatShortDateTime, StatusBadge } from './DashboardView';

export interface TransactionsPendingAction {
  kind: 'manual' | 'scan_bill';
  seq: number;
}

interface TransactionsViewProps {
  onInspectTransaction: (id: number) => void;
  refreshTrigger: number;
  pendingAction?: TransactionsPendingAction | null;
  onActionConsumed?: () => void;
}

type QuickPeriod = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'this_month' | 'last_month' | 'quarter' | 'year' | 'custom';
type ServerTxSort = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

function isoDateOffset(daysOffset: number): string {
  const d = new Date(Date.now() + daysOffset * 86400 * 1000 + 7 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

function getVnTodayParts(): { y: number; m: number; d: number } {
  const iso = isoDateOffset(0);
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) };
}

function formatYmd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function highlightMatchText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="tx-search-mark">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export function TransactionsView({ onInspectTransaction, refreshTrigger, pendingAction, onActionConsumed }: TransactionsViewProps) {
  const [items, setItems] = useState<TransactionRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [filterSummary, setFilterSummary] = useState<{
    total_credit: number;
    total_debit: number;
    net_amount: number;
    credit_count: number;
    debit_count: number;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('pp_tx_page_size'));
      return [20, 30, 50, 100].includes(saved) ? saved : 30;
    } catch {
      return 30;
    }
  });
  const [serverSort, setServerSort] = useState<ServerTxSort>('date_desc');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [debouncedMinAmount, setDebouncedMinAmount] = useState('');
  const [debouncedMaxAmount, setDebouncedMaxAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const loadAbortRef = useRef<AbortController | null>(null);
  const isSearchComposingRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const [tableSort, setTableSort] = useState<SortState<'date' | 'bank' | 'account' | 'desc' | 'amount' | 'source' | 'status'> | null>(null);
  const [colFilters, setColFilters] = useState<{
    bank: string;
    account: string;
    desc: string;
    source: string;
    status: string;
  }>({ bank: '', account: '', desc: '', source: '', status: '' });
  const [exporting, setExporting] = useState(false);

  const [period, setPeriod] = useState<QuickPeriod>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchDebounceMs, setSearchDebounceMs] = useState<number>(250);
  const [bankCode, setBankCode] = useState('');
  const [walletId, setWalletId] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const [wallets, setWallets] = useState<WalletSummary[]>([]);
  const [txType, setTxType] = useState(() => {
    try {
      const saved = window.localStorage.getItem('pp_tx_filter_type');
      return saved === 'credit' || saved === 'debit' || saved === '' ? saved : '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('pp_tx_filter_type', txType);
    } catch {
      // ignore storage errors
    }
  }, [txType]);
  useEffect(() => {
    try {
      window.localStorage.setItem('pp_tx_page_size', String(pageSize));
    } catch {
      // ignore storage errors
    }
  }, [pageSize]);
  const [source, setSource] = useState('');
  const [whStatus, setWhStatus] = useState('');
  const [reportVisibility, setReportVisibility] = useState<'' | 'visible' | 'hidden'>(() => {
    try {
      const saved = window.localStorage.getItem('pp_tx_report_visibility');
      return saved === 'visible' || saved === 'hidden' || saved === '' ? saved : '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('pp_tx_report_visibility', reportVisibility);
    } catch {
      // ignore storage errors
    }
  }, [reportVisibility]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [tags, setTags] = useState<TransactionTagRecord[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const toggleSelectedTag = (id: number) => {
    setSelectedTagIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setPage(1);
  };
  const [showCreateTag, setShowCreateTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#2563eb');
  const [manageTags, setManageTags] = useState(false);
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const csvInputRef = React.useRef<HTMLInputElement | null>(null);
  const [bulkTagId, setBulkTagId] = useState<string>('');

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<KnownAccountOption[]>([]);
  const [creditCards, setCreditCards] = useState<BankAccountRecord[]>([]);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [receiptScanning, setReceiptScanning] = useState(false);
  const receiptInputRef = React.useRef<HTMLInputElement | null>(null);
  const [manualType, setManualType] = useState<'debit' | 'credit'>('debit');
  const [manualAmount, setManualAmount] = useState('');
  const [manualAccountKey, setManualAccountKey] = useState('CASH');
  const [manualCustomBank, setManualCustomBank] = useState('CASH');
  const [manualCustomAcc, setManualCustomAcc] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [manualExclude, setManualExclude] = useState(false);
  const [manualImageDataUrl, setManualImageDataUrl] = useState<string | null>(null);
  const { notify } = useToast();

  const load = useCallback(async () => {
    loadAbortRef.current?.abort();
    const ctrl = new AbortController();
    loadAbortRef.current = ctrl;
    setLoading(true);
    try {
      const minVal = Number(debouncedMinAmount.replace(/[^\d]/g, ''));
      const maxVal = Number(debouncedMaxAmount.replace(/[^\d]/g, ''));
      const res = await api.listTransactions(
        {
          page,
          limit: pageSize,
          sort: serverSort,
          search: debouncedSearch || undefined,
          bank_code: bankCode || undefined,
          wallet_id: walletId ? Number(walletId) : undefined,
          category_id: categoryFilter !== '' ? Number(categoryFilter) : undefined,
          type: txType || undefined,
          source: source || undefined,
          webhook_status: whStatus || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          min_amount: Number.isFinite(minVal) && minVal > 0 ? minVal : undefined,
          max_amount: Number.isFinite(maxVal) && maxVal > 0 ? maxVal : undefined,
          tag_ids: selectedTagIds.length > 0 ? selectedTagIds : undefined,
          report_visibility: reportVisibility || undefined,
        },
        { signal: ctrl.signal },
      );
      if (ctrl.signal.aborted) return;
      setItems(res.data);
      setTotal(res.total);
      setFilterSummary(res.summary || null);
    } catch (err) {
      if (ctrl.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      notify(err instanceof Error ? err.message : 'Lỗi tải danh sách giao dịch', 'error');
    } finally {
      if (loadAbortRef.current === ctrl) {
        setLoading(false);
      }
    }
  }, [page, pageSize, serverSort, debouncedSearch, debouncedMinAmount, debouncedMaxAmount, bankCode, walletId, categoryFilter, txType, source, whStatus, dateFrom, dateTo, selectedTagIds, reportVisibility, notify]);

  useEffect(() => {
    return () => {
      loadAbortRef.current?.abort();
    };
  }, []);

  const isCreditCardTx = useCallback(
    (tx: TransactionRecord): boolean => {
      if (creditCards.some((card) => doesTransactionMatchCard(tx, card))) {
        return true;
      }
      if (tx.description && /th[eẻ]\s+t[ií]n\s+d[uụ]ng|credit\s*card/i.test(tx.description)) {
        return true;
      }
      return false;
    },
    [creditCards],
  );

  const loadTags = useCallback(async () => {
    try {
      const [tagRes, catRes] = await Promise.all([
        api.listTransactionTags(),
        api.listCategories(true).catch(() => ({ data: [] as CategoryRecord[] })),
      ]);
      setTags(tagRes.data);
      setCategories(catRes.data || []);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    if (isSearchComposingRef.current) return;
    if (search === debouncedSearch) return;
    if (searchDebounceMs <= 0) {
      setDebouncedSearch(search);
      return;
    }
    const timer = window.setTimeout(() => {
      if (!isSearchComposingRef.current) setDebouncedSearch(search);
    }, searchDebounceMs);
    return () => window.clearTimeout(timer);
  }, [search, debouncedSearch, searchDebounceMs]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedMinAmount(minAmount);
      setDebouncedMaxAmount(maxAmount);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [minAmount, maxAmount]);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem('pp_tx_drilldown_filter');
      if (!raw) return;
      window.sessionStorage.removeItem('pp_tx_drilldown_filter');
      const preset = JSON.parse(raw) as {
        date_from?: string;
        date_to?: string;
        search?: string;
        bank_code?: string;
        wallet_id?: string;
        category_id?: string;
        type?: 'credit' | 'debit' | '';
        source?: string;
        tag_ids?: number[];
      };
      setSearch(preset.search || '');
      setDebouncedSearch(preset.search || '');
      setBankCode(preset.bank_code || '');
      setWalletId(preset.wallet_id || '');
      setCategoryFilter(preset.category_id ?? '');
      setTxType(preset.type || '');
      setSource(preset.source || '');
      setWhStatus('');
      setDateFrom(preset.date_from || '');
      setDateTo(preset.date_to || '');
      setPeriod(preset.date_from || preset.date_to ? 'custom' : 'all');
      setSelectedTagIds(Array.isArray(preset.tag_ids) ? preset.tag_ids : []);
      setMinAmount('');
      setMaxAmount('');
      setDebouncedMinAmount('');
      setDebouncedMaxAmount('');
      setPage(1);
    } catch {
      // ignore invalid preset
    }
  }, [refreshTrigger]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  useEffect(() => {
    void loadTags();
    void api
      .listKnownAccounts()
      .then((res) => setSavedAccounts(res.data))
      .catch(() => {});
    void api
      .listBankAccounts()
      .then((res) => setCreditCards(res.data.filter((a) => a.account_type === 'credit_card')))
      .catch(() => {});
    void api
      .listWallets()
      .then((res) => setWallets(res.data?.wallets || []))
      .catch(() => {});
    void api
      .getSettings()
      .then((res) => {
        const val = res.data?.search_debounce_ms;
        if (typeof val === 'number' && Number.isFinite(val)) {
          setSearchDebounceMs(Math.min(5000, Math.max(0, Math.round(val))));
        }
      })
      .catch(() => {});
  }, [loadTags, refreshTrigger]);

  const lastActionSeqRef = React.useRef<number>(0);

  const openManualModal = () => {
    const nowVn = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 16);
    const defAcc = savedAccounts.find((a) => a.is_default) || savedAccounts[0];
    setManualType('debit');
    setManualAmount('');
    setManualAccountKey(defAcc ? defAcc.id : 'CASH');
    setManualCustomBank('VCB');
    setManualCustomAcc('');
    setManualDesc('');
    setManualNote('');
    setManualDate(nowVn);
    setManualExclude(false);
    setManualImageDataUrl(null);
    setShowManualModal(true);
  };

  useEffect(() => {
    if (!pendingAction || pendingAction.seq === lastActionSeqRef.current) return;
    lastActionSeqRef.current = pendingAction.seq;
    openManualModal();
    if (pendingAction.kind === 'scan_bill') {
      window.setTimeout(() => receiptInputRef.current?.click(), 80);
    }
    onActionConsumed?.();
  }, [pendingAction, onActionConsumed]);

  const scanReceiptBlobIntoManual = async (blob: Blob) => {
    setReceiptScanning(true);
    try {
      const dataUrl = await fileToBoundedDataUrl(blob);
      const res = await api.extractReceiptTransaction({ image_data_url: dataUrl });
      const ext = res.data;
      if (!ext.is_receipt || !ext.amount || ext.amount <= 0) {
        notify('Ảnh này không phải hoá đơn/biên lai có số tiền rõ ràng', 'info');
        return;
      }
      setManualImageDataUrl(dataUrl);
      setManualType(ext.transaction_type);
      setManualAmount(String(ext.amount));
      if (ext.description || ext.merchant_or_counterparty) {
        setManualDesc(ext.description || ext.merchant_or_counterparty || '');
      }
      if (ext.reference_code) {
        setManualNote((prev) => prev.trim() || `Mã GD: ${ext.reference_code}`);
      }
      if (ext.transaction_date) {
        const ms = Date.parse(ext.transaction_date);
        if (!Number.isNaN(ms)) {
          setManualDate(new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 16));
        }
      }
      if (ext.bank_code) {
        const matched = savedAccounts.find((a) => a.bank_code.toUpperCase() === ext.bank_code!.toUpperCase());
        if (matched) {
          setManualAccountKey(matched.id);
        } else {
          setManualAccountKey('CUSTOM');
          setManualCustomBank(ext.bank_code.toUpperCase());
        }
      }
      notify(`Đã điền thông tin từ hoá đơn (${formatVND(ext.amount)}) — kiểm tra rồi bấm Lưu`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không quét được ảnh hoá đơn', 'error');
    } finally {
      setReceiptScanning(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAmt = Number(manualAmount.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
      notify('Vui lòng nhập số tiền hợp lệ lớn hơn 0', 'error');
      return;
    }
    let bankCode = 'CASH';
    let bankName: string | undefined = 'Tiền mặt / Ghi tay';
    let accountNumber: string | null = null;
    if (manualAccountKey !== 'CASH' && manualAccountKey !== 'CUSTOM') {
      const acc = savedAccounts.find((a) => a.id === manualAccountKey);
      if (acc) {
        bankCode = acc.bank_code;
        bankName = acc.bank_name;
        accountNumber = acc.account_number;
      }
    } else if (manualAccountKey === 'CUSTOM') {
      bankCode = manualCustomBank.trim().toUpperCase() || 'CASH';
      bankName = undefined;
      accountNumber = manualCustomAcc.trim() || null;
    }
    const txDateIso = manualDate ? `${manualDate}:00+07:00` : undefined;
    setManualSaving(true);
    try {
      await api.createTransaction({
        transaction_type: manualType,
        amount: cleanAmt,
        bank_code: bankCode,
        bank_name: bankName,
        account_number: accountNumber,
        description: manualDesc.trim() || undefined,
        note: manualNote.trim() || null,
        transaction_date: txDateIso,
        exclude_from_report: manualExclude,
        image_data_url: manualImageDataUrl,
      });
      setShowManualModal(false);
      notify('Đã ghi nhận giao dịch thủ công');
      void load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể lưu giao dịch', 'error');
    } finally {
      setManualSaving(false);
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    try {
      const res = await api.createTransactionTag({ name: newTagName.trim(), color: newTagColor });
      setNewTagName('');
      setShowCreateTag(false);
      await loadTags();
      notify(`Đã tạo thẻ "${res.data.name}"`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tạo được thẻ', 'error');
    }
  };

  const handleDeleteTag = async (tagId: number, name: string) => {
    if (!window.confirm(`Xóa thẻ "${name}"? (Các giao dịch vẫn giữ nguyên, chỉ gỡ thẻ này)`)) return;
    try {
      await api.deleteTransactionTag(tagId);
      if (selectedTagIds.includes(tagId)) {
        setSelectedTagIds((prev) => prev.filter((id) => id !== tagId));
        setPage(1);
      }
      await Promise.all([loadTags(), load()]);
      notify(`Đã xóa thẻ "${name}"`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xóa thẻ thất bại', 'error');
    }
  };

  const handleBulkAttachTag = async () => {
    const tagId = Number(bulkTagId);
    if (!tagId || selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      await api.bulkTagTransactions(selectedIds, tagId, 'add');
      setBulkTagId('');
      await Promise.all([loadTags(), load()]);
      notify(`Đã gắn thẻ cho ${selectedIds.length} giao dịch`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gắn thẻ hàng loạt thất bại', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkMarkInternalTransfer = async () => {
    if (selectedIds.length === 0) return;
    if (selectedIds.length === 2) {
      const selectedRows = items.filter((t) => selectedIds.includes(t.id));
      if (selectedRows.length === 2) {
        if (selectedRows[0].transaction_type === selectedRows[1].transaction_type) {
          const dirLabel = selectedRows[0].transaction_type === 'debit' ? 'Chi (-)' : 'Thu (+)';
          notify(`Không thể ghép 2 giao dịch cùng loại ${dirLabel}. Cần chọn 1 Chi (-) và 1 Thu (+).`, 'error');
          return;
        }
        if (selectedRows[0].amount !== selectedRows[1].amount) {
          notify('Không thể ghép 2 giao dịch có số tiền chênh lệch.', 'error');
          return;
        }
      }
    }
    setBulkBusy(true);
    try {
      const res = await api.markInternalTransfer(selectedIds);
      setSelectedIds([]);
      await Promise.all([loadTags(), load()]);
      if (res.paired) {
        notify('Đã ghép cặp chuyển nội bộ và ẩn cả 2 khỏi báo cáo');
      } else {
        notify(`Đã đánh dấu ${res.updated} GD chuyển nội bộ và ẩn khỏi báo cáo`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không đánh dấu được chuyển nội bộ', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const applyPeriod = (next: Exclude<QuickPeriod, 'custom'>) => {
    setPeriod(next);
    setPage(1);
    if (next === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (next === 'today') {
      const t = isoDateOffset(0);
      setDateFrom(t);
      setDateTo(t);
    } else if (next === 'yesterday') {
      const y = isoDateOffset(-1);
      setDateFrom(y);
      setDateTo(y);
    } else if (next === '7d') {
      setDateFrom(isoDateOffset(-6));
      setDateTo(isoDateOffset(0));
    } else if (next === '30d') {
      setDateFrom(isoDateOffset(-29));
      setDateTo(isoDateOffset(0));
    } else if (next === 'this_month') {
      const { y, m } = getVnTodayParts();
      setDateFrom(formatYmd(y, m, 1));
      setDateTo(isoDateOffset(0));
    } else if (next === 'last_month') {
      const { y, m } = getVnTodayParts();
      const prevY = m === 1 ? y - 1 : y;
      const prevM = m === 1 ? 12 : m - 1;
      const lastDay = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
      setDateFrom(formatYmd(prevY, prevM, 1));
      setDateTo(formatYmd(prevY, prevM, lastDay));
    } else if (next === 'quarter') {
      const { y, m } = getVnTodayParts();
      const qStartM = Math.floor((m - 1) / 3) * 3 + 1;
      setDateFrom(formatYmd(y, qStartM, 1));
      setDateTo(isoDateOffset(0));
    } else if (next === 'year') {
      const t = isoDateOffset(0);
      setDateFrom(`${t.slice(0, 4)}-01-01`);
      setDateTo(t);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setBankCode('');
    setWalletId('');
    setCategoryFilter('');
    setTxType('');
    setSource('');
    setWhStatus('');
    setDateFrom('');
    setDateTo('');
    setMinAmount('');
    setMaxAmount('');
    setDebouncedMinAmount('');
    setDebouncedMaxAmount('');
    setServerSort('date_desc');
    setSelectedTagIds([]);
    setReportVisibility('');
    setColFilters({ bank: '', account: '', desc: '', source: '', status: '' });
    setTableSort(null);
    setPeriod('all');
    setPage(1);
  };

  const handleImportCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingCsv(true);
    try {
      const text = file.name.toLowerCase().endsWith('.xlsx') ? sheetToGenericCsv((await parseXlsxSheets(await file.arrayBuffer()))[0] || { name: 'Sheet1', rows: [] }) : await file.text();
      const res = await api.importTransactionsCsv(text);
      notify(`Đã nhập ${res.data.imported} giao dịch từ CSV${res.data.skipped ? ` (bỏ qua ${res.data.skipped} dòng)` : ''}`);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi nhập CSV giao dịch', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const minVal = Number(debouncedMinAmount.replace(/[^\d]/g, ''));
      const maxVal = Number(debouncedMaxAmount.replace(/[^\d]/g, ''));
      await api.exportTransactionsCsv({
        search: debouncedSearch || undefined,
        bank_code: bankCode || undefined,
        wallet_id: walletId || undefined,
        category_id: categoryFilter !== '' ? categoryFilter : undefined,
        type: txType || undefined,
        source: source || undefined,
        webhook_status: whStatus || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        min_amount: Number.isFinite(minVal) && minVal > 0 ? String(minVal) : undefined,
        max_amount: Number.isFinite(maxVal) && maxVal > 0 ? String(maxVal) : undefined,
        tag_ids: selectedTagIds.length > 0 ? selectedTagIds : undefined,
        report_visibility: reportVisibility || undefined,
      });
      notify('Đã tải xuống file CSV');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được bảng kê, vui lòng thử lại', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleBulkRetry = async () => {
    if (!selectedIds.length) return;
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(selectedIds.map((id) => api.retryTransactionWebhook(id)));
      const teleErr = results
        .filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof api.retryTransactionWebhook>>> => r.status === 'fulfilled')
        .map((r) => r.value.telegram)
        .find((t) => t && !t.ok && !t.skipped);
      if (teleErr) {
        notify(`Đã gửi lại webhook, nhưng Telegram lỗi: ${teleErr.description || 'Lỗi không xác định'}`, 'error');
      } else {
        notify(`Đã gửi báo đơn lại cho ${selectedIds.length} giao dịch`);
      }
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      void load();
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    if (!selectedIds.length) return;
    setBulkBusy(true);
    try {
      await api.bulkDeleteTransactions(selectedIds);
      notify(`Đã xoá ${selectedIds.length} giao dịch`);
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      void load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá giao dịch thất bại', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const pageSubtotals = useMemo(() => {
    let credit = 0;
    let debit = 0;
    for (const t of items) {
      if (t.transaction_type === 'debit') debit += t.amount;
      else credit += t.amount;
    }
    return { credit, debit };
  }, [items]);

  const walletMap = useMemo(() => {
    const map = new Map<number, WalletSummary['wallet']>();
    for (const item of wallets) {
      map.set(item.wallet.id, item.wallet);
    }
    return map;
  }, [wallets]);

  const headerFilterCount = Object.values(colFilters).filter((v) => v.trim()).length;
  const advancedFilterCount = [
    bankCode,
    walletId,
    categoryFilter !== '' ? '1' : '',
    source,
    whStatus,
    minAmount.trim(),
    maxAmount.trim(),
    period === 'custom' ? dateFrom || dateTo : '',
  ].filter(Boolean).length;
  const hasFilters = Boolean(
    search ||
      bankCode ||
      walletId ||
      categoryFilter !== '' ||
      txType ||
      source ||
      whStatus ||
      dateFrom ||
      dateTo ||
      minAmount.trim() ||
      maxAmount.trim() ||
      serverSort !== 'date_desc' ||
      reportVisibility ||
      selectedTagIds.length > 0 ||
      headerFilterCount > 0,
  );
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const periodChips: Array<{ key: Exclude<QuickPeriod, 'custom'>; label: string }> = [
    { key: 'all', label: 'Mọi lúc' },
    { key: 'today', label: 'Hôm nay' },
    { key: 'yesterday', label: 'Hôm qua' },
    { key: '7d', label: '7 ngày' },
    { key: '30d', label: '30 ngày' },
    { key: 'this_month', label: 'Tháng này' },
    { key: 'last_month', label: 'Tháng trước' },
    { key: 'quarter', label: 'Quý này' },
    { key: 'year', label: 'Năm nay' },
  ];

  const prioritizedBanks = useMemo(() => {
    const savedCodes = new Set(savedAccounts.map((a) => a.bank_code.toUpperCase()));
    const savedList = VIETQR_BANKS.filter((b) => savedCodes.has(b.code.toUpperCase()));
    const otherList = VIETQR_BANKS.filter((b) => !savedCodes.has(b.code.toUpperCase()));
    return [...savedList, ...otherList];
  }, [savedAccounts]);

  const quickSources = useMemo(() => {
    const list: Array<{ kind: 'bank' | 'wallet'; key: string; code: string; label: string; color?: string }> = [];
    const seenBank = new Set<string>();
    for (const acc of savedAccounts) {
      const code = acc.bank_code.toUpperCase();
      if (!code || code === 'CASH' || seenBank.has(code)) continue;
      seenBank.add(code);
      const bankMeta = VIETQR_BANKS.find((b) => b.code.toUpperCase() === code);
      list.push({
        kind: 'bank',
        key: `bank:${code}`,
        code,
        label: bankMeta?.shortName || acc.bank_name || code,
      });
    }
    for (const w of wallets) {
      if (w.wallet.is_archived) continue;
      list.push({
        kind: 'wallet',
        key: `wallet:${w.wallet.id}`,
        code: String(w.wallet.id),
        label: w.wallet.name,
        color: w.wallet.color,
      });
    }
    return list;
  }, [savedAccounts, wallets]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (search.trim()) {
      chips.push({
        key: 'search',
        label: `Tìm: "${search.trim()}"`,
        onRemove: () => {
          setSearch('');
          setDebouncedSearch('');
          setPage(1);
        },
      });
    }
    if (txType) {
      chips.push({
        key: 'txType',
        label: txType === 'credit' ? 'Tiền vào (+)' : 'Tiền ra (-)',
        onRemove: () => {
          setTxType('');
          setPage(1);
        },
      });
    }
    if (reportVisibility) {
      chips.push({
        key: 'reportVisibility',
        label: reportVisibility === 'visible' ? 'Tính báo cáo' : 'Ẩn báo cáo',
        onRemove: () => {
          setReportVisibility('');
          setPage(1);
        },
      });
    }
    if (dateFrom || dateTo) {
      chips.push({
        key: 'date',
        label: `Ngày: ${dateFrom || '...'} → ${dateTo || '...'}`,
        onRemove: () => {
          setDateFrom('');
          setDateTo('');
          setPeriod('all');
          setPage(1);
        },
      });
    }
    if (minAmount.trim() || maxAmount.trim()) {
      const minNum = Number(minAmount.replace(/[^\d]/g, ''));
      const maxNum = Number(maxAmount.replace(/[^\d]/g, ''));
      chips.push({
        key: 'amount',
        label: `Số tiền: ${minNum > 0 ? formatVND(minNum) : '0'} → ${maxNum > 0 ? formatVND(maxNum) : '∞'}`,
        onRemove: () => {
          setMinAmount('');
          setMaxAmount('');
          setDebouncedMinAmount('');
          setDebouncedMaxAmount('');
          setPage(1);
        },
      });
    }
    if (bankCode) {
      const bankMeta = VIETQR_BANKS.find((b) => b.code.toUpperCase() === bankCode.toUpperCase());
      chips.push({
        key: 'bank',
        label: `NH: ${bankMeta?.shortName || bankCode}`,
        onRemove: () => {
          setBankCode('');
          setPage(1);
        },
      });
    }
    if (walletId) {
      const w = walletMap.get(Number(walletId));
      chips.push({
        key: 'wallet',
        label: `Ví: ${w?.name || `#${walletId}`}`,
        onRemove: () => {
          setWalletId('');
          setPage(1);
        },
      });
    }
    if (categoryFilter !== '') {
      const catLabel = categoryFilter === '0' ? 'Chưa phân loại' : categoryById.get(Number(categoryFilter))?.name || `#${categoryFilter}`;
      chips.push({
        key: 'category',
        label: `Danh mục: ${catLabel}`,
        onRemove: () => {
          setCategoryFilter('');
          setPage(1);
        },
      });
    }
    if (source) {
      const srcLabels: Record<string, string> = {
        webhook: 'Điện thoại',
        email: 'Email ngân hàng',
        manual: 'Ghi tay',
        csv: 'Nhập CSV',
      };
      chips.push({
        key: 'source',
        label: `Nguồn: ${srcLabels[source] || source}`,
        onRemove: () => {
          setSource('');
          setPage(1);
        },
      });
    }
    if (whStatus) {
      const stLabels: Record<string, string> = {
        success: 'Đã báo đơn',
        pending: 'Đang chờ',
        failed: 'Gửi lỗi',
        dead: 'Lỗi hẳn',
        no_endpoint: 'Chưa nối web',
      };
      chips.push({
        key: 'whStatus',
        label: `Webhook: ${stLabels[whStatus] || whStatus}`,
        onRemove: () => {
          setWhStatus('');
          setPage(1);
        },
      });
    }
    if (serverSort !== 'date_desc') {
      const sortLabels: Record<ServerTxSort, string> = {
        date_desc: 'Mới nhất',
        date_asc: 'Cũ nhất',
        amount_desc: 'Số tiền giảm dần',
        amount_asc: 'Số tiền tăng dần',
      };
      chips.push({
        key: 'sort',
        label: `Sắp xếp: ${sortLabels[serverSort]}`,
        onRemove: () => {
          setServerSort('date_desc');
          setPage(1);
        },
      });
    }
    for (const tagId of selectedTagIds) {
      const tg = tags.find((t) => t.id === tagId);
      chips.push({
        key: `tag:${tagId}`,
        label: `Thẻ: ${tg?.name || `#${tagId}`}`,
        onRemove: () => toggleSelectedTag(tagId),
      });
    }
    return chips;
  }, [
    search,
    txType,
    reportVisibility,
    dateFrom,
    dateTo,
    minAmount,
    maxAmount,
    bankCode,
    walletId,
    walletMap,
    categoryFilter,
    categoryById,
    source,
    whStatus,
    serverSort,
    selectedTagIds,
    tags,
  ]);

  const bankFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const tx of items) {
      if (tx.bank_code) map.set(tx.bank_code, tx.bank_name || tx.bank_code);
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [items]);

  const sourceFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const tx of items) {
      const pm = getParseMethodBadge(tx.parse_method);
      if (tx.parse_method) map.set(tx.parse_method, pm?.label || tx.parse_method);
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [items]);

  const displayItems = useMemo(() => {
    const bFilter = colFilters.bank.trim();
    const aFilter = colFilters.account.trim().toLowerCase();
    const dFilter = colFilters.desc.trim().toLowerCase();
    const sFilter = colFilters.source.trim();
    const stFilter = colFilters.status.trim();

    let list = items;
    if (bFilter || aFilter || dFilter || sFilter || stFilter) {
      list = items.filter((tx) => {
        if (bFilter && tx.bank_code !== bFilter) return false;
        if (aFilter && !(tx.account_number || '').toLowerCase().includes(aFilter)) return false;
        if (dFilter) {
          const hay = `${tx.order_id || ''} ${tx.description || ''} ${tx.note || ''} ${tx.sender_name || ''}`.toLowerCase();
          if (!hay.includes(dFilter)) return false;
        }
        if (sFilter && (tx.parse_method || '') !== sFilter) return false;
        if (stFilter && (tx.webhook_status || '') !== stFilter) return false;
        return true;
      });
    }

    if (!tableSort) return list;
    const dirMul = tableSort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (tableSort.key) {
        case 'date':
          return (Date.parse(a.transaction_date || '') - Date.parse(b.transaction_date || '')) * dirMul;
        case 'bank':
          return (a.bank_name || a.bank_code || '').localeCompare(b.bank_name || b.bank_code || '', 'vi') * dirMul;
        case 'account':
          return (a.account_number || '').localeCompare(b.account_number || '') * dirMul;
        case 'desc':
          return (a.order_id || a.description || '').localeCompare(b.order_id || b.description || '', 'vi') * dirMul;
        case 'amount': {
          const av = a.transaction_type === 'debit' ? -a.amount : a.amount;
          const bv = b.transaction_type === 'debit' ? -b.amount : b.amount;
          return (av - bv) * dirMul;
        }
        case 'source':
          return (a.parse_method || '').localeCompare(b.parse_method || '') * dirMul;
        case 'status':
          return (a.webhook_status || '').localeCompare(b.webhook_status || '') * dirMul;
      }
    });
  }, [items, colFilters, tableSort]);

  const allChecked = displayItems.length > 0 && displayItems.every((t) => selectedIds.includes(t.id));
  const summaryCredit = filterSummary ? filterSummary.total_credit : pageSubtotals.credit;
  const summaryDebit = filterSummary ? filterSummary.total_debit : pageSubtotals.debit;
  const summaryNet = filterSummary ? filterSummary.net_amount : pageSubtotals.credit - pageSubtotals.debit;

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>Lịch sử giao dịch</h1>
          <p>
            Tìm kiếm nhanh theo mã đơn, nội dung chuyển khoản hoặc ngân hàng và xuất file CSV chi tiết.
          </p>
        </div>
        <div className="header-actions" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={openManualModal}>
            <Plus size={15} aria-hidden="true" />
            <span>Ghi tay</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              openManualModal();
              setTimeout(() => receiptInputRef.current?.click(), 50);
            }}
          >
            <Camera size={15} aria-hidden="true" />
            <span>Quét hoá đơn</span>
          </button>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportCsvFile(e)}
          />
          <button
            type="button"
            className="btn"
            onClick={() => csvInputRef.current?.click()}
            disabled={importingCsv}
          >
            <Upload size={15} aria-hidden="true" />
            <span>{importingCsv ? 'Đang nhập...' : 'Nhập CSV'}</span>
          </button>
          <button type="button" className="btn" onClick={() => void handleExport()} disabled={exporting}>
            <Download size={15} aria-hidden="true" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất CSV'}</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'spin-icon' : ''} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        </div>
      </header>

      <section className="metric-strip" aria-label="Tổng hợp giao dịch khớp lọc" style={{ marginBottom: 16 }}>
        <div className="metric-cell">
          <div className="metric-label">
            <span>{filterSummary ? 'Tiền vào khớp lọc' : 'Tiền vào trang này'}</span>
          </div>
          <div className="metric-value" style={{ color: 'var(--success)' }}>
            +{formatVND(summaryCredit)}
          </div>
          <div className="metric-foot">
            {filterSummary
              ? `${filterSummary.credit_count.toLocaleString('vi-VN')} GD ghi có (+)`
              : 'Tổng ghi có (+)'}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">
            <span>{filterSummary ? 'Tiền ra khớp lọc' : 'Tiền ra trang này'}</span>
          </div>
          <div className="metric-value" style={{ color: 'var(--danger)' }}>
            -{formatVND(summaryDebit)}
          </div>
          <div className="metric-foot">
            {filterSummary
              ? `${filterSummary.debit_count.toLocaleString('vi-VN')} GD ghi nợ (-)`
              : 'Tổng ghi nợ (-)'}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">
            <span>Tổng giao dịch khớp lọc</span>
            <ListFilter size={15} style={{ color: 'var(--brand)' }} aria-hidden="true" />
          </div>
          <div className="metric-value">{total.toLocaleString('vi-VN')}</div>
          <div className="metric-foot">Đang xem {displayItems.length} GD ở trang {page}</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">
            <span>Chênh lệch ròng</span>
          </div>
          <div
            className="metric-value"
            style={{ color: summaryNet >= 0 ? 'var(--success)' : 'var(--danger)' }}
          >
            {summaryNet >= 0 ? '+' : ''}
            {formatVND(summaryNet)}
          </div>
          <div className="metric-foot">
            {filterSummary ? 'Thu − Chi trên toàn bộ kết quả lọc' : 'Thu − Chi trên trang hiện tại'}
          </div>
        </div>
      </section>

      <section className="panel">
        {/* Primary Search & Quick Chips — 1 compact line on desktop, wraps cleanly on mobile */}
        <div className="panel-header">
          <div className="tx-filter-toolbar">
            <div className="input-with-action tx-filter-search">
              <Search size={14} className="input-leading-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                className="input"
                style={{ paddingLeft: 32 }}
                aria-label="Tìm nội dung, ghi chú, mã đơn, ngân hàng, số tiền"
                placeholder="Tìm nội dung, ghi chú, mã đơn, ngân hàng, số tiền (phím /)..."
                value={search}
                onCompositionStart={() => {
                  isSearchComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isSearchComposingRef.current = false;
                  const val = e.currentTarget.value;
                  setSearch(val);
                  setPage(1);
                }}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setDebouncedSearch(search);
                    setPage(1);
                  }
                }}
              />
            </div>

            <div className="segmented" role="group" aria-label="Lọc chiều tiền">
              <button
                type="button"
                aria-pressed={txType === ''}
                className={txType === '' ? 'is-active' : ''}
                onClick={() => {
                  setTxType('');
                  setPage(1);
                }}
              >
                Tất cả
              </button>
              <button
                type="button"
                aria-pressed={txType === 'credit'}
                className={txType === 'credit' ? 'is-active' : ''}
                onClick={() => {
                  setTxType('credit');
                  setPage(1);
                }}
              >
                Tiền vào (+)
              </button>
              <button
                type="button"
                aria-pressed={txType === 'debit'}
                className={txType === 'debit' ? 'is-active' : ''}
                onClick={() => {
                  setTxType('debit');
                  setPage(1);
                }}
              >
                Tiền ra (-)
              </button>
            </div>

            <div className="segmented" role="group" aria-label="Lọc trạng thái báo cáo">
              <button
                type="button"
                aria-pressed={reportVisibility === ''}
                className={reportVisibility === '' ? 'is-active' : ''}
                onClick={() => {
                  setReportVisibility('');
                  setPage(1);
                }}
              >
                Tất cả BC
              </button>
              <button
                type="button"
                aria-pressed={reportVisibility === 'visible'}
                className={reportVisibility === 'visible' ? 'is-active' : ''}
                onClick={() => {
                  setReportVisibility('visible');
                  setPage(1);
                }}
              >
                Tính BC
              </button>
              <button
                type="button"
                aria-pressed={reportVisibility === 'hidden'}
                className={reportVisibility === 'hidden' ? 'is-active' : ''}
                onClick={() => {
                  setReportVisibility('hidden');
                  setPage(1);
                }}
              >
                Ẩn BC
              </button>
            </div>

            <select
              className="select"
              aria-label="Sắp xếp giao dịch"
              value={serverSort}
              onChange={(e) => {
                setServerSort(e.target.value as ServerTxSort);
                setPage(1);
              }}
              style={{ width: 'auto', minWidth: 142, height: 34, fontSize: '12.5px' }}
            >
              <option value="date_desc">Mới nhất trước</option>
              <option value="date_asc">Cũ nhất trước</option>
              <option value="amount_desc">Số tiền giảm dần</option>
              <option value="amount_asc">Số tiền tăng dần</option>
            </select>

            <div className="chip-group" role="group" aria-label="Chọn nhanh thời gian">
              {periodChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className={`filter-chip${period === chip.key ? ' is-active' : ''}`}
                  aria-pressed={period === chip.key}
                  onClick={() => applyPeriod(chip.key)}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`btn btn-sm${showAdvancedFilters || advancedFilterCount > 0 ? ' is-copied-btn' : ''}`}
              aria-expanded={showAdvancedFilters}
              onClick={() => setShowAdvancedFilters((v) => !v)}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>
                Lọc thêm{advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ''}
              </span>
            </button>

            {hasFilters && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={resetFilters}>
                <X size={13} aria-hidden="true" />
                <span>Xoá bộ lọc</span>
              </button>
            )}
          </div>
        </div>

        {/* Adaptive Quick Bank / Wallet Bar (shown when <= 9 sources) */}
        {quickSources.length > 0 && quickSources.length < 10 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
              padding: '8px 16px',
              borderBottom: '1px solid var(--border-subtle)',
              background: 'var(--bg-subtle)',
            }}
          >
            <span style={{ fontSize: '12px', color: 'var(--ink-secondary)', fontWeight: 600 }}>Tài khoản:</span>
            <button
              type="button"
              className={`filter-chip${!bankCode && !walletId ? ' is-active' : ''}`}
              onClick={() => {
                setBankCode('');
                setWalletId('');
                setPage(1);
              }}
            >
              Tất cả
            </button>
            {quickSources.map((src) => {
              const active = src.kind === 'bank' ? bankCode.toUpperCase() === src.code : walletId === src.code;
              return (
                <button
                  key={src.key}
                  type="button"
                  className={`filter-chip${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    if (src.kind === 'bank') {
                      setWalletId('');
                      setBankCode(active ? '' : src.code);
                    } else {
                      setBankCode('');
                      setWalletId(active ? '' : src.code);
                    }
                    setPage(1);
                  }}
                >
                  {src.kind === 'wallet' && <Wallet size={11} aria-hidden="true" style={{ marginRight: 3 }} />}
                  <span>{src.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Filter Chips */}
        {activeFilterChips.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
              padding: '8px 16px',
              borderBottom: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
            }}
          >
            <span style={{ fontSize: '12px', color: 'var(--ink-muted)', fontWeight: 600 }}>Đang lọc:</span>
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                title="Bấm để gỡ bộ lọc này"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 9px',
                  borderRadius: 999,
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  border: '1px solid var(--brand-border, rgba(37,99,235,0.35))',
                  background: 'var(--brand-soft, rgba(37,99,235,0.08))',
                  color: 'var(--brand-ink, var(--brand))',
                }}
              >
                <span>{chip.label}</span>
                <X size={11} aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={resetFilters}
              style={{ height: 24, padding: '0 8px', fontSize: '11.5px' }}
            >
              Xoá tất cả
            </button>
          </div>
        )}

        {/* Collapsible Advanced Filters */}
        {showAdvancedFilters && (
          <div className="filter-bar">
            <label className="filter-item">
              <span>Ngân hàng</span>
              <select
                className="select"
                value={bankCode}
                onChange={(e) => {
                  setBankCode(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả ngân hàng</option>
                {prioritizedBanks.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.shortName} ({b.code})
                  </option>
                ))}
              </select>
            </label>

            {wallets.length > 0 && (
              <label className="filter-item" style={{ minWidth: 146 }}>
                <span>Ví tiền</span>
                <select
                  className="select"
                  value={walletId}
                  onChange={(e) => {
                    setWalletId(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Tất cả ví</option>
                  {wallets.map((w) => (
                    <option key={w.wallet.id} value={String(w.wallet.id)}>
                      {w.wallet.name} ({w.wallet.provider_code})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="filter-item" style={{ minWidth: 150 }}>
              <span>Danh mục</span>
              <select
                className="select"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả danh mục</option>
                <option value="0">Chưa phân loại</option>
                {categories
                  .filter((c) => c.parent_id === null)
                  .map((p) => {
                    const kids = categories.filter((ch) => ch.parent_id === p.id);
                    return (
                      <React.Fragment key={p.id}>
                        <option value={p.id}>{p.name} (cả nhóm)</option>
                        {kids.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            ↳ {ch.name}
                          </option>
                        ))}
                      </React.Fragment>
                    );
                  })}
              </select>
            </label>

            <label className="filter-item" style={{ minWidth: 136 }}>
              <span>Nguồn nhận</span>
              <select
                className="select"
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Mọi nguồn</option>
                <option value="webhook">Điện thoại</option>
                <option value="email">Email ngân hàng</option>
                <option value="manual">Ghi tay</option>
                <option value="csv">Nhập CSV</option>
              </select>
            </label>

            <label className="filter-item" style={{ minWidth: 146 }}>
              <span>Trạng thái báo đơn</span>
              <select
                className="select"
                value={whStatus}
                onChange={(e) => {
                  setWhStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Mọi trạng thái</option>
                <option value="success">Đã báo đơn</option>
                <option value="pending">Đang chờ báo đơn</option>
                <option value="failed">Gửi lỗi</option>
                <option value="no_endpoint">Đã lưu sổ (chưa nối web)</option>
              </select>
            </label>

            <label className="filter-item" style={{ minWidth: 136 }}>
              <span>Số tiền từ (VNĐ)</span>
              <input
                type="text"
                inputMode="numeric"
                className="input mono"
                placeholder="VD: 100000"
                value={minAmount}
                onChange={(e) => {
                  setMinAmount(e.target.value.replace(/[^\d]/g, ''));
                  setPage(1);
                }}
              />
            </label>

            <label className="filter-item" style={{ minWidth: 136 }}>
              <span>Số tiền đến (VNĐ)</span>
              <input
                type="text"
                inputMode="numeric"
                className="input mono"
                placeholder="VD: 5000000"
                value={maxAmount}
                onChange={(e) => {
                  setMaxAmount(e.target.value.replace(/[^\d]/g, ''));
                  setPage(1);
                }}
              />
            </label>

            <label className="filter-item" style={{ minWidth: 142 }}>
              <span>Từ ngày</span>
              <input
                type="date"
                className="input mono"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPeriod('custom');
                  setPage(1);
                }}
              />
            </label>

            <label className="filter-item" style={{ minWidth: 142 }}>
              <span>Đến ngày</span>
              <input
                type="date"
                className="input mono"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPeriod('custom');
                  setPage(1);
                }}
              />
            </label>
          </div>
        )}

        {/* Tag Filter & Quick Tag Manager */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            padding: '10px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '12.5px', color: 'var(--ink-secondary)', fontWeight: 600 }}>
            <Tag size={13} aria-hidden="true" />
            <span>Thẻ:</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedTagIds([]);
              setPage(1);
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: '12px',
              cursor: 'pointer',
              border: selectedTagIds.length === 0 ? '1.5px solid var(--brand, #2563eb)' : '1px solid var(--border-subtle)',
              background: selectedTagIds.length === 0 ? 'var(--brand-soft, rgba(37,99,235,0.1))' : 'var(--bg-surface, #fff)',
              color: selectedTagIds.length === 0 ? 'var(--brand, #2563eb)' : 'var(--ink-secondary)',
              fontWeight: selectedTagIds.length === 0 ? 600 : 500,
            }}
          >
            Tất cả
          </button>
          {tags.length <= 5 ? (
            tags.map((tg) => {
              const active = selectedTagIds.includes(tg.id);
              return (
                <span key={tg.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    onClick={() => toggleSelectedTag(tg.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: '12px',
                      cursor: 'pointer',
                      border: active ? `1.5px solid ${tg.color}` : '1px solid var(--border-subtle)',
                      background: active ? `${tg.color}18` : 'var(--bg-surface, #fff)',
                      color: active ? tg.color : 'var(--ink-secondary)',
                      fontWeight: active ? 600 : 500,
                    }}
                  >
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: tg.color }} />
                    <span>{tg.name}</span>
                    {typeof tg.count === 'number' ? (
                      <span className="mono" style={{ opacity: 0.72, fontSize: '11px' }}>({tg.count})</span>
                    ) : null}
                  </button>
                  {manageTags ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Xóa thẻ ${tg.name}`}
                      onClick={() => void handleDeleteTag(tg.id, tg.name)}
                      style={{ padding: '2px 5px', height: 24, color: 'var(--danger, #dc2626)' }}
                    >
                      <X size={12} />
                    </button>
                  ) : null}
                </span>
              );
            })
          ) : (
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {tags
                .filter((t) => selectedTagIds.includes(t.id))
                .map((activeTag) => (
                  <button
                    key={activeTag.id}
                    type="button"
                    onClick={() => toggleSelectedTag(activeTag.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: '12px',
                      cursor: 'pointer',
                      border: `1.5px solid ${activeTag.color}`,
                      background: `${activeTag.color}18`,
                      color: activeTag.color,
                      fontWeight: 600,
                    }}
                  >
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: activeTag.color }} />
                    <span>{activeTag.name}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                ))}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setTagDropdownOpen((v) => !v)}
                style={{ height: 28, padding: '2px 10px', gap: 5 }}
              >
                <span>Chọn thẻ ({tags.length})</span>
                <ChevronDown size={13} aria-hidden="true" />
              </button>
              {tagDropdownOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    marginTop: 6,
                    width: 270,
                    maxWidth: '85vw',
                    zIndex: 40,
                    background: 'var(--bg-surface, #fff)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 12,
                    boxShadow: '0 10px 28px rgba(15, 23, 42, 0.14)',
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <input
                    type="search"
                    className="input"
                    style={{ height: 32, fontSize: '12.5px' }}
                    placeholder="Tìm nhanh thẻ..."
                    value={tagSearch}
                    onChange={(e) => setTagSearch(e.target.value)}
                    autoFocus
                  />
                  <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {tags
                      .filter((tg) => !tagSearch.trim() || tg.name.toLowerCase().includes(tagSearch.trim().toLowerCase()))
                      .map((tg) => {
                        const active = selectedTagIds.includes(tg.id);
                        return (
                          <div key={tg.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              onClick={() => toggleSelectedTag(tg.id)}
                              style={{
                                flex: 1,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                padding: '6px 8px',
                                borderRadius: 8,
                                border: 'none',
                                cursor: 'pointer',
                                fontSize: '12.5px',
                                background: active ? `${tg.color}18` : 'transparent',
                                color: active ? tg.color : 'var(--ink-primary)',
                                fontWeight: active ? 600 : 500,
                                textAlign: 'left',
                              }}
                            >
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, overflow: 'hidden' }}>
                                <span style={{ width: 8, height: 8, borderRadius: '50%', background: tg.color, flexShrink: 0 }} />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tg.name}</span>
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                {typeof tg.count === 'number' && (
                                  <span className="mono" style={{ fontSize: '11px', opacity: 0.7 }}>({tg.count})</span>
                                )}
                                {active && <Check size={13} aria-hidden="true" />}
                              </span>
                            </button>
                            {manageTags && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-label={`Xóa thẻ ${tg.name}`}
                                onClick={() => void handleDeleteTag(tg.id, tg.name)}
                                style={{ padding: '2px 5px', height: 26, color: 'var(--danger, #dc2626)' }}
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-subtle)', paddingTop: 6 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setSelectedTagIds([]);
                        setPage(1);
                        setTagDropdownOpen(false);
                      }}
                    >
                      Bỏ lọc thẻ
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTagDropdownOpen(false)}>
                      Đóng
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowCreateTag((v) => !v)}
            style={{ height: 28, padding: '2px 10px' }}
          >
            <Plus size={12} aria-hidden="true" />
            <span>Tạo thẻ</span>
          </button>
          {tags.length > 0 ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setManageTags((v) => !v)}
              style={{ height: 28, padding: '2px 8px', fontSize: '12px' }}
            >
              {manageTags ? 'Xong' : 'Xóa thẻ'}
            </button>
          ) : null}
        </div>

        {showCreateTag ? (
          <form
            onSubmit={(e) => void handleCreateTag(e)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              padding: '10px 16px',
              borderBottom: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface, #fff)',
            }}
          >
            <input
              type="text"
              className="input"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="Tên thẻ (VD: Ăn uống, Hóa đơn, Hoàn tiền)..."
              maxLength={40}
              style={{ height: 32, fontSize: '13px', maxWidth: 260 }}
              autoFocus
            />
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {['#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#0891b2', '#475569'].map((col) => (
                <button
                  key={col}
                  type="button"
                  aria-label={`Chọn màu ${col}`}
                  onClick={() => setNewTagColor(col)}
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    background: col,
                    border: newTagColor === col ? '2.5px solid #0f172a' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
            <button type="submit" className="btn btn-sm btn-primary" disabled={!newTagName.trim()}>
              Lưu thẻ
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setShowCreateTag(false)}>
              Hủy
            </button>
          </form>
        ) : null}

        {/* Bulk Action Strip */}
        {selectedIds.length > 0 && (
          <div
            style={{
              padding: '10px 18px',
              background: 'var(--brand-soft)',
              borderBottom: '1px solid var(--brand-border)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <strong style={{ fontSize: '13px', color: 'var(--brand-ink)' }}>
              Đã chọn <span className="mono">{selectedIds.length}</span> giao dịch
            </strong>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {tags.length > 0 ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <select
                    className="select"
                    aria-label="Chọn thẻ để gắn hàng loạt"
                    value={bulkTagId}
                    onChange={(e) => setBulkTagId(e.target.value)}
                    style={{ height: 30, fontSize: '12px', padding: '2px 8px', width: 135 }}
                  >
                    <option value="">Chọn thẻ...</option>
                    {tags.map((tg) => (
                      <option key={tg.id} value={String(tg.id)}>
                        {tg.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={bulkBusy || !bulkTagId}
                    onClick={() => void handleBulkAttachTag()}
                  >
                    <Tag size={13} aria-hidden="true" />
                    <span>Gắn thẻ</span>
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                className="btn btn-sm"
                disabled={bulkBusy}
                title="Gắn thẻ Chuyển nội bộ, tự động ẩn khỏi báo cáo thu chi và liên kết ghi chú nếu chọn đúng 2 giao dịch đối ứng"
                onClick={() => void handleBulkMarkInternalTransfer()}
              >
                <ArrowLeftRight size={13} aria-hidden="true" />
                <span>{selectedIds.length === 2 ? 'Ghép chuyển nội bộ' : 'Đánh dấu nội bộ'}</span>
              </button>

              <button
                type="button"
                className="btn btn-sm"
                disabled={bulkBusy}
                onClick={() => void handleBulkRetry()}
              >
                <RotateCw size={13} aria-hidden="true" />
                <span>Gửi báo đơn lại</span>
              </button>

              {!confirmBulkDelete ? (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(true)}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>Xoá mục chọn</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkDelete()}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    <span>Chắc chắn xoá {selectedIds.length} GD?</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={bulkBusy}
                    onClick={() => setConfirmBulkDelete(false)}
                  >
                    Huỷ
                  </button>
                </>
              )}

              {!allChecked && displayItems.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setConfirmBulkDelete(false);
                    setSelectedIds(displayItems.map((t) => t.id));
                  }}
                >
                  Chọn tất cả ({displayItems.length})
                </button>
              ) : null}

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setSelectedIds([]);
                  setConfirmBulkDelete(false);
                }}
              >
                Bỏ chọn
              </button>
            </div>
          </div>
        )}

        {loading && !items.length ? (
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skeleton" style={{ height: 40 }} />
            <div className="skeleton" style={{ height: 40 }} />
            <div className="skeleton" style={{ height: 40 }} />
            <div className="skeleton" style={{ height: 40 }} />
          </div>
        ) : !items.length ? (
          <div className="empty-state">
            <div className="empty-state-icon" aria-hidden="true">
              <ListFilter size={20} />
            </div>
            <h3>{hasFilters ? 'Không có giao dịch nào khớp bộ lọc' : 'Chưa có giao dịch nào trong sổ'}</h3>
            <p>
              {hasFilters
                ? 'Hãy thử xoá từ khoá tìm kiếm hoặc chọn khoảng thời gian rộng hơn.'
                : 'Các giao dịch nhận từ điện thoại và Email ngân hàng sẽ tự động xuất hiện ở đây.'}
            </p>
            {hasFilters && (
              <button type="button" className="btn" onClick={resetFilters}>
                <X size={14} aria-hidden="true" />
                <span>Xem lại toàn bộ giao dịch</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <MobileTableSortBar
              options={[
                { key: 'date', label: 'Thời gian' },
                { key: 'amount', label: 'Số tiền' },
                { key: 'bank', label: 'Ngân hàng' },
                { key: 'status', label: 'Trạng thái' },
              ]}
              sort={tableSort}
              onSort={(k) => setTableSort((prev) => toggleSortState(prev, k))}
              activeFilterCount={headerFilterCount}
              onClearFilters={() => setColFilters({ bank: '', account: '', desc: '', source: '', status: '' })}
            />

            {/* Mobile Activity Rows */}
            <div className="mobile-tx-list">
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 14px',
                  borderBottom: '1px solid var(--border-subtle)',
                  background: 'var(--bg-subtle, #f8fafc)',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả giao dịch trong trang"
                    checked={allChecked}
                    onChange={(e) => {
                      setConfirmBulkDelete(false);
                      if (e.target.checked) {
                        setSelectedIds(displayItems.map((t) => t.id));
                      } else {
                        setSelectedIds([]);
                      }
                    }}
                  />
                  <span>Chọn tất cả trang này ({displayItems.length})</span>
                </span>
                {selectedIds.length > 0 ? (
                  <span className="mono" style={{ fontSize: '12px', color: 'var(--brand-ink)' }}>
                    Đã chọn {selectedIds.length}/{displayItems.length}
                  </span>
                ) : null}
              </label>
              {displayItems.map((tx) => {
                const dt = formatShortDateTime(tx.transaction_date);
                const checked = selectedIds.includes(tx.id);
                return (
                  <div
                    key={tx.id}
                    role="button"
                    tabIndex={0}
                    className={`mobile-tx-item${checked ? ' is-selected' : ''}`}
                    onClick={() => onInspectTransaction(tx.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onInspectTransaction(tx.id);
                      }
                    }}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      style={{ paddingTop: 2 }}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Chọn giao dịch #${tx.id}`}
                        checked={checked}
                        onChange={(e) => {
                          setConfirmBulkDelete(false);
                          if (e.target.checked) setSelectedIds((prev) => [...prev, tx.id]);
                          else setSelectedIds((prev) => prev.filter((id) => id !== tx.id));
                        }}
                      />
                    </div>

                    <div className="mobile-tx-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <BankBadge code={tx.bank_code} name={tx.bank_name} />
                        {tx.wallet_id && walletMap.get(tx.wallet_id) && (
                          <span
                            className="badge badge-neutral"
                            style={{
                              fontSize: '10.5px',
                              padding: '1px 6px',
                              borderColor: `${walletMap.get(tx.wallet_id)!.color}55`,
                              color: walletMap.get(tx.wallet_id)!.color,
                              background: `${walletMap.get(tx.wallet_id)!.color}14`,
                            }}
                            title={`Ví: ${walletMap.get(tx.wallet_id)!.name}`}
                          >
                            <Wallet size={10} aria-hidden="true" />
                            <span>{walletMap.get(tx.wallet_id)!.name}</span>
                          </span>
                        )}
                        {(() => {
                          const pm = getParseMethodBadge(tx.parse_method);
                          return pm ? (
                            <span className="tag-chip" style={{ fontSize: 10.5, ...pm.style }} title={pm.title}>
                              {pm.label}
                            </span>
                          ) : null;
                        })()}
                        {tx.note && (
                          <span className="tag-chip" style={{ fontSize: 10.5, borderColor: 'rgba(217,119,6,0.35)', color: '#b45309', background: 'rgba(245,158,11,0.08)' }} title={tx.note}>
                            🗒️ {highlightMatchText(tx.note.length > 36 ? `${tx.note.slice(0, 36)}…` : tx.note, debouncedSearch)}
                          </span>
                        )}
                        {isCreditCardTx(tx) && (
                          <span
                            className="badge badge-info"
                            style={{ fontSize: '10.5px', padding: '1px 6px' }}
                            title="Giao dịch thẻ tín dụng"
                          >
                            Credit
                          </span>
                        )}
                        {tx.order_id && <CopyChip value={tx.order_id} label="mã đơn" stopPropagation />}
                        {tx.exclude_from_report && (
                          <span className="badge badge-warning" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                            Ẩn BC
                          </span>
                        )}
                      </div>
                      <div className="mobile-tx-desc">
                        {tx.description ? highlightMatchText(tx.description, debouncedSearch) : 'Không có nội dung'}
                      </div>
                      {(() => {
                        const txCat = tx.category_id ? categoryById.get(tx.category_id) : undefined;
                        if (!txCat && (!tx.tags || tx.tags.length === 0)) return null;
                        return (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                            {txCat && (
                              <span
                                title={`Danh mục: ${txCat.name}`}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '1px 7px',
                                  borderRadius: 999,
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  background: `${txCat.color}18`,
                                  color: txCat.color,
                                  border: `1px solid ${txCat.color}45`,
                                }}
                              >
                                <CategoryIcon name={txCat.icon} categoryName={txCat.name} size={11} color={txCat.color} />
                                <span>{txCat.name}</span>
                              </span>
                            )}
                            {tx.tags?.map((tg) => (
                              <span
                                key={tg.id}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '1px 7px',
                                  borderRadius: 999,
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  background: `${tg.color}18`,
                                  color: tg.color,
                                  border: `1px solid ${tg.color}40`,
                                }}
                              >
                                {tg.name}
                              </span>
                            ))}
                          </div>
                        );
                      })()}
                      <div className="mobile-tx-meta mono">
                        <span>{dt.time.slice(0, 5)} · {dt.date}</span>
                        {tx.account_number && <span>· {tx.account_number}</span>}
                      </div>
                    </div>

                    <div className="mobile-tx-right">
                      <span
                        className={tx.transaction_type === 'debit' ? 'amount-debit' : 'amount-credit'}
                        style={{ fontSize: '15px' }}
                      >
                        {tx.transaction_type === 'debit' ? '-' : '+'}
                        {formatVND(tx.amount)}
                      </span>
                      <StatusBadge status={tx.webhook_status} />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Ledger Table */}
            <div className="table-wrap desktop-table-only">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả giao dịch trong trang"
                        checked={allChecked}
                        onChange={(e) => {
                          setConfirmBulkDelete(false);
                          if (e.target.checked) {
                            setSelectedIds(displayItems.map((t) => t.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                      />
                    </th>
                    <SortableFilterHeader
                      label="Thời gian"
                      sortKey="date"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSortState(prev, k))}
                    />
                    <SortableFilterHeader
                      label="Ngân hàng"
                      sortKey="bank"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSortState(prev, k, 'asc'))}
                      filterValue={colFilters.bank}
                      filterOptions={bankFilterOptions}
                      onFilterChange={(v) => setColFilters((prev) => ({ ...prev, bank: v }))}
                    />
                    <SortableFilterHeader
                      label="Số tài khoản"
                      sortKey="account"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSortState(prev, k, 'asc'))}
                      filterValue={colFilters.account}
                      filterPlaceholder="Tìm số tài khoản..."
                      onFilterChange={(v) => setColFilters((prev) => ({ ...prev, account: v }))}
                    />
                    <SortableFilterHeader
                      label="Mã đơn &amp; Nội dung"
                      sortKey="desc"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSortState(prev, k, 'asc'))}
                      filterValue={colFilters.desc}
                      filterPlaceholder="Tìm mã đơn, nội dung..."
                      onFilterChange={(v) => setColFilters((prev) => ({ ...prev, desc: v }))}
                    />
                    <SortableFilterHeader
                      label="Số tiền"
                      align="right"
                      sortKey="amount"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSortState(prev, k))}
                    />
                    <SortableFilterHeader
                      label="Nguồn"
                      sortKey="source"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSortState(prev, k, 'asc'))}
                      filterValue={colFilters.source}
                      filterOptions={sourceFilterOptions}
                      onFilterChange={(v) => setColFilters((prev) => ({ ...prev, source: v }))}
                    />
                    <SortableFilterHeader
                      label="Trạng thái"
                      sortKey="status"
                      sort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSortState(prev, k, 'asc'))}
                      filterValue={colFilters.status}
                      filterOptions={[
                        { value: 'success', label: 'Thành công' },
                        { value: 'pending', label: 'Đang chờ' },
                        { value: 'failed', label: 'Thất bại' },
                        { value: 'dead', label: 'Lỗi hẳn' },
                        { value: 'no_endpoint', label: 'Không webhook' },
                      ]}
                      onFilterChange={(v) => setColFilters((prev) => ({ ...prev, status: v }))}
                    />
                  </tr>
                </thead>
                <tbody>
                  {displayItems.map((tx) => {
                    const dt = formatShortDateTime(tx.transaction_date);
                    const checked = selectedIds.includes(tx.id);
                    return (
                      <tr
                        key={tx.id}
                        className={`clickable${checked ? ' is-selected' : ''}`}
                        tabIndex={0}
                        aria-label={`Giao dịch #${tx.id} ${tx.bank_name} ${formatVND(tx.amount)}`}
                        onClick={() => onInspectTransaction(tx.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onInspectTransaction(tx.id);
                          }
                        }}
                      >
                        <td
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Chọn giao dịch #${tx.id}`}
                            checked={checked}
                            onChange={(e) => {
                              setConfirmBulkDelete(false);
                              if (e.target.checked) setSelectedIds((prev) => [...prev, tx.id]);
                              else setSelectedIds((prev) => prev.filter((id) => id !== tx.id));
                            }}
                          />
                        </td>
                        <td className="mono" style={{ fontSize: '12.5px' }}>
                          <div>{dt.date}</div>
                          <div style={{ color: 'var(--ink-muted)' }}>{dt.time}</div>
                        </td>
                        <td>
                          <BankBadge code={tx.bank_code} name={tx.bank_name} />
                        </td>
                        <td>
                          {tx.account_number ? (
                            <CopyChip
                              value={tx.account_number}
                              label="số tài khoản"
                              className="code-chip-neutral"
                              stopPropagation
                            />
                          ) : (
                            <span className="mono">—</span>
                          )}
                        </td>
                        <td style={{ maxWidth: 360 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                            {tx.wallet_id && walletMap.get(tx.wallet_id) && (
                              <span
                                className="badge badge-neutral"
                                style={{
                                  fontSize: '10.5px',
                                  padding: '1px 6px',
                                  borderColor: `${walletMap.get(tx.wallet_id)!.color}55`,
                                  color: walletMap.get(tx.wallet_id)!.color,
                                  background: `${walletMap.get(tx.wallet_id)!.color}14`,
                                }}
                                title={`Ví: ${walletMap.get(tx.wallet_id)!.name}`}
                              >
                                <Wallet size={10} aria-hidden="true" />
                                <span>{walletMap.get(tx.wallet_id)!.name}</span>
                              </span>
                            )}
                            {(() => {
                              const pm = getParseMethodBadge(tx.parse_method);
                              return pm ? (
                                <span className="tag-chip" style={{ fontSize: 10.5, ...pm.style }} title={pm.title}>
                                  {pm.label}
                                </span>
                              ) : null;
                            })()}
                            {tx.note && (
                              <span className="tag-chip" style={{ fontSize: 10.5, borderColor: 'rgba(217,119,6,0.35)', color: '#b45309', background: 'rgba(245,158,11,0.08)' }} title={tx.note}>
                                🗒️ {highlightMatchText(tx.note.length > 32 ? `${tx.note.slice(0, 32)}…` : tx.note, debouncedSearch)}
                              </span>
                            )}
                            {isCreditCardTx(tx) && (
                              <span
                                className="badge badge-info"
                                style={{ fontSize: '10.5px', padding: '1px 6px' }}
                                title="Giao dịch thẻ tín dụng"
                              >
                                Credit
                              </span>
                            )}
                            {tx.order_id && <CopyChip value={tx.order_id} label="mã đơn" stopPropagation />}
                            {tx.exclude_from_report && (
                              <span
                                className="badge badge-warning"
                                style={{ fontSize: '10.5px', padding: '1px 6px' }}
                                title="Đã ẩn khỏi báo cáo thu chi"
                              >
                                Ẩn BC
                              </span>
                            )}
                            <span
                              style={{
                                color: 'var(--ink-secondary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                maxWidth: 250,
                              }}
                            >
                              {tx.description ? highlightMatchText(tx.description, debouncedSearch) : '—'}
                            </span>
                          </div>
                          {(() => {
                            const txCat = tx.category_id ? categoryById.get(tx.category_id) : undefined;
                            if (!txCat && (!tx.tags || tx.tags.length === 0)) return null;
                            return (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                                {txCat && (
                                  <span
                                    title={`Danh mục: ${txCat.name}`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      padding: '1px 7px',
                                      borderRadius: 999,
                                      fontSize: '11px',
                                      fontWeight: 600,
                                      background: `${txCat.color}18`,
                                      color: txCat.color,
                                      border: `1px solid ${txCat.color}45`,
                                    }}
                                  >
                                    <CategoryIcon name={txCat.icon} categoryName={txCat.name} size={11} color={txCat.color} />
                                    <span>{txCat.name}</span>
                                  </span>
                                )}
                                {tx.tags?.map((tg) => (
                                  <span
                                    key={tg.id}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      padding: '1px 7px',
                                      borderRadius: 999,
                                      fontSize: '11px',
                                      fontWeight: 600,
                                      background: `${tg.color}18`,
                                      color: tg.color,
                                      border: `1px solid ${tg.color}40`,
                                    }}
                                  >
                                    {tg.name}
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="align-right">
                          <span className={tx.transaction_type === 'debit' ? 'amount-debit' : 'amount-credit'}>
                            {tx.transaction_type === 'debit' ? '-' : '+'}
                            {formatVND(tx.amount)}
                          </span>
                        </td>
                        <td>
                          <span className="badge badge-neutral">
                            {tx.source === 'email'
                              ? 'Email'
                              : tx.source === 'manual'
                                ? 'Ghi tay'
                                : tx.source === 'csv'
                                  ? 'CSV'
                                  : 'Điện thoại'}
                          </span>
                        </td>
                        <td>
                          <StatusBadge status={tx.webhook_status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Pagination */}
        {total > 0 && (
          <div
            style={{
              padding: '12px 18px',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              background: 'var(--bg-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }} className="tabular">
                Trang <strong className="mono">{page}</strong> / <span className="mono">{totalPages}</span>
                {' · '}
                <span className="mono">{total.toLocaleString('vi-VN')}</span> GD
              </span>
              <select
                className="select"
                aria-label="Số dòng mỗi trang"
                value={pageSize}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if ([20, 30, 50, 100].includes(next)) {
                    setPageSize(next);
                    setPage(1);
                  }
                }}
                style={{ width: 'auto', height: 28, fontSize: '12px', padding: '0 8px' }}
              >
                <option value={20}>20 dòng/trang</option>
                <option value={30}>30 dòng/trang</option>
                <option value={50}>50 dòng/trang</option>
                <option value={100}>100 dòng/trang</option>
              </select>
            </div>
            {totalPages > 1 && (
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                  <span>Trước</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <span>Sau</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {showManualModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-tx-title"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => !manualSaving && setShowManualModal(false)}
        >
          <form
            className="panel"
            style={{ width: '100%', maxWidth: 460, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', margin: 0 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveManual}
            onPaste={(e) => {
              const items = Array.from(e.clipboardData?.items || []);
              const imgItem = items.find((item) => item.type.startsWith('image/'));
              const blob = imgItem?.getAsFile();
              if (blob) {
                e.preventDefault();
                void scanReceiptBlobIntoManual(blob);
              }
            }}
          >
            <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 id="manual-tx-title" style={{ margin: 0, fontSize: '16px' }}>Ghi giao dịch thủ công</h2>
              <button
                type="button"
                className="btn btn-sm"
                aria-label="Đóng"
                onClick={() => !manualSaving && setShowManualModal(false)}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: '1px dashed var(--line-strong)',
                  background: 'var(--bg-subtle)',
                }}
              >
                <input
                  ref={receiptInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void scanReceiptBlobIntoManual(file);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={receiptScanning}
                  onClick={() => receiptInputRef.current?.click()}
                >
                  <Camera size={14} aria-hidden="true" />
                  <span>{receiptScanning ? 'Đang đọc hoá đơn AI...' : 'Quét ảnh hoá đơn (AI)'}</span>
                </button>
                <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  Chọn ảnh hoặc Ctrl+V dán bill
                </span>
              </div>
              <div className="segmented" role="group" aria-label="Loại giao dịch">
                <button
                  type="button"
                  className={manualType === 'debit' ? 'is-active' : ''}
                  onClick={() => setManualType('debit')}
                >
                  Chi tiền (-)
                </button>
                <button
                  type="button"
                  className={manualType === 'credit' ? 'is-active' : ''}
                  onClick={() => setManualType('credit')}
                >
                  Thu tiền (+)
                </button>
              </div>

              <label className="field">
                <span className="field-label">Số tiền (VNĐ)</span>
                <input
                  type="number"
                  min={1}
                  required
                  className="input mono"
                  placeholder="VD: 150000"
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                />
              </label>

              <label className="field">
                <span className="field-label">Tài khoản {manualType === 'debit' ? 'chi' : 'nhận'}</span>
                <select
                  className="select"
                  value={manualAccountKey}
                  onChange={(e) => setManualAccountKey(e.target.value)}
                >
                  {savedAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.bank_name} • {acc.account_number}
                      {acc.aliases && acc.aliases.length > 0 ? ` [${acc.aliases.slice(0, 2).join(', ')}]` : ''}
                      {acc.account_holder ? ` (${acc.account_holder})` : acc.is_saved ? '' : ' · Đã có GD'}
                    </option>
                  ))}
                  <option value="CASH">Tiền mặt / Ghi tay (CASH)</option>
                  <option value="CUSTOM">Ngân hàng / STK khác...</option>
                </select>
              </label>

              {manualAccountKey === 'CUSTOM' && (
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Ngân hàng</span>
                    <select
                      className="select"
                      value={manualCustomBank}
                      onChange={(e) => setManualCustomBank(e.target.value)}
                    >
                      {VIETQR_BANKS.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.shortName} ({b.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Số tài khoản (tuỳ chọn)</span>
                    <input
                      className="input mono"
                      placeholder="VD: 0123456789"
                      value={manualCustomAcc}
                      onChange={(e) => setManualCustomAcc(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <label className="field">
                <span className="field-label">Nội dung thanh toán</span>
                <input
                  className="input"
                  placeholder="VD: Ăn trưa, thanh toán tiền điện..."
                  value={manualDesc}
                  onChange={(e) => setManualDesc(e.target.value)}
                />
              </label>

              <label className="field">
                <span className="field-label">Ghi chú thêm (tùy chọn)</span>
                <input
                  className="input"
                  placeholder="VD: Mô tả thêm chi tiết để đối soát..."
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                />
              </label>

              <label className="field">
                <span className="field-label">Thời gian giao dịch</span>
                <input
                  type="datetime-local"
                  className="input mono"
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                />
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={manualExclude}
                  onChange={(e) => setManualExclude(e.target.checked)}
                />
                <span>Ẩn giao dịch này khỏi báo cáo thu chi</span>
              </label>

              {manualImageDataUrl && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle, #dde5e0)',
                    background: 'var(--surface-muted, #f8faf9)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <img
                      src={manualImageDataUrl}
                      alt="Ảnh hoá đơn đính kèm"
                      style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 6 }}
                    />
                    <span style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                      Ảnh hoá đơn sẽ tự đính kèm khi lưu
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setManualImageDataUrl(null)}
                  >
                    Gỡ ảnh
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={manualSaving}
                  onClick={() => setShowManualModal(false)}
                >
                  Huỷ
                </button>
                <button type="submit" className="btn btn-primary" disabled={manualSaving}>
                  {manualSaving ? 'Đang lưu...' : 'Lưu giao dịch'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
