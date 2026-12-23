import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ExternalLink,
  Check,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  MailCheck,
  Monitor,
  Printer,
  Link2,
  Landmark,
  FileSpreadsheet,
  Bell,
  RotateCcw,
  SlidersHorizontal,
  X,
  Coins,
  LayoutDashboard,
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  CreditCard,
  PiggyBank,
  HandCoins,
  TrendingUp,
} from 'lucide-react';
import {
  DASHBOARD_WIDGET_DEFINITIONS,
  DEFAULT_DASHBOARD_LAYOUT,
  moveDashboardWidget,
  normalizeDashboardLayout,
  toggleDashboardWidgetHidden,
  type DashboardLayoutConfig,
  type DashboardWidgetId,
} from '../../shared/dashboard-layout';
import type {
  AppSettings,
  BankAccountRecord,
  CategoryRecord,
  CreditCardSummary,
  DashboardSummary,
  DebtSummary,
  PreciousOverviewResponse,
  SavingsOverviewResponse,
  TransactionRecord,
  WalletsOverviewResponse,
} from '../../shared/types';
import { findBank } from '../../shared/banks';
import {
  buildPieBreakdown,
  buildPortfolioPieBreakdown,
  isPortfolioPieMode,
  type PortfolioChartSnapshot,
  type ReportChartPeriod,
  type ReportPieMode,
} from '../../shared/report-charts';
import { formatVND } from '../../shared/vietqr';
import { isModuleEnabled, type ToggleableModuleId } from '../../shared/modules';
import { api } from '../api';
import { useSmoothListDrag } from '../hooks/useSmoothListDrag';
import { CopyChip, useToast } from '../components/Toast';

interface DashboardViewProps {
  onNavigate: (tab: string) => void;
  onInspectTransaction: (id: number) => void;
  refreshTrigger?: number;
  enabledModules?: readonly ToggleableModuleId[];
}

export function StatusBadge({
  status,
  attemptNumber,
  pendingLabel,
}: {
  status: string;
  attemptNumber?: number;
  pendingLabel?: string;
}) {
  switch (status) {
    case 'success':
      return <span className="badge badge-success">Đã báo đơn</span>;
    case 'processed':
    case 'confirmed':
      return <span className="badge badge-success">Đã ghi sổ</span>;
    case 'pending': {
      const label =
        pendingLabel ||
        (attemptNumber === 0
          ? 'Đang gửi...'
          : attemptNumber !== undefined && attemptNumber > 0
            ? 'Đang chờ gửi lại'
            : 'Đang chờ báo đơn');
      return <span className="badge badge-warning">{label}</span>;
    }
    case 'failed':
    case 'dead':
      return <span className="badge badge-danger">Gửi lỗi</span>;
    case 'rejected_spoof':
      return <span className="badge badge-danger">Thư lạ bị chặn</span>;
    case 'partial':
      return <span className="badge badge-warning">Một phần</span>;
    case 'duplicate':
      return <span className="badge badge-info">Trùng lặp</span>;
    case 'forward_confirmation':
      return <span className="badge badge-warning">Duyệt Gmail</span>;
    case 'no_endpoint':
      return (
        <span className="badge badge-neutral" title="Đã lưu vào sổ giao dịch, chưa gắn Web bán hàng đích">
          Đã lưu sổ
        </span>
      );
    case 'skipped':
      return <span className="badge badge-neutral">Bỏ qua</span>;
    case 'paid':
      return <span className="badge badge-success">Đã thanh toán</span>;
    case 'underpaid':
      return <span className="badge badge-warning">Thiếu tiền</span>;
    case 'overpaid':
      return <span className="badge badge-info">Chuyển dư</span>;
    case 'expired':
      return <span className="badge badge-neutral">Hết hạn</span>;
    case 'cancelled':
      return <span className="badge badge-danger">Đã huỷ</span>;
    case 'dry_run':
      return <span className="badge badge-info">Xem trước</span>;
    default:
      return <span className="badge badge-neutral">{status}</span>;
  }
}

export function BankBadge({ code, name }: { code: string; name?: string }) {
  const bank = findBank(code) || findBank(name);
  return (
    <span className="bank-pill">
      {bank?.logo && (
        <img
          src={bank.logo}
          alt=""
          aria-hidden="true"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      )}
      <span>{bank?.shortName || name || code || 'Ngân hàng'}</span>
    </span>
  );
}

export function formatShortDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
  return {
    date: d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    time: d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  };
}

function compactVndLabel(val: number): string {
  if (val <= 0) return '0 ₫';
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1).replace(/\.0$/, '')} tỷ`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')} tr`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
  return `${val} ₫`;
}

export function isTrustedGoogleConfirmUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'mail.google.com' || u.hostname === 'mail-settings.google.com') &&
      u.pathname.startsWith('/mail/vf-')
    );
  } catch {
    return false;
  }
}

function buildFallback7DaySeries(txs: TransactionRecord[]) {
  const map = new Map<string, { date: string; credit: number; debit: number; count: number }>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400 * 1000 + 7 * 3600 * 1000);
    const key = d.toISOString().slice(0, 10);
    map.set(key, { date: key, credit: 0, debit: 0, count: 0 });
  }
  for (const tx of txs) {
    const key = tx.transaction_date.slice(0, 10);
    const bucket = map.get(key);
    if (bucket) {
      if (tx.transaction_type === 'debit') bucket.debit += tx.amount;
      else bucket.credit += tx.amount;
      bucket.count += 1;
    }
  }
  return Array.from(map.values());
}

function vnIsoDateOffset(daysOffset: number): string {
  return new Date(Date.now() + daysOffset * 86400 * 1000 + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function DashboardView({
  onNavigate,
  onInspectTransaction,
  refreshTrigger = 0,
  enabledModules,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [precious, setPrecious] = useState<PreciousOverviewResponse | null>(null);
  const [walletsOverview, setWalletsOverview] = useState<WalletsOverviewResponse | null>(null);
  const [savingsOverview, setSavingsOverview] = useState<SavingsOverviewResponse | null>(null);
  const [creditCards, setCreditCards] = useState<CreditCardSummary[]>([]);
  const [debtSummary, setDebtSummary] = useState<DebtSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dashboardLayout, setDashboardLayout] = useState<DashboardLayoutConfig>(() => {
    try {
      const raw = window.localStorage.getItem('pp_dashboard_layout');
      return raw ? normalizeDashboardLayout(JSON.parse(raw)) : DEFAULT_DASHBOARD_LAYOUT;
    } catch {
      return DEFAULT_DASHBOARD_LAYOUT;
    }
  });
  const [showLayoutModal, setShowLayoutModal] = useState(false);
  const [draftLayout, setDraftLayout] = useState<DashboardLayoutConfig>(DEFAULT_DASHBOARD_LAYOUT);
  const [savingLayout, setSavingLayout] = useState(false);
  const widgetDrag = useSmoothListDrag(draftLayout.order.length, (fromIdx, toIdx) => {
    setDraftLayout((prev) => ({
      ...prev,
      order: moveDashboardWidget(prev.order, fromIdx, toIdx),
    }));
  });
  const [collapsedWidgets, setCollapsedWidgets] = useState<DashboardWidgetId[]>(() => {
    try {
      const raw = window.localStorage.getItem('pp_dashboard_collapsed');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as DashboardWidgetId[]) : [];
    } catch {
      return [];
    }
  });

  const toggleWidgetCollapsed = useCallback((id: DashboardWidgetId) => {
    setCollapsedWidgets((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        window.localStorage.setItem('pp_dashboard_collapsed', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const setAllWidgetsCollapsed = useCallback((ids: DashboardWidgetId[], collapse: boolean) => {
    const next = collapse ? [...ids] : [];
    setCollapsedWidgets(next);
    try {
      window.localStorage.setItem('pp_dashboard_collapsed', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);
  const { notify } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, accRes, setRes, precRes, walletRes, savingsRes, cardsRes, debtsRes] = await Promise.all([
        api.dashboard(),
        api.listBankAccounts().catch(() => ({ data: [] as BankAccountRecord[] })),
        api.getSettings().catch(() => ({ data: null as unknown as AppSettings })),
        api.getPreciousOverview().catch(() => null),
        api.listWallets().catch(() => null),
        api.listSavingsBooks().catch(() => null),
        api.listCreditCards().catch(() => null),
        api.listDebts({ status: 'active' }).catch(() => null),
      ]);
      setData(dashRes.data);
      setAccounts(Array.isArray(accRes?.data) ? accRes.data : []);
      if (setRes?.data) {
        setSettings(setRes.data);
        if (setRes.data.dashboard_layout) {
          const synced = normalizeDashboardLayout(setRes.data.dashboard_layout);
          setDashboardLayout(synced);
          try {
            window.localStorage.setItem('pp_dashboard_layout', JSON.stringify(synced));
          } catch {
            // ignore
          }
        }
      }
      if (precRes?.data) setPrecious(precRes.data);
      if (walletRes?.data) setWalletsOverview(walletRes.data);
      if (savingsRes?.data) setSavingsOverview(savingsRes.data);
      if (cardsRes?.data?.cards) setCreditCards(cardsRes.data.cards);
      if (debtsRes?.summary) setDebtSummary(debtsRes.summary);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi tải dữ liệu tổng quan', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const openLayoutModal = () => {
    setDraftLayout({
      order: [...dashboardLayout.order],
      hidden: [...dashboardLayout.hidden],
    });
    setShowLayoutModal(true);
  };

  const handleSaveDashboardLayout = async () => {
    const clean = normalizeDashboardLayout(draftLayout);
    setSavingLayout(true);
    try {
      setDashboardLayout(clean);
      try {
        window.localStorage.setItem('pp_dashboard_layout', JSON.stringify(clean));
      } catch {
        // ignore
      }
      await api.updateSettings({ dashboard_layout: clean });
      setShowLayoutModal(false);
      notify('Đã lưu bố cục trang Tổng quan (đồng bộ đa thiết bị)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể lưu bố cục trang Tổng quan', 'error');
    } finally {
      setSavingLayout(false);
    }
  };

  const handleDismissConfirm = async (id: number) => {
    try {
      await api.dismissInboundEvent(id);
      notify('Đã ẩn thông báo xác nhận chuyển tiếp Gmail');
      void load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái', 'error');
    }
  };

  const series = useMemo(() => {
    if (data?.daily_series && data.daily_series.length > 0) {
      return data.daily_series;
    }
    return buildFallback7DaySeries(data?.recent_transactions || []);
  }, [data]);

  const chartStats = useMemo(() => {
    let weekCredit = 0;
    let weekDebit = 0;
    let weekCount = 0;
    let maxVal = 0;
    for (const d of series) {
      weekCredit += d.credit;
      weekDebit += d.debit;
      weekCount += d.count;
      maxVal = Math.max(maxVal, d.credit, d.debit);
    }
    return {
      weekCredit,
      weekDebit,
      weekNet: weekCredit - weekDebit,
      weekCount,
      maxVal: Math.max(maxVal, 100_000),
    };
  }, [series]);

  const activeDayItem = useMemo(() => {
    if (!series.length) return null;
    if (selectedDay) {
      const found = series.find((d) => d.date === selectedDay);
      if (found) return found;
    }
    return series[series.length - 1];
  }, [series, selectedDay]);

  const todayNet = (data?.today_credit || 0) - (data?.today_debit || 0);
  const PIE_PERIOD_KEY = 'pp_dashboard_pie_period';
  const PIE_MODE_KEY = 'pp_dashboard_pie_mode';
  const PIE_DIR_KEY = 'pp_dashboard_pie_dir';
  const PIE_LAST_ASSET_KEY = 'pp_dashboard_pie_last_asset';
  const PIE_LAST_FLOW_KEY = 'pp_dashboard_pie_last_flow';
  const VALID_PIE_PERIODS: ReportChartPeriod[] = ['today', '7d', 'month', 'year'];
  const VALID_ASSET_MODES: ReportPieMode[] = ['pie_assets', 'pie_liabilities', 'pie_networth'];
  const VALID_FLOW_MODES: ReportPieMode[] = [
    'pie_inout',
    'pie_debit_cat',
    'pie_credit_cat',
    'pie_debit_tag',
    'pie_credit_tag',
    'pie_bank',
    'pie_wallet',
    'pie_source',
  ];
  const VALID_PIE_MODES: ReportPieMode[] = [...VALID_ASSET_MODES, ...VALID_FLOW_MODES];

  const [piePeriod, setPiePeriod] = useState<ReportChartPeriod>(() => {
    try {
      const saved = window.localStorage.getItem(PIE_PERIOD_KEY) as ReportChartPeriod | null;
      return saved && VALID_PIE_PERIODS.includes(saved) ? saved : 'month';
    } catch {
      return 'month';
    }
  });
  const [pieMode, setPieMode] = useState<ReportPieMode>(() => {
    try {
      const saved = window.localStorage.getItem(PIE_MODE_KEY) as ReportPieMode | null;
      return saved && VALID_PIE_MODES.includes(saved) ? saved : 'pie_inout';
    } catch {
      return 'pie_inout';
    }
  });
  const [pieDirection, setPieDirection] = useState<'all' | 'debit' | 'credit'>(() => {
    try {
      const savedDir = window.localStorage.getItem(PIE_DIR_KEY);
      if (savedDir === 'all' || savedDir === 'debit' || savedDir === 'credit') return savedDir;
      const savedMode = window.localStorage.getItem(PIE_MODE_KEY);
      if (savedMode === 'pie_debit_cat' || savedMode === 'pie_debit_tag') return 'debit';
      if (savedMode === 'pie_credit_cat' || savedMode === 'pie_credit_tag') return 'credit';
      return 'all';
    } catch {
      return 'all';
    }
  });
  const [pieTxs, setPieTxs] = useState<TransactionRecord[]>([]);
  const [pieCategories, setPieCategories] = useState<CategoryRecord[]>([]);
  useEffect(() => { void api.listCategories(true).then((r) => setPieCategories(r.data || [])).catch(() => {}); }, [refreshTrigger]);
  const [pieLoading, setPieLoading] = useState(false);
  const [activeSliceIdx, setActiveSliceIdx] = useState<number | null>(null);

  const selectPiePeriod = useCallback((period: ReportChartPeriod) => {
    setPiePeriod(period);
    try {
      window.localStorage.setItem(PIE_PERIOD_KEY, period);
    } catch {
      // ignore storage quota / privacy mode
    }
  }, []);

  const selectPieDirection = useCallback((dir: 'all' | 'debit' | 'credit') => {
    setPieDirection(dir);
    setActiveSliceIdx(null);
    try {
      window.localStorage.setItem(PIE_DIR_KEY, dir);
    } catch {
      // ignore
    }
  }, []);

  const selectPieMode = useCallback((mode: ReportPieMode) => {
    setPieMode(mode);
    setActiveSliceIdx(null);
    try {
      window.localStorage.setItem(PIE_MODE_KEY, mode);
      if (isPortfolioPieMode(mode)) {
        window.localStorage.setItem(PIE_LAST_ASSET_KEY, mode);
      } else {
        window.localStorage.setItem(PIE_LAST_FLOW_KEY, mode);
      }
    } catch {
      // ignore storage quota / privacy mode
    }
  }, []);

  const switchPieGroup = useCallback(
    (group: 'portfolio' | 'cashflow') => {
      if (group === 'portfolio') {
        if (isPortfolioPieMode(pieMode)) return;
        let target: ReportPieMode = 'pie_assets';
        try {
          const saved = window.localStorage.getItem(PIE_LAST_ASSET_KEY) as ReportPieMode | null;
          if (saved && VALID_ASSET_MODES.includes(saved)) target = saved;
        } catch {
          // ignore
        }
        selectPieMode(target);
      } else {
        if (!isPortfolioPieMode(pieMode)) return;
        let target: ReportPieMode = 'pie_inout';
        try {
          const saved = window.localStorage.getItem(PIE_LAST_FLOW_KEY) as ReportPieMode | null;
          if (saved && VALID_FLOW_MODES.includes(saved)) target = saved;
        } catch {
          // ignore
        }
        selectPieMode(target);
      }
    },
    [pieMode, selectPieMode],
  );

  useEffect(() => {
    if (isPortfolioPieMode(pieMode)) {
      setPieLoading(false);
      return;
    }
    let cancelled = false;
    const today = vnIsoDateOffset(0);
    const dateFrom =
      piePeriod === 'today'
        ? today
        : piePeriod === '7d'
          ? vnIsoDateOffset(-6)
          : piePeriod === 'year'
            ? `${today.slice(0, 4)}-01-01`
            : `${today.slice(0, 8)}01`;
    setPieLoading(true);
    setActiveSliceIdx(null);
    void api
      .listTransactions({ page: 1, limit: piePeriod === 'year' ? 500 : 200, date_from: dateFrom, date_to: today })
      .then((res) => {
        if (!cancelled) setPieTxs(res.data || []);
      })
      .catch(() => {
        if (!cancelled) setPieTxs([]);
      })
      .finally(() => {
        if (!cancelled) setPieLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [piePeriod, pieMode, refreshTrigger]);

  const walletLookup = useMemo(() => {
    const map = new Map<number, { name: string; color?: string }>();
    for (const item of walletsOverview?.wallets || []) {
      map.set(item.wallet.id, { name: item.wallet.name, color: item.wallet.color });
    }
    return map;
  }, [walletsOverview]);
  const portfolioChartSnapshot = useMemo<PortfolioChartSnapshot>(() => {
    const cardAccKeys = new Set<string>();
    for (const a of accounts) {
      if (a.account_type === 'credit_card') {
        const b = (a.bank_code || '').toUpperCase();
        const n = (a.account_number || '').replace(/\D+/g, '');
        if (n) {
          cardAccKeys.add(`${b}::${n}`);
          if (n.length >= 4) cardAccKeys.add(`${b}::${n.slice(-4)}`);
        }
      }
    }
    const nonCardSummaries = (data?.account_summaries || []).filter((s) => {
      const b = (s.bank_code || '').toUpperCase();
      const n = (s.account_number || '').replace(/\D+/g, '');
      if (!n) return true;
      return !cardAccKeys.has(`${b}::${n}`) && !(n.length >= 4 && cardAccKeys.has(`${b}::${n.slice(-4)}`));
    });
    const bankTotal = nonCardSummaries.reduce(
      (acc, s) => acc + (s.latest_balance !== null && Number.isFinite(s.latest_balance) ? Math.max(0, s.latest_balance) : 0),
      0,
    );
    const bankCount = nonCardSummaries.filter((s) => s.latest_balance !== null && Number.isFinite(s.latest_balance)).length;
    const preciousList = precious?.summaries ? Object.values(precious.summaries) : [];
    const preciousValue = preciousList.reduce((sum, s) => sum + Math.max(0, s.current_value || 0), 0);
    const preciousCount = preciousList.filter((s) => (s.current_value || 0) > 0).length;
    return {
      bankTotal,
      bankCount,
      walletsTotal: Math.max(0, walletsOverview?.summary?.total_balance ?? 0),
      walletsCount: walletsOverview?.summary?.active_count ?? 0,
      savingsPrincipal: Math.max(0, savingsOverview?.summary?.total_principal ?? 0),
      savingsCount: savingsOverview?.summary?.active_count ?? 0,
      preciousValue,
      preciousCount,
      debtLendRemaining: Math.max(0, debtSummary?.total_lend_remaining ?? 0),
      debtLendCount: debtSummary?.open_lend_count ?? 0,
      cardsBilled: creditCards.reduce((sum, c) => sum + Math.max(0, c.billed_amount || 0), 0),
      cardsUnbilled: creditCards.reduce((sum, c) => sum + Math.max(0, c.unbilled_amount || 0), 0),
      cardsDebtTotal: creditCards.reduce((sum, c) => sum + Math.max(0, c.total_debt || 0), 0),
      cardsCount: creditCards.length,
      debtBorrowRemaining: Math.max(0, debtSummary?.total_borrow_remaining ?? 0),
      debtBorrowCount: debtSummary?.open_borrow_count ?? 0,
    };
  }, [accounts, data?.account_summaries, walletsOverview, savingsOverview, precious, debtSummary, creditCards]);

  const pieFlowTotals = useMemo(() => {
    let credit = 0;
    let debit = 0;
    for (const tx of pieTxs) {
      if (tx.exclude_from_report) continue;
      if (tx.transaction_type === 'credit') credit += tx.amount;
      else if (tx.transaction_type === 'debit') debit += tx.amount;
    }
    return { credit, debit, net: credit - debit };
  }, [pieTxs]);

  const pieBreakdown = useMemo(
    () =>
      isPortfolioPieMode(pieMode)
        ? buildPortfolioPieBreakdown(portfolioChartSnapshot, pieMode)
        : buildPieBreakdown(
            pieTxs,
            pieMode,
            6,
            walletLookup,
            new Map(pieCategories.map((c) => [c.id, { name: c.name, color: c.color }])),
            pieDirection,
          ),
    [pieTxs, pieMode, pieDirection, walletLookup, pieCategories, portfolioChartSnapshot],
  );
  const activeSlice =
    activeSliceIdx !== null && pieBreakdown.slices[activeSliceIdx]
      ? pieBreakdown.slices[activeSliceIdx]
      : null;


  const activeHooks = data?.active_webhooks_count ?? 0;

  return (
    <div>
      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h1
              className="panel-title"
              style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '17px', margin: 0, minWidth: 0 }}
            >
              <LayoutDashboard size={17} style={{ flexShrink: 0, color: 'var(--brand-ink)' }} aria-hidden="true" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>Tổng quan dòng tiền</span>
            </h1>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '0 10px', flexShrink: 0 }}
              onClick={openLayoutModal}
              title="Ẩn/hiện và sắp xếp các mục trên trang Tổng quan"
            >
              <SlidersHorizontal size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>Tuỳ chỉnh</span>
            </button>
          </div>

          <p className="panel-subtitle" style={{ margin: 0 }}>
            Thu chi trong ngày, tài khoản ngân hàng, ví tiền, thẻ tín dụng, sổ tiết kiệm và công nợ.
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: !loading && accounts.length === 0 ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            {!loading && accounts.length === 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ padding: '0 8px', whiteSpace: 'nowrap' }}
                onClick={() => onNavigate('accounts')}
              >
                <Landmark size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>Thêm tài khoản</span>
              </button>
            )}
            {isModuleEnabled(enabledModules, 'orders') && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '0 8px', whiteSpace: 'nowrap' }}
                onClick={() => onNavigate('orders')}
              >
                <Link2 size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>Link thu tiền</span>
              </button>
            )}
            {isModuleEnabled(enabledModules, 'billing') && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '0 8px', whiteSpace: 'nowrap' }}
                onClick={() => onNavigate('billing')}
              >
                <Printer size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>In hoá đơn</span>
              </button>
            )}
            {isModuleEnabled(enabledModules, 'qrdisplay') && (
              <button
                type="button"
                className={`btn btn-sm${accounts.length > 0 ? ' btn-primary' : ''}`}
                style={{ padding: '0 8px', whiteSpace: 'nowrap' }}
                onClick={() => onNavigate('qrdisplay')}
              >
                <Monitor size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>QR tại quầy</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Gmail Auto-Forward Confirmation Banner */}
      {data?.pending_confirmations.map((ev) => {
        let meta: { confirmationCode?: string; confirmationLink?: string; requestedBy?: string } = {};
        try {
          meta = JSON.parse(ev.payload_json || '{}');
        } catch {
          // ignore malformed payload
        }
        return (
          <div key={ev.id} className="notice notice-warning">
            <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
              <MailCheck size={20} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, fontSize: '14px' }}>
                  Cần xác nhận chuyển tiếp Gmail tự động
                  {meta.requestedBy ? ` từ ${meta.requestedBy}` : ''}
                </div>
                <div style={{ fontSize: '13px', marginTop: 5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {meta.confirmationCode && (
                    <>
                      <span>Mã xác nhận Gmail:</span>
                      <CopyChip value={meta.confirmationCode} label="mã xác nhận Gmail" />
                    </>
                  )}
                  {isTrustedGoogleConfirmUrl(meta.confirmationLink) && (
                    <a
                      href={meta.confirmationLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <span>Bấm mở link xác nhận Google</span>
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => void handleDismissConfirm(ev.id)}>
              <Check size={14} aria-hidden="true" />
              <span>Đã xác nhận xong</span>
            </button>
          </div>
        );
      })}

      {(() => {
        const hiddenSet = new Set<DashboardWidgetId>(dashboardLayout.hidden);
        const visibleIds = dashboardLayout.order.filter((id) => !hiddenSet.has(id));
        if (visibleIds.length === 0) {
          return (
            <section className="panel" style={{ marginBottom: 20 }}>
              <div className="panel-body" style={{ textAlign: 'center', padding: '28px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                <div style={{ fontWeight: 700, fontSize: '15px' }}>Tất cả các mục trên trang Tổng quan đang được ẩn</div>
                <div style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                  Bấm nút bên dưới để bật lại hoặc sắp xếp các hạng mục bạn muốn theo dõi.
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={openLayoutModal}>
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>Mở tuỳ chỉnh bố cục</span>
                </button>
              </div>
            </section>
          );
        }
        const creditCardAccKeys = new Set<string>();
        const addCardKey = (bankCode?: string, accNum?: string) => {
          const b = (bankCode || '').toUpperCase();
          const n = (accNum || '').trim();
          if (!n) return;
          creditCardAccKeys.add(`${b}::${n}`);
          if (n.length >= 4) creditCardAccKeys.add(`${b}::${n.slice(-4)}`);
        };
        for (const a of accounts) {
          if (a.account_type === 'credit_card') addCardKey(a.bank_code, a.account_number);
        }
        for (const c of creditCards) {
          addCardKey(c.card.bank_code, c.card.account_number);
        }
        const isCreditCardSummary = (s: { bank_code?: string; account_number?: string }) => {
          const b = (s.bank_code || '').toUpperCase();
          const n = (s.account_number || '').trim();
          if (!n) return false;
          return creditCardAccKeys.has(`${b}::${n}`) || (n.length >= 4 && creditCardAccKeys.has(`${b}::${n.slice(-4)}`));
        };
        const nonCardAccounts = accounts.filter((a) => a.account_type !== 'credit_card');
        const nonCardAccountSummaries = (data?.account_summaries || []).filter((s) => !isCreditCardSummary(s));
        const bankTotalBalance = nonCardAccountSummaries.reduce(
          (acc, s) => acc + (s.latest_balance !== null && Number.isFinite(s.latest_balance) ? s.latest_balance : 0),
          0,
        );
        const bankKnownCount = nonCardAccountSummaries.filter(
          (s) => s.latest_balance !== null && Number.isFinite(s.latest_balance),
        ).length;
        const walletsTotal = walletsOverview?.summary?.total_balance ?? 0;
        const walletsActiveCount = walletsOverview?.summary?.active_count ?? 0;
        const savingsPrincipal = savingsOverview?.summary?.total_principal ?? 0;
        const savingsExpectedInterest = savingsOverview?.summary?.total_expected_interest ?? 0;
        const savingsActiveCount = savingsOverview?.summary?.active_count ?? 0;
        const cardsDebtTotal = creditCards.reduce((sum, c) => sum + (c.total_debt || 0), 0);
        const cardsDueSoon = creditCards.filter((c) => c.total_debt > 0 && c.days_until_due <= 5).length;
        const debtNet = debtSummary?.net_balance ?? 0;
        const debtLend = debtSummary?.total_lend_remaining ?? 0;
        const debtBorrow = debtSummary?.total_borrow_remaining ?? 0;
        const preciousSummaryList = precious?.summaries ? Object.values(precious.summaries) : [];
        const preciousValue = preciousSummaryList.reduce((sum, s) => sum + (s.current_value || 0), 0);
        const preciousPnl = preciousSummaryList.reduce((sum, s) => sum + (s.pnl_amount || 0), 0);
        const estimatedNetWorth =
          bankTotalBalance + walletsTotal + savingsPrincipal + preciousValue + debtNet - cardsDebtTotal;

        const collapsedSet = new Set<DashboardWidgetId>(collapsedWidgets);
        const allCollapsed = visibleIds.length > 0 && visibleIds.every((id) => collapsedSet.has(id));
        const formatCompact = (n: number): string => {
          const abs = Math.abs(n);
          const sign = n < 0 ? '-' : '';
          if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')} tỷ`;
          if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')} tr`;
          if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
          return `${sign}${abs} đ`;
        };
        const collapsedSummaryMap: Partial<Record<DashboardWidgetId, { text: string; tone?: 'credit' | 'debit' | 'brand' }>> = {
          portfolio: {
            text: `${estimatedNetWorth < 0 ? '-' : ''}${formatCompact(Math.abs(estimatedNetWorth))}`,
            tone: estimatedNetWorth >= 0 ? 'brand' : 'debit',
          },
          metrics: {
            text: `${todayNet >= 0 ? '+' : ''}${formatCompact(todayNet)}`,
            tone: todayNet > 0 ? 'credit' : todayNet < 0 ? 'debit' : undefined,
          },
          accounts: bankKnownCount > 0 ? { text: formatCompact(bankTotalBalance), tone: 'brand' } : undefined,
          credit_cards: cardsDebtTotal > 0 ? { text: `-${formatCompact(cardsDebtTotal)}`, tone: 'debit' } : { text: '0 đ' },
          wallets: { text: formatCompact(walletsTotal), tone: walletsTotal > 0 ? 'credit' : undefined },
          savings: savingsPrincipal > 0 ? { text: formatCompact(savingsPrincipal), tone: 'brand' } : undefined,
          precious: preciousValue > 0 ? { text: formatCompact(preciousValue), tone: 'brand' } : undefined,
          recent_tx: data?.recent_transactions?.length ? { text: `${data.recent_transactions.length} GD` } : undefined,
        };
        const renderSectionToggle = (
          id: DashboardWidgetId,
          label: React.ReactNode,
          icon?: React.ReactNode,
        ) => {
          const isCollapsed = collapsedSet.has(id);
          const summary = isCollapsed ? collapsedSummaryMap[id] : undefined;
          return (
            <button
              type="button"
              className="dash-section-toggle"
              aria-expanded={!isCollapsed}
              onClick={() => toggleWidgetCollapsed(id)}
              title={isCollapsed ? 'Bấm để mở rộng mục này' : 'Bấm để thu gọn mục này'}
            >
              <span className="dash-chevron-box" aria-hidden="true">
                {isCollapsed ? (
                  <ChevronRight size={14} className="dash-section-toggle-chevron" />
                ) : (
                  <ChevronDown size={14} className="dash-section-toggle-chevron" />
                )}
              </span>
              {icon}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {label}
              </span>
              {summary && (
                <span className={`dash-section-summary${summary.tone ? ` is-${summary.tone}` : ''}`}>
                  {summary.text}
                </span>
              )}
            </button>
          );
        };

        const widgetNodes: Record<DashboardWidgetId, React.ReactNode> = {
          metrics: (
      <section style={{ marginBottom: 18 }} aria-label="Tổng hợp thu chi hôm nay">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: collapsedSet.has('metrics') ? 0 : 10,
          }}
        >
          {renderSectionToggle(
            'metrics',
            'Tổng hợp thu chi hôm nay',
            <TrendingUp size={15} style={{ color: 'var(--brand-ink)', flexShrink: 0 }} aria-hidden="true" />,
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
            onClick={() => onNavigate('transactions')}
          >
            <span>Sổ GD</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
        {!collapsedSet.has('metrics') && (
      <div className="metric-strip" style={{ marginBottom: 0 }}>
        <div className="metric-cell">
          <div className="metric-label">
            <span>Tiền vào hôm nay</span>
            <ArrowDownLeft size={15} style={{ color: 'var(--emerald-ink)' }} aria-hidden="true" />
          </div>
          <div className="metric-value amount-credit">
            {loading && !data ? (
              <div className="skeleton" style={{ height: 28, width: 136 }} />
            ) : (
              `+${formatVND(data?.today_credit || 0)}`
            )}
          </div>
          <div className="metric-foot">
            <span className="mono">{data?.today_count ?? 0}</span> giao dịch trong hôm nay
          </div>
        </div>

        <div className="metric-cell">
          <div className="metric-label">
            <span>Tiền ra hôm nay</span>
            <ArrowUpRight size={15} style={{ color: 'var(--danger)' }} aria-hidden="true" />
          </div>
          <div
            className="metric-value"
            style={{ color: (data?.today_debit || 0) > 0 ? 'var(--danger)' : 'var(--ink-primary)' }}
          >
            {loading && !data ? (
              <div className="skeleton" style={{ height: 28, width: 120 }} />
            ) : (
              `-${formatVND(data?.today_debit || 0)}`
            )}
          </div>
          <div className="metric-foot">Tổng các khoản chuyển đi / thanh toán</div>
        </div>

        <div className="metric-cell">
          <div className="metric-label">
            <span>Chênh lệch hôm nay</span>
            <TrendingUp size={15} style={{ color: todayNet >= 0 ? 'var(--emerald-ink)' : 'var(--danger)' }} aria-hidden="true" />
          </div>
          <div
            className="metric-value tabular"
            style={{ color: todayNet >= 0 ? 'var(--emerald-ink)' : 'var(--danger)' }}
          >
            {loading && !data ? (
              <div className="skeleton" style={{ height: 28, width: 120 }} />
            ) : (
              `${todayNet >= 0 ? '+' : ''}${formatVND(todayNet)}`
            )}
          </div>
          <div className="metric-foot">
            Tổng sổ tích luỹ: <strong className="mono">{(data?.total_count ?? 0).toLocaleString('vi-VN')}</strong> GD
          </div>
        </div>

        <div className="metric-cell">
          <div className="metric-label">
            <span>Báo đơn tự động</span>
            <Bell size={15} style={{ color: activeHooks > 0 ? 'var(--brand)' : 'var(--ink-muted)' }} aria-hidden="true" />
          </div>
          <div className="metric-value tabular">
            {loading && !data ? (
              <div className="skeleton" style={{ height: 28, width: 84 }} />
            ) : activeHooks > 0 ? (
              `${data?.webhook_success_rate ?? 100}%`
            ) : (
              'Chưa bật'
            )}
          </div>
          <div className="metric-foot">
            {activeHooks > 0 ? (
              <span>
                <strong className="mono">{activeHooks}</strong> kênh bật ·{' '}
                <span className="mono">{data?.webhook_failed_count ?? 0}</span> lỗi
              </span>
            ) : (
              <button type="button" className="link-btn" onClick={() => onNavigate('webhooks')}>
                <span>Thêm nơi nhận báo đơn</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
        )}
      </section>
          ),
          portfolio: (
      <section style={{ marginBottom: 20 }} aria-label="Tổng quan các hạng mục tài chính">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: collapsedSet.has('portfolio') ? 0 : 10,
          }}
        >
          {renderSectionToggle(
            'portfolio',
            'Tài sản & Công nợ',
            <Wallet size={15} style={{ color: 'var(--brand-ink)', flexShrink: 0 }} aria-hidden="true" />,
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
            onClick={() => onNavigate('finance')}
          >
            <span>Quản lý</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
        {!collapsedSet.has('portfolio') && (
        <div className="panel">
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <span style={{ color: 'var(--ink-muted)' }}>Tài sản ròng ước tính</span>
            <strong
              className="mono"
              style={{ fontSize: 15, color: estimatedNetWorth >= 0 ? 'var(--brand-ink)' : 'var(--danger)' }}
            >
              {estimatedNetWorth >= 0 ? '' : '-'}
              {formatVND(Math.abs(estimatedNetWorth))}
            </strong>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(158px, 1fr))',
              gap: 10,
            }}
          >
            <button
              type="button"
              onClick={() => onNavigate('accounts')}
              className="flat-well"
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div className="metric-label">
                <span>Tài khoản NH</span>
                <Landmark size={14} style={{ color: 'var(--brand)' }} aria-hidden="true" />
              </div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, color: 'var(--brand-ink)' }}>
                {bankKnownCount > 0 ? formatVND(bankTotalBalance) : '—'}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                {nonCardAccounts.length} tài khoản · {bankKnownCount} có số dư
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('wallets')}
              className="flat-well"
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div className="metric-label">
                <span>Ví tiền &amp; Ví ĐT</span>
                <Wallet size={14} style={{ color: 'var(--emerald-ink)' }} aria-hidden="true" />
              </div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, color: 'var(--emerald-ink)' }}>
                {formatVND(walletsTotal)}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                {walletsActiveCount} ví đang dùng
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('savings')}
              className="flat-well"
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div className="metric-label">
                <span>Sổ tiết kiệm</span>
                <PiggyBank size={14} style={{ color: 'var(--brand)' }} aria-hidden="true" />
              </div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-primary)' }}>
                {formatVND(savingsPrincipal)}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                {savingsActiveCount} sổ · lãi +{formatVND(savingsExpectedInterest)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('credit-cards')}
              className="flat-well"
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div className="metric-label">
                <span>Thẻ tín dụng</span>
                <CreditCard size={14} style={{ color: cardsDebtTotal > 0 ? 'var(--danger)' : 'var(--ink-secondary)' }} aria-hidden="true" />
              </div>
              <div
                className="mono"
                style={{ fontSize: 16, fontWeight: 700, color: cardsDebtTotal > 0 ? 'var(--danger)' : 'var(--ink-primary)' }}
              >
                {formatVND(cardsDebtTotal)}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                {creditCards.length} thẻ{cardsDueSoon > 0 ? ` · ${cardsDueSoon} sắp hạn` : ''}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('debts')}
              className="flat-well"
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div className="metric-label">
                <span>Vay / Nợ ròng</span>
                <HandCoins size={14} style={{ color: debtNet >= 0 ? 'var(--emerald-ink)' : 'var(--danger)' }} aria-hidden="true" />
              </div>
              <div
                className="mono"
                style={{ fontSize: 16, fontWeight: 700, color: debtNet >= 0 ? 'var(--emerald-ink)' : 'var(--danger)' }}
              >
                {debtNet >= 0 ? '+' : ''}
                {formatVND(debtNet)}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                Thu {formatVND(debtLend)} · Trả {formatVND(debtBorrow)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('precious')}
              className="flat-well"
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div className="metric-label">
                <span>Vàng / Bạc / NT</span>
                <Coins size={14} style={{ color: 'var(--warning)' }} aria-hidden="true" />
              </div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-primary)' }}>
                {formatVND(preciousValue)}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: preciousPnl > 0 ? 'var(--emerald-ink)' : preciousPnl < 0 ? 'var(--danger)' : 'var(--ink-muted)',
                }}
              >
                {preciousValue > 0 ? `Lời/lỗ: ${preciousPnl >= 0 ? '+' : ''}${formatVND(preciousPnl)}` : 'Chưa có danh mục'}
              </div>
            </button>
          </div>
        </div>
        </div>
        )}
      </section>
          ),
          accounts: (
            <>
              {/* Per-Account Balance & Cashflow Summary (SePay style) */}
      {nonCardAccountSummaries.length > 0 && (
        <section style={{ marginBottom: 20 }} aria-label="Số dư theo tài khoản ngân hàng">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginBottom: collapsedSet.has('accounts') ? 0 : 10,
            }}
          >
            {renderSectionToggle(
              'accounts',
              `Tài khoản ngân hàng (${nonCardAccountSummaries.length})`,
              <Landmark size={15} style={{ color: 'var(--brand)', flexShrink: 0 }} aria-hidden="true" />,
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
              onClick={() => onNavigate('accounts')}
            >
              <span>Quản lý</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
          {!collapsedSet.has('accounts') && (
          <div className="account-summary-grid">
            {nonCardAccountSummaries.map((acc) => (
              <div key={`${acc.bank_code}-${acc.account_number}`} className="account-summary-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <BankBadge code={acc.bank_code} name={acc.bank_name} />
                  <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                    {acc.account_number}
                  </span>
                </div>
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>Số dư gần nhất</div>
                  <div className="mono" style={{ fontSize: '18px', fontWeight: 800, marginTop: 2 }}>
                    {acc.latest_balance !== null ? formatVND(acc.latest_balance) : 'Chưa có dữ liệu'}
                  </div>
                </div>
                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 8,
                    borderTop: '1px dashed var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                  }}
                >
                  <span className="amount-credit mono">+{formatVND(acc.today_credit)}</span>
                  {acc.today_debit > 0 ? (
                    <span className="amount-debit mono">-{formatVND(acc.today_debit)}</span>
                  ) : (
                    <span style={{ color: 'var(--ink-muted)' }}>{acc.today_count} GD hôm nay</span>
                  )}
                </div>
              </div>
            ))}
          </div>
          )}
        </section>
      )}
            </>
          ),
          wallets: (() => {
            const activeWallets = (walletsOverview?.wallets || []).filter((w) => !w.wallet.is_archived);
            return (
              <section style={{ marginBottom: 20 }} aria-label="Chi tiết Ví tiền và Ví điện tử">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: collapsedSet.has('wallets') ? 0 : 10,
                  }}
                >
                  {renderSectionToggle(
                    'wallets',
                    `Ví tiền & Ví điện tử (${activeWallets.length})`,
                    <Wallet size={15} style={{ color: 'var(--emerald-ink)', flexShrink: 0 }} aria-hidden="true" />,
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
                    onClick={() => onNavigate('wallets')}
                  >
                    <span>Quản lý</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                </div>
                {!collapsedSet.has('wallets') && (activeWallets.length === 0 ? (
                  <div className="panel" style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                      Chưa có ví tiền mặt hoặc ví điện tử (MoMo, ZaloPay...).
                    </span>
                    <button type="button" className="btn btn-sm" onClick={() => onNavigate('wallets')}>
                      <span>+ Tạo ví ngay</span>
                    </button>
                  </div>
                ) : (
                  <div className="account-summary-grid">
                    {activeWallets.map((item) => {
                      const w = item.wallet;
                      return (
                        <div
                          key={w.id}
                          className="account-summary-card"
                          style={{ cursor: 'pointer' }}
                          onClick={() => onNavigate('wallets')}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13.5, minWidth: 0 }}>
                              <span style={{ width: 9, height: 9, borderRadius: '50%', background: w.color || 'var(--brand)', flexShrink: 0 }} />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{w.name}</span>
                            </span>
                            <span className="badge badge-neutral mono" style={{ fontSize: 11 }}>{w.provider_code}</span>
                          </div>
                          <div style={{ marginTop: 10 }}>
                            <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>Số dư hiện tại</div>
                            <div className="mono" style={{ fontSize: '18px', fontWeight: 800, marginTop: 2, color: 'var(--brand-ink)' }}>
                              {formatVND(item.current_balance)}
                            </div>
                          </div>
                          <div
                            style={{
                              marginTop: 10,
                              paddingTop: 8,
                              borderTop: '1px dashed var(--border-subtle)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '12px',
                            }}
                          >
                            <span className="amount-credit mono">+{formatVND(item.total_in)}</span>
                            {item.total_out > 0 ? (
                              <span className="amount-debit mono">-{formatVND(item.total_out)}</span>
                            ) : (
                              <span style={{ color: 'var(--ink-muted)' }}>{item.tx_count} GD</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </section>
            );
          })(),
          credit_cards: (
            <section style={{ marginBottom: 20 }} aria-label="Chi tiết Thẻ tín dụng">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: collapsedSet.has('credit_cards') ? 0 : 10,
                }}
              >
                {renderSectionToggle(
                  'credit_cards',
                  `Thẻ tín dụng (${creditCards.length})`,
                  <CreditCard size={15} style={{ color: 'var(--danger)', flexShrink: 0 }} aria-hidden="true" />,
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
                  onClick={() => onNavigate('credit-cards')}
                >
                  <span>Quản lý</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
              </div>
              {!collapsedSet.has('credit_cards') && (creditCards.length === 0 ? (
                <div className="panel" style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                    Chưa có thẻ tín dụng nào được theo dõi.
                  </span>
                  <button type="button" className="btn btn-sm" onClick={() => onNavigate('credit-cards')}>
                    <span>+ Thêm thẻ tín dụng</span>
                  </button>
                </div>
              ) : (
                <div className="account-summary-grid">
                  {creditCards.map((c) => {
                    const last4 = c.card.account_number.slice(-4);
                    const pct = Math.min(100, Math.max(0, Math.round(c.utilization_pct || 0)));
                    return (
                      <div
                        key={c.card.id}
                        className="account-summary-card"
                        style={{ cursor: 'pointer' }}
                        onClick={() => onNavigate('credit-cards')}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <BankBadge code={c.card.bank_code} name={c.card.bank_name} />
                          <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>*{last4}</span>
                        </div>
                        <div style={{ marginTop: 10 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                            <span>Dư nợ hiện tại</span>
                            {c.credit_limit > 0 && <span className="mono">{pct}% / {formatVND(c.credit_limit)}</span>}
                          </div>
                          <div
                            className="mono"
                            style={{
                              fontSize: '18px',
                              fontWeight: 800,
                              marginTop: 2,
                              color: c.total_debt > 0 ? 'var(--danger)' : 'var(--ink-primary)',
                            }}
                          >
                            {formatVND(c.total_debt)}
                          </div>
                          {c.credit_limit > 0 && (
                            <div style={{ height: 5, borderRadius: 99, background: 'var(--bg-well)', overflow: 'hidden', marginTop: 6 }}>
                              <div
                                style={{
                                  height: '100%',
                                  width: `${pct}%`,
                                  background: pct >= 80 ? 'var(--danger)' : pct >= 50 ? 'var(--warning)' : 'var(--brand)',
                                  borderRadius: 99,
                                }}
                              />
                            </div>
                          )}
                        </div>
                        <div
                          style={{
                            marginTop: 10,
                            paddingTop: 8,
                            borderTop: '1px dashed var(--border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '12px',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          <span>Đã chốt: <strong className="mono" style={{ color: 'var(--ink-primary)' }}>{formatVND(c.billed_amount)}</strong></span>
                          <span>Hạn: <strong className="mono">{c.due_date ? c.due_date.slice(5).split('-').reverse().join('/') : '—'}</strong></span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </section>
          ),
          savings: (() => {
            const activeBooks = (savingsOverview?.items || []).filter((s) => s.book.status === 'active');
            return (
              <section style={{ marginBottom: 20 }} aria-label="Chi tiết Sổ tiết kiệm">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: collapsedSet.has('savings') ? 0 : 10,
                  }}
                >
                  {renderSectionToggle(
                    'savings',
                    `Sổ tiết kiệm (${activeBooks.length})`,
                    <PiggyBank size={15} style={{ color: 'var(--brand)', flexShrink: 0 }} aria-hidden="true" />,
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
                    onClick={() => onNavigate('savings')}
                  >
                    <span>Quản lý</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                </div>
                {!collapsedSet.has('savings') && (activeBooks.length === 0 ? (
                  <div className="panel" style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                      Chưa có sổ tiết kiệm nào đang gửi.
                    </span>
                    <button type="button" className="btn btn-sm" onClick={() => onNavigate('savings')}>
                      <span>+ Mở sổ tiết kiệm</span>
                    </button>
                  </div>
                ) : (
                  <div className="account-summary-grid">
                    {activeBooks.map((item) => {
                      const b = item.book;
                      return (
                        <div
                          key={b.id}
                          className="account-summary-card"
                          style={{ cursor: 'pointer' }}
                          onClick={() => onNavigate('savings')}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <BankBadge code={b.bank_code} name={b.bank_name} />
                            <span className="badge badge-brand mono" style={{ fontSize: 11 }}>
                              {b.interest_rate_pct}%/năm
                            </span>
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 600, marginTop: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {b.book_name}
                          </div>
                          <div style={{ marginTop: 4 }}>
                            <div className="mono" style={{ fontSize: '18px', fontWeight: 800, color: 'var(--brand-ink)' }}>
                              {formatVND(b.principal)}
                            </div>
                          </div>
                          <div
                            style={{
                              marginTop: 10,
                              paddingTop: 8,
                              borderTop: '1px dashed var(--border-subtle)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '12px',
                            }}
                          >
                            <span className="amount-credit mono">+{formatVND(item.expected_interest)}</span>
                            <span style={{ color: item.is_due_soon || item.is_matured ? 'var(--warning)' : 'var(--ink-muted)', fontWeight: item.is_due_soon || item.is_matured ? 600 : 400 }}>
                              {b.term_months > 0 && b.maturity_date
                                ? `ĐH: ${b.maturity_date.slice(5).split('-').reverse().join('/')}`
                                : 'Không kỳ hạn'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </section>
            );
          })(),
          cashflow_7d: (
      <section style={{ marginBottom: 20 }} aria-label="Biểu đồ thu chi 7 ngày qua">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: collapsedSet.has('cashflow_7d') ? 0 : 10,
          }}
        >
          {renderSectionToggle('cashflow_7d', 'Biểu đồ thu chi 7 ngày qua')}
        </div>

        {!collapsedSet.has('cashflow_7d') && (
        <div className="panel">
          <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
            <p className="panel-sub" style={{ margin: 0 }}>
              {activeDayItem ? (
                <>
                  Ngày{' '}
                  <strong className="mono">
                    {activeDayItem.date.split('-').reverse().join('/')}
                  </strong>
                  :{' '}
                  <span className="amount-credit">+{formatVND(activeDayItem.credit)}</span> ·{' '}
                  <span style={{ color: 'var(--danger)', fontWeight: 600 }} className="mono">
                    -{formatVND(activeDayItem.debit)}
                  </span>{' '}
                  ({activeDayItem.count} GD)
                </>
              ) : (
                'Chạm vào từng ngày để xem tổng thu và tổng chi'
              )}
            </p>
            <div className="cashflow-header-stats">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="legend-dot" style={{ background: 'var(--emerald)' }} />
                <span>
                  Thu 7 ngày: <strong className="amount-credit">+{formatVND(chartStats.weekCredit)}</strong>
                </span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="legend-dot" style={{ background: 'var(--danger)' }} />
                <span>
                  Chi 7 ngày: <strong className="mono" style={{ color: 'var(--danger)' }}>-{formatVND(chartStats.weekDebit)}</strong>
                </span>
              </span>
            </div>
          </div>
        <div className="panel-body">
          {loading && !data ? (
            <div className="skeleton" style={{ height: 196, width: '100%' }} />
          ) : (
            <>
              <div className="cashflow-svg-wrap">
                <svg
                  className="cashflow-svg"
                  viewBox="0 0 700 184"
                  role="img"
                  aria-label="Biểu đồ thu chi trong 7 ngày gần nhất"
                >
                  <defs>
                    <linearGradient id="cf-credit-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--emerald)" stopOpacity="1" />
                      <stop offset="100%" stopColor="var(--emerald)" stopOpacity="0.68" />
                    </linearGradient>
                    <linearGradient id="cf-debit-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--danger)" stopOpacity="0.95" />
                      <stop offset="100%" stopColor="var(--danger)" stopOpacity="0.65" />
                    </linearGradient>
                  </defs>
                  <line x1="64" y1="20" x2="684" y2="20" stroke="var(--border-subtle)" strokeDasharray="3 4" />
                  <line x1="64" y1="84" x2="684" y2="84" stroke="var(--border-subtle)" strokeDasharray="3 4" />
                  <line x1="64" y1="148" x2="684" y2="148" stroke="var(--border-subtle)" strokeWidth="1.5" />

                  <text x="56" y="24" textAnchor="end" fill="var(--ink-muted)" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
                    {compactVndLabel(chartStats.maxVal)}
                  </text>
                  <text x="56" y="88" textAnchor="end" fill="var(--ink-muted)" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
                    {compactVndLabel(Math.round(chartStats.maxVal / 2))}
                  </text>
                  <text x="56" y="152" textAnchor="end" fill="var(--ink-muted)" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
                    0 ₫
                  </text>

                  {series.map((day, idx) => {
                    const colWidth = 620 / Math.max(series.length, 7);
                    const centerX = 64 + colWidth * idx + colWidth / 2;
                    const maxBarHeight = 124;
                    const creditH =
                      day.credit > 0
                        ? Math.max(6, Math.round((day.credit / chartStats.maxVal) * maxBarHeight))
                        : 2;
                    const debitH =
                      day.debit > 0
                        ? Math.max(6, Math.round((day.debit / chartStats.maxVal) * maxBarHeight))
                        : 2;
                    const isSelected = activeDayItem?.date === day.date;
                    const shortDate = `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`;

                    return (
                      <g
                        key={day.date}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedDay(day.date)}
                      >
                        <title>
                          {`${day.date.split('-').reverse().join('/')}: Thu +${formatVND(day.credit)} | Chi -${formatVND(day.debit)} (${day.count} GD)`}
                        </title>

                        {isSelected && (
                          <rect
                            x={centerX - 30}
                            y={10}
                            width={60}
                            height={166}
                            rx={10}
                            fill="var(--brand-soft)"
                          />
                        )}

                        <rect
                          x={centerX - 18}
                          y={148 - creditH}
                          width={16}
                          height={creditH}
                          rx={4}
                          fill={day.credit > 0 ? 'url(#cf-credit-grad)' : 'var(--border-subtle)'}
                          opacity={day.credit > 0 ? 1 : 0.7}
                        />

                        <rect
                          x={centerX + 2}
                          y={148 - debitH}
                          width={16}
                          height={debitH}
                          rx={4}
                          fill={day.debit > 0 ? 'url(#cf-debit-grad)' : 'var(--border-subtle)'}
                          opacity={day.debit > 0 ? 1 : 0.7}
                        />

                        <text
                          x={centerX}
                          y="168"
                          textAnchor="middle"
                          fill={isSelected ? 'var(--brand-ink)' : 'var(--ink-secondary)'}
                          fontWeight={isSelected ? '700' : '500'}
                          fontSize="11.5"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {shortDate}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <div className="cashflow-day-strip" role="list" aria-label="Số lượng giao dịch theo từng ngày">
                {series.map((day) => {
                  const isSelected = activeDayItem?.date === day.date;
                  const shortDate = `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      className={`cashflow-day-pill${isSelected ? ' is-selected' : ''}`}
                      onClick={() => setSelectedDay(day.date)}
                    >
                      <div className="cashflow-day-date">{shortDate}</div>
                      <div className="cashflow-day-count">{day.count} GD</div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
        </div>
        )}
      </section>
          ),
          pie_breakdown: (
      <section style={{ marginBottom: 20 }} aria-label="Biểu đồ cơ cấu thu chi">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: collapsedSet.has('pie_breakdown') ? 0 : 10,
          }}
        >
          {renderSectionToggle('pie_breakdown', 'Biểu đồ cơ cấu tài chính')}
        </div>

        {!collapsedSet.has('pie_breakdown') && (
        <div className="panel">
          <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
            <div className="pie-filter-row">
              <div className="segmented" role="tablist" aria-label="Nhóm cơ cấu tài chính">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isPortfolioPieMode(pieMode)}
                  className={!isPortfolioPieMode(pieMode) ? 'is-active' : ''}
                  onClick={() => switchPieGroup('cashflow')}
                >
                  Dòng tiền
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isPortfolioPieMode(pieMode)}
                  className={isPortfolioPieMode(pieMode) ? 'is-active' : ''}
                  onClick={() => switchPieGroup('portfolio')}
                >
                  Tài sản &amp; Nợ
                </button>
              </div>
              {isPortfolioPieMode(pieMode) ? (
                <span className="badge badge-info">Hiện tại</span>
              ) : (
                <select
                  className="input pie-period-select"
                  aria-label="Khoảng thời gian biểu đồ tròn"
                  value={piePeriod}
                  onChange={(e) => selectPiePeriod(e.target.value as 'today' | '7d' | 'month' | 'year')}
                >
                  <option value="today">Hôm nay</option>
                  <option value="7d">7 ngày</option>
                  <option value="month">Tháng này</option>
                  <option value="year">Năm nay</option>
                </select>
              )}
            </div>
            {!isPortfolioPieMode(pieMode) && (
              <div className="pie-dir-grid" role="tablist" aria-label="Lọc chiều dòng tiền">
                <button
                  type="button"
                  role="tab"
                  aria-selected={pieDirection === 'all'}
                  className={`pie-dir-card is-all${pieDirection === 'all' ? ' is-active' : ''}`}
                  onClick={() => selectPieDirection('all')}
                >
                  <span className="pie-dir-label">Thu / Chi</span>
                  <span
                    className="pie-dir-value"
                    style={{
                      color:
                        pieFlowTotals.net > 0
                          ? 'var(--emerald-ink)'
                          : pieFlowTotals.net < 0
                            ? 'var(--danger)'
                            : 'var(--ink-primary)',
                    }}
                  >
                    {pieFlowTotals.net >= 0 ? '+' : ''}
                    {formatCompact(pieFlowTotals.net)}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={pieDirection === 'debit'}
                  className={`pie-dir-card is-debit${pieDirection === 'debit' ? ' is-active' : ''}`}
                  onClick={() => selectPieDirection('debit')}
                >
                  <span className="pie-dir-label">Chi</span>
                  <span className="pie-dir-value" style={{ color: 'var(--danger)' }}>
                    -{formatCompact(pieFlowTotals.debit)}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={pieDirection === 'credit'}
                  className={`pie-dir-card is-credit${pieDirection === 'credit' ? ' is-active' : ''}`}
                  onClick={() => selectPieDirection('credit')}
                >
                  <span className="pie-dir-label">Thu</span>
                  <span className="pie-dir-value" style={{ color: 'var(--emerald-ink)' }}>
                    +{formatCompact(pieFlowTotals.credit)}
                  </span>
                </button>
              </div>
            )}
            <div className="pie-chip-scroll" role="tablist" aria-label="Góc nhìn biểu đồ tròn">
              {(isPortfolioPieMode(pieMode)
                ? ([
                    ['pie_assets', 'Cơ cấu tài sản'],
                    ['pie_liabilities', 'Công nợ'],
                    ['pie_networth', 'TS vs Nợ'],
                  ] as const)
                : ([
                    ['pie_inout', 'Tất cả'],
                    [pieDirection === 'credit' ? 'pie_credit_cat' : 'pie_debit_cat', 'Danh mục'],
                    [pieDirection === 'credit' ? 'pie_credit_tag' : 'pie_debit_tag', 'Thẻ'],
                    ['pie_bank', 'Ngân hàng'],
                    ['pie_wallet', 'Ví'],
                    ['pie_source', 'Nguồn'],
                  ] as const)
              ).map(([m, label]) => {
                const isActive =
                  pieMode === m ||
                  (label === 'Danh mục' && (pieMode === 'pie_debit_cat' || pieMode === 'pie_credit_cat')) ||
                  (label === 'Thẻ' && (pieMode === 'pie_debit_tag' || pieMode === 'pie_credit_tag'));
                return (
                  <button
                    key={label}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`filter-chip${isActive ? ' is-active' : ''}`}
                    onClick={() => selectPieMode(m)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!isPortfolioPieMode(pieMode) && pieBreakdown.excludedCount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <span className="badge badge-warning" title="Các giao dịch này đã bật Ẩn khỏi báo cáo">
                Đã ẩn {pieBreakdown.excludedCount} GD khỏi biểu đồ
              </span>
            </div>
          )}

          {!isPortfolioPieMode(pieMode) && pieLoading && pieTxs.length === 0 ? (
            <div className="skeleton" style={{ height: 210, width: '100%' }} />
          ) : pieBreakdown.slices.length === 0 ? (
            <div className="flat-well" style={{ textAlign: 'center', padding: '26px 16px', color: 'var(--ink-muted)', fontSize: '13.5px' }}>
              {isPortfolioPieMode(pieMode)
                ? 'Chưa có dữ liệu tài sản hoặc công nợ để hiển thị.'
                : 'Chưa có giao dịch tính báo cáo phù hợp trong khoảng thời gian này.'}
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
                gap: 18,
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <svg
                  viewBox="0 0 220 220"
                  width="208"
                  height="208"
                  role="img"
                  aria-label="Biểu đồ tròn cơ cấu thu chi"
                >
                  <circle
                    cx="110"
                    cy="110"
                    r={76}
                    fill="transparent"
                    stroke="var(--bg-well)"
                    strokeWidth={26}
                  />
                  {(() => {
                    const radius = 76;
                    const circumference = 2 * Math.PI * radius;
                    const hasMultiple = pieBreakdown.slices.length > 1;
                    const gap = hasMultiple ? 2 : 0;
                    let cumulative = 0;
                    return pieBreakdown.slices.map((slice, idx) => {
                      const frac = slice.value / (pieBreakdown.total || 1);
                      const dash = frac * circumference;
                      const offset = -cumulative * circumference;
                      cumulative += frac;
                      const isActive = activeSliceIdx === idx;
                      return (
                        <circle
                          key={slice.label}
                          cx="110"
                          cy="110"
                          r={radius}
                          fill="transparent"
                          stroke={slice.color}
                          strokeWidth={isActive ? 32 : 26}
                          strokeDasharray={`${Math.max(0, dash - gap)} ${circumference}`}
                          strokeDashoffset={offset}
                          transform="rotate(-90 110 110)"
                          style={{ cursor: 'pointer', transition: 'stroke-width 0.15s ease, opacity 0.15s ease', opacity: activeSliceIdx !== null && !isActive ? 0.45 : 1 }}
                          onMouseEnter={() => setActiveSliceIdx(idx)}
                          onMouseLeave={() => setActiveSliceIdx(null)}
                          onClick={() => setActiveSliceIdx(isActive ? null : idx)}
                        >
                          <title>{`${slice.label}: ${formatVND(slice.value)} (${slice.percent}%)`}</title>
                        </circle>
                      );
                    });
                  })()}
                  <text
                    x="110"
                    y="98"
                    textAnchor="middle"
                    fill="var(--ink-muted)"
                    fontSize="11"
                    fontWeight="600"
                  >
                    {activeSlice ? activeSlice.label.slice(0, 18) : `TỔNG · ${pieBreakdown.count} ${isPortfolioPieMode(pieMode) ? 'MỤC' : 'GD'}`}
                  </text>
                  <text
                    x="110"
                    y="122"
                    textAnchor="middle"
                    fill="var(--ink-primary)"
                    fontSize="18"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {compactVndLabel(activeSlice ? activeSlice.value : pieBreakdown.total)}
                  </text>
                  <text
                    x="110"
                    y="140"
                    textAnchor="middle"
                    fill={activeSlice ? 'var(--brand-ink)' : 'var(--ink-muted)'}
                    fontSize="11.5"
                    fontWeight={activeSlice ? '700' : '500'}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {activeSlice ? `${activeSlice.percent}%` : `${pieBreakdown.slices.length} hạng mục`}
                  </text>
                </svg>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                {pieBreakdown.slices.map((slice, idx) => {
                  const isActive = activeSliceIdx === idx;
                  return (
                    <button
                      key={slice.label}
                      type="button"
                      className="pie-legend-card"
                      onMouseEnter={() => setActiveSliceIdx(idx)}
                      onMouseLeave={() => setActiveSliceIdx(null)}
                      onClick={() => setActiveSliceIdx(isActive ? null : idx)}
                      style={{
                        borderColor: isActive ? slice.color : undefined,
                        background: isActive ? 'var(--bg-surface)' : undefined,
                      }}
                    >
                      <div className="pie-legend-card-top">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                          <span
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: 999,
                              background: slice.color,
                              flexShrink: 0,
                            }}
                          />
                          <span style={{ fontWeight: 600, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {slice.label}
                          </span>
                          <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)', flexShrink: 0 }}>({slice.count})</span>
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0 }} className="mono">
                          <strong style={{ fontSize: '12.5px' }}>{formatVND(slice.value)}</strong>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              minWidth: 40,
                              textAlign: 'right',
                              color: slice.color,
                            }}
                          >
                            {slice.percent}%
                          </span>
                        </span>
                      </div>
                      <div className="pie-legend-bar-track" aria-hidden="true">
                        <div
                          className="pie-legend-bar-fill"
                          style={{
                            width: `${Math.min(100, Math.max(2, slice.percent))}%`,
                            background: slice.color,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        </div>
        )}
      </section>
          ),
          precious: (
            <>
              {/* Compact Precious Assets & Top Market Quotes Widget */}
      {precious && (
        <section style={{ marginBottom: 20 }} aria-label="Sổ Vàng, Bạc và Ngoại tệ">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginBottom: collapsedSet.has('precious') ? 0 : 10,
            }}
          >
            {renderSectionToggle(
              'precious',
              'Sổ Vàng, Bạc & Ngoại tệ',
              <Coins size={15} style={{ color: '#d97706', flexShrink: 0 }} aria-hidden="true" />,
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
              onClick={() => onNavigate('precious')}
            >
              <span>Quản lý</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>

          {!collapsedSet.has('precious') && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="account-summary-grid">
              {(['gold', 'silver', 'fx'] as const).map((t) => {
                const s = precious.summaries[t];
                const label = t === 'gold' ? 'Vàng' : t === 'silver' ? 'Bạc' : 'Ngoại tệ';
                const unitLabel = t === 'gold' ? 'chỉ' : t === 'silver' ? 'lượng' : 'đơn vị';
                const pnlPos = s.pnl_amount >= 0;
                return (
                  <div key={t} className="account-summary-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '13.5px' }}>{label}</strong>
                      <span className="badge badge-neutral mono">
                        {s.total_quantity.toLocaleString('vi-VN')} {unitLabel}
                      </span>
                    </div>
                    <div style={{ marginTop: 8 }}>
                      <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>Giá trị hiện tại</div>
                      <div className="mono" style={{ fontSize: '17px', fontWeight: 800, marginTop: 2 }}>
                        {formatVND(s.current_value)}
                      </div>
                    </div>
                    <div
                      style={{
                        marginTop: 8,
                        paddingTop: 6,
                        borderTop: '1px dashed var(--border-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '12px',
                      }}
                    >
                      <span style={{ color: 'var(--ink-muted)' }}>Vốn: {formatVND(s.total_cost)}</span>
                      <span className={pnlPos ? 'amount-credit mono' : 'amount-debit mono'}>
                        {pnlPos ? '+' : ''}
                        {formatVND(s.pnl_amount)} ({pnlPos ? '+' : ''}
                        {s.pnl_pct}%)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {precious.quotes.length > 0 && (() => {
              const configuredCodes =
                settings?.precious_pinned_quote_codes && settings.precious_pinned_quote_codes.length > 0
                  ? settings.precious_pinned_quote_codes.slice(0, 5)
                  : ['GOLD:SJL1L10', 'GOLD:SJ9999', 'SILVER:WORLD_LUONG', 'FX:USD'];
              const displayQuotes = configuredCodes
                .map((c) => precious.quotes.find((q) => q.code === c))
                .filter((q): q is NonNullable<typeof q> => Boolean(q));
              if (displayQuotes.length === 0) return null;
              return (
              <div className="panel" style={{ padding: 12 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {displayQuotes.map((q) => (
                  <div
                    key={q.code}
                    style={{
                      flex: '1 1 200px',
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      fontSize: '12.5px',
                    }}
                  >
                    <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {q.name}
                    </span>
                    <span className="mono" style={{ flexShrink: 0 }}>
                      <span className="amount-debit">{Math.round(q.buy_price).toLocaleString('vi-VN')}</span>
                      {' / '}
                      <span className="amount-credit">{Math.round(q.sell_price).toLocaleString('vi-VN')}</span>
                    </span>
                  </div>
                ))}
              </div>
              </div>
              );
            })()}
          </div>
          )}
        </section>
      )}
            </>
          ),
          recent_tx: (
      <section style={{ marginBottom: 20 }} aria-label="Giao dịch gần đây">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: collapsedSet.has('recent_tx') ? 0 : 10,
          }}
        >
          {renderSectionToggle(
            'recent_tx',
            'Giao dịch gần đây',
            <FileSpreadsheet size={15} style={{ color: 'var(--brand-ink)', flexShrink: 0 }} aria-hidden="true" />,
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '0 8px' }}
            onClick={() => onNavigate('transactions')}
          >
            <span>Xem tất cả</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>

        {!collapsedSet.has('recent_tx') && (
        <div className="panel">
        {loading && !data ? (
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skeleton" style={{ height: 42 }} />
            <div className="skeleton" style={{ height: 42 }} />
            <div className="skeleton" style={{ height: 42 }} />
          </div>
        ) : !data?.recent_transactions.length ? (
          <div className="empty-state">
            <div className="empty-state-icon" aria-hidden="true">
              <FileSpreadsheet size={20} />
            </div>
            <h3>Chưa có giao dịch nào</h3>
            <p>
              Bạn có thể kết nối Phím tắt iPhone / Gmail hoặc dán thử một tin nhắn ngân hàng vào phần Nguồn nhận để trải nghiệm ngay.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate('inbound')}>
              <span>Mở Nguồn nhận thông báo</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <>
            {/* Mobile-Friendly Banking Activity Rows */}
            <div className="mobile-tx-list">
              {data.recent_transactions.map((tx: TransactionRecord) => {
                const dt = formatShortDateTime(tx.transaction_date);
                return (
                  <div
                    key={tx.id}
                    role="button"
                    tabIndex={0}
                    className="mobile-tx-item"
                    onClick={() => onInspectTransaction(tx.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onInspectTransaction(tx.id);
                      }
                    }}
                  >
                    <div className="mobile-tx-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <BankBadge code={tx.bank_code} name={tx.bank_name} />
                        {tx.order_id && <CopyChip value={tx.order_id} label="mã đơn" stopPropagation />}
                      </div>
                      <div className="mobile-tx-desc">{tx.description || 'Không có nội dung'}</div>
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
                    <th>Thời gian</th>
                    <th>Ngân hàng</th>
                    <th>Số tài khoản</th>
                    <th>Mã đơn &amp; Nội dung chuyển khoản</th>
                    <th className="align-right">Số tiền</th>
                    <th>Nguồn</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent_transactions.map((tx: TransactionRecord) => {
                    const dt = formatShortDateTime(tx.transaction_date);
                    return (
                      <tr
                        key={tx.id}
                        className="clickable"
                        tabIndex={0}
                        aria-label={`Xem giao dịch #${tx.id} số tiền ${formatVND(tx.amount)}`}
                        onClick={() => onInspectTransaction(tx.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onInspectTransaction(tx.id);
                          }
                        }}
                      >
                        <td className="mono" style={{ fontSize: '12.5px' }}>
                          <div>{dt.date}</div>
                          <div style={{ color: 'var(--ink-muted)' }}>{dt.time}</div>
                        </td>
                        <td>
                          <BankBadge code={tx.bank_code} name={tx.bank_name} />
                        </td>
                        <td className="mono" style={{ fontSize: '12.5px' }}>
                          {tx.account_number || '—'}
                        </td>
                        <td style={{ maxWidth: 340 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                            {tx.order_id && <CopyChip value={tx.order_id} label="mã đơn" stopPropagation />}
                            <span
                              style={{
                                color: 'var(--ink-secondary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                maxWidth: 240,
                              }}
                            >
                              {tx.description || '—'}
                            </span>
                          </div>
                        </td>
                        <td className="align-right">
                          <span className={tx.transaction_type === 'debit' ? 'amount-debit' : 'amount-credit'}>
                            {tx.transaction_type === 'debit' ? '-' : '+'}
                            {formatVND(tx.amount)}
                          </span>
                        </td>
                        <td>
                          <span className="badge badge-neutral">
                            {tx.source === 'email' ? 'Email' : 'Điện thoại'}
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
        </div>
        )}
      </section>
          ),
        };
        return (
          <div className="dash-widget-list">
            <div className="dash-hero-pulse" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className="dash-hero-pulse-item"
                onClick={() => onNavigate('finance')}
              >
                <span className="dash-hero-pulse-label">
                  <span>Tài sản ròng ước tính</span>
                  <Wallet size={13} style={{ color: 'var(--brand)' }} aria-hidden="true" />
                </span>
                <span
                  className="dash-hero-pulse-value mono"
                  style={{ color: estimatedNetWorth >= 0 ? 'var(--brand-ink)' : 'var(--danger)' }}
                >
                  {estimatedNetWorth < 0 ? '-' : ''}
                  {formatVND(Math.abs(estimatedNetWorth))}
                </span>
                <span className="dash-hero-pulse-sub">
                  {nonCardAccounts.length} TK · {savingsActiveCount} sổ TK
                </span>
              </button>

              <button
                type="button"
                className="dash-hero-pulse-item"
                onClick={() => onNavigate('transactions')}
              >
                <span className="dash-hero-pulse-label">
                  <span>Thu chi hôm nay</span>
                  <TrendingUp
                    size={13}
                    style={{ color: todayNet >= 0 ? 'var(--emerald-ink)' : 'var(--danger)' }}
                    aria-hidden="true"
                  />
                </span>
                <span
                  className="dash-hero-pulse-value mono"
                  style={{ color: todayNet > 0 ? 'var(--emerald-ink)' : todayNet < 0 ? 'var(--danger)' : 'var(--ink-primary)' }}
                >
                  {todayNet >= 0 ? '+' : ''}
                  {formatVND(todayNet)}
                </span>
                <span className="dash-hero-pulse-sub">
                  +{formatCompact(data?.today_credit || 0)} · -{formatCompact(data?.today_debit || 0)} ({data?.today_count ?? 0} GD)
                </span>
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: 8,
                padding: '0 2px',
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>
                Các mục theo dõi ({visibleIds.length})
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ height: 28, padding: '0 8px', fontSize: 12 }}
                onClick={() => setAllWidgetsCollapsed(visibleIds, !allCollapsed)}
              >
                {allCollapsed ? (
                  <>
                    <ChevronDown size={13} aria-hidden="true" />
                    <span>Mở hết</span>
                  </>
                ) : (
                  <>
                    <ChevronRight size={13} aria-hidden="true" />
                    <span>Thu gọn hết</span>
                  </>
                )}
              </button>
            </div>

            {visibleIds.map((id) => (
              <div
                key={id}
                className={`dash-widget-wrap${collapsedSet.has(id) ? ' is-collapsed' : ''}`}
              >
                {widgetNodes[id]}
              </div>
            ))}
          </div>
        );
      })()}

      {showLayoutModal && createPortal(
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!savingLayout) setShowLayoutModal(false);
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>Tuỳ chỉnh trang Tổng quan</span>
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={savingLayout}
                onClick={() => setShowLayoutModal(false)}
                aria-label="Đóng"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                Bật/tắt các hạng mục muốn hiển thị và kéo thả hoặc bấm mũi tên ▲ / ▼ để sắp xếp thứ tự. Cấu hình tự động đồng bộ giữa máy tính và điện thoại.
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {draftLayout.order.map((widgetId, idx) => {
                  const def = DASHBOARD_WIDGET_DEFINITIONS.find((d) => d.id === widgetId);
                  if (!def) return null;
                  const isHidden = draftLayout.hidden.includes(widgetId);
                  const handleProps = widgetDrag.getHandleProps(idx);
                  const isDragging = widgetDrag.draggingIdx === idx;
                  return (
                    <div
                      key={widgetId}
                      ref={widgetDrag.setItemRef(idx)}
                      className="flat-well"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        opacity: isHidden && !isDragging ? 0.58 : 1,
                        ...widgetDrag.getItemStyle(idx),
                        borderColor: isDragging ? 'var(--brand-border)' : undefined,
                      }}
                    >
                      <span
                        className="drag-grip-handle"
                        title="Kéo thả để sắp xếp thứ tự"
                        aria-label={`Kéo thả ${def.label}`}
                        {...handleProps}
                      >
                        <GripVertical size={15} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} aria-hidden="true" />
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--ink-primary)' }}>
                          {idx + 1}. {def.label}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', marginTop: 2 }}>
                          {def.description}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '4px 6px' }}
                          disabled={idx === 0}
                          title="Đưa lên trên"
                          aria-label={`Đưa ${def.label} lên trên`}
                          onClick={() =>
                            setDraftLayout((prev) => ({
                              ...prev,
                              order: moveDashboardWidget(prev.order, idx, idx - 1),
                            }))
                          }
                        >
                          <ArrowUp size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '4px 6px' }}
                          disabled={idx === draftLayout.order.length - 1}
                          title="Đưa xuống dưới"
                          aria-label={`Đưa ${def.label} xuống dưới`}
                          onClick={() =>
                            setDraftLayout((prev) => ({
                              ...prev,
                              order: moveDashboardWidget(prev.order, idx, idx + 1),
                            }))
                          }
                        >
                          <ArrowDown size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm${isHidden ? '' : ' btn-primary'}`}
                          style={{ padding: '4px 8px' }}
                          title={isHidden ? 'Đang ẩn — bấm để hiện' : 'Đang hiện — bấm để ẩn'}
                          onClick={() =>
                            setDraftLayout((prev) => ({
                              ...prev,
                              hidden: toggleDashboardWidgetHidden(prev.hidden, widgetId),
                            }))
                          }
                        >
                          {isHidden ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={savingLayout}
                  onClick={() => setDraftLayout({ order: [...DEFAULT_DASHBOARD_LAYOUT.order], hidden: [] })}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>Mặc định</span>
                </button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={savingLayout}
                    onClick={() => setShowLayoutModal(false)}
                  >
                    Huỷ
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={savingLayout}
                    onClick={() => void handleSaveDashboardLayout()}
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>{savingLayout ? 'Đang lưu...' : 'Lưu bố cục'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
