import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  ListOrdered,
  Inbox,
  Mail,
  Webhook,
  QrCode,
  Settings,
  SlidersHorizontal,
  LogOut,
  Menu,
  X,
  ShieldCheck,
  RefreshCw,
  Database,
  Monitor,
  Volume2,
  VolumeX,
  Printer,
  Radio,
  Link2,
  Bot,
  Download,
  WifiOff,
  Sparkles,
  FlaskConical,
  Wallet,
  Coins,
  CalendarHeart,
  HelpCircle,
  PlusCircle,
  Camera,
} from 'lucide-react';
import type {
  CounterOrderDraft,
  EdgeCapabilities,
  TransactionRecord,
} from '../shared/types';
import { APP_VERSION } from '../shared/version';
import {
  ALL_MODULE_IDS,
  isModuleEnabled,
  normalizeEnabledModules,
  type ToggleableModuleId,
} from '../shared/modules';
import {
  normalizeSidebarLayout,
  type SidebarGroupConfig,
  type SidebarItemId,
} from '../shared/sidebar-layout';
import {
  canAccessModule,
  hasPermission,
  USER_ROLE_LABELS,
  type AuthUserProfile,
} from '../shared/rbac';
import { formatVND } from '../shared/vietqr';
import { buildTransactionTtsPrompt } from '../shared/vn-speech';
import { api, setOnUnauthorized, type AdminAuthMethod, type AdminPasswordSource } from './api';
import { playTingTingSound, speakVietnamese, unlockAudioEngine } from './audio';
import {
  isQuickActionNavId,
  normalizeFloatingQuickNav,
  normalizeFloatingQuickNavLayout,
  normalizeMobileQuickNav,
  resolveMobileQuickNavLabel,
  type FloatingQuickNavLayout,
  type MobileQuickNavItem,
  type MobileQuickNavTabId,
} from '../shared/mobile-quick-nav';
import { FloatingQuickButton } from './components/FloatingQuickButton';
import { ErrorBoundary } from './components/ErrorBoundary';
import { QuickGuideModal } from './components/QuickGuideModal';
import { ToastProvider, useToast } from './components/Toast';
import {
  loadVoicePrefs,
  saveVoicePrefs,
  useRealtimeTransactions,
  VOICE_PREFS_EVENT,
  type VoicePrefs,
} from './realtime';
import { usePwaStatus } from './pwa';
import { ThemePicker } from './theme';
import { LoginView } from './views/LoginView';
import type { SettingsSection } from './views/SettingsView';

import type { FinanceSection } from './views/FinanceHubView';
const DashboardView = lazy(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView })),
);
const TransactionDetailDrawer = lazy(() =>
  import('./components/TransactionDetailDrawer').then((m) => ({ default: m.TransactionDetailDrawer })),
);
const MobileQuickNavModal = lazy(() =>
  import('./components/MobileQuickNavModal').then((m) => ({ default: m.MobileQuickNavModal })),
);
const PreciousAssetsView = lazy(() =>
  import('./views/PreciousAssetsView').then((m) => ({ default: m.PreciousAssetsView })),
);
const EventsCalendarView = lazy(() =>
  import('./views/EventsCalendarView').then((m) => ({ default: m.EventsCalendarView })),
);
const FinanceHubView = lazy(() =>
  import('./views/FinanceHubView').then((m) => ({ default: m.FinanceHubView })),
);
const TransactionsView = lazy(() =>
  import('./views/TransactionsView').then((m) => ({ default: m.TransactionsView })),
);
const VietQrView = lazy(() =>
  import('./views/VietQrView').then((m) => ({ default: m.VietQrView })),
);
const QrDisplayView = lazy(() =>
  import('./views/QrDisplayView').then((m) => ({ default: m.QrDisplayView })),
);
const VoiceAnnouncerView = lazy(() =>
  import('./views/VoiceAnnouncerView').then((m) => ({ default: m.VoiceAnnouncerView })),
);
const PaymentLinksView = lazy(() =>
  import('./views/PaymentLinksView').then((m) => ({ default: m.PaymentLinksView })),
);

const ReceiptPrinterView = lazy(() =>
  import('./views/ReceiptPrinterView').then((m) => ({ default: m.ReceiptPrinterView })),
);
const InboundView = lazy(() =>
  import('./views/InboundView').then((m) => ({ default: m.InboundView })),
);
const UniversalParserView = lazy(() =>
  import('./views/UniversalParserView').then((m) => ({ default: m.UniversalParserView })),
);
const MailboxView = lazy(() =>
  import('./views/MailboxView').then((m) => ({ default: m.MailboxView })),
);
const WebhooksView = lazy(() =>
  import('./views/WebhooksView').then((m) => ({ default: m.WebhooksView })),
);
const ApiDocsView = lazy(() =>
  import('./views/ApiDocsView').then((m) => ({ default: m.ApiDocsView })),
);
const PublicCheckoutView = lazy(() =>
  import('./views/PublicCheckoutView').then((m) => ({ default: m.PublicCheckoutView })),
);
const PrivacyPolicyView = lazy(() =>
  import('./views/PrivacyPolicyView').then((m) => ({ default: m.PrivacyPolicyView })),
);
const StaffPortalView = lazy(() =>
  import('./views/StaffPortalView').then((m) => ({ default: m.StaffPortalView })),
);
const McpControlView = lazy(() =>
  import('./views/McpControlView').then((m) => ({ default: m.McpControlView })),
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const ErrorView = lazy(() =>
  import('./views/ErrorView').then((m) => ({ default: m.ErrorView })),
);

function RouteFallback() {
  return (
    <div className="panel" aria-busy="true" aria-label="Đang tải màn hình">
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="skeleton" style={{ width: '42%', height: 22 }} />
        <div className="skeleton" style={{ width: '100%', height: 76 }} />
        <div className="skeleton" style={{ width: '78%', height: 18 }} />
      </div>
    </div>
  );
}

export type ActiveTab =
  | 'dashboard'
  | 'transactions'
  | 'finance'
  | 'precious'
  | 'events'
  | 'debts'
  | 'credit-cards'
  | 'orders'
  | 'vietqr'
  | 'qrdisplay'
  | 'voice'
  | 'billing'
  | 'inbound'
  | 'parser'
  | 'mailbox'
  | 'webhooks'
  | 'mcp'
  | 'settings';

const VALID_TABS: readonly ActiveTab[] = [
  'dashboard',
  'transactions',
  'finance',
  'precious',
  'events',
  'debts',
  'credit-cards',
  'orders',
  'vietqr',
  'qrdisplay',
  'voice',
  'billing',
  'inbound',
  'parser',
  'mailbox',
  'webhooks',
  'mcp',
  'settings',
];

const TAB_META: Record<ActiveTab, { label: string; shortDesc: string }> = {
  dashboard: { label: 'Tổng quan', shortDesc: 'Thu chi hôm nay & tình hình cửa hàng' },
  transactions: { label: 'Lịch sử giao dịch', shortDesc: 'Tra cứu tiền vào, tiền ra & xuất file CSV' },
  finance: { label: 'Tài chính & Ví', shortDesc: 'Quản lý tài khoản ngân hàng, thẻ tín dụng & sổ vay/nợ tập trung' },
  precious: { label: 'Sổ Vàng, Bạc & Ngoại tệ', shortDesc: 'Theo dõi tích lũy, bảng giá vàng bạc, tỷ giá & lời lãi theo thời gian thực' },
  events: { label: 'Hiếu Hỉ & Lịch Âm', shortDesc: 'Sổ tiền mừng hiếu hỉ, quản lý sự kiện, nhắc giỗ Tết & lịch âm dương ngày/tháng/năm' },
  debts: { label: 'Tài chính & Ví', shortDesc: 'Quản lý tài khoản ngân hàng, thẻ tín dụng & sổ vay/nợ tập trung' },
  'credit-cards': { label: 'Tài chính & Ví', shortDesc: 'Quản lý tài khoản ngân hàng, thẻ tín dụng & sổ vay/nợ tập trung' },
  orders: { label: 'Link thu tiền', shortDesc: 'Gửi link cho khách & tự kiểm tra đủ, thiếu, dư tiền' },
  vietqr: { label: 'Tạo mã QR nhận tiền', shortDesc: 'Tạo ảnh mã QR kèm số tiền và mã đơn hàng' },
  qrdisplay: { label: 'Màn hình QR tại quầy', shortDesc: 'Hiện mã QR cỡ lớn cho khách quét & báo tiền về ngay' },
  voice: { label: 'Loa đọc tiền về', shortDesc: 'Chuông báo & giọng đọc số tiền tiếng Việt tức thì' },
  billing: { label: 'In hoá đơn', shortDesc: 'In phiếu thu K58, K80, A5 & hoá đơn kèm mã QR' },
  inbound: { label: 'Kết nối nhận tin', shortDesc: 'Nhận tin báo tiền từ iPhone, Android hoặc Email ngân hàng' },
  parser: { label: 'Universal Parser', shortDesc: 'Tự tạo quy tắc Regex, Template & kiểm thử tách tin đa nguồn' },
  mailbox: { label: 'Hộp thư đến', shortDesc: 'Đọc lại email ngân hàng và thư xác nhận vừa gửi vào' },
  webhooks: { label: 'Webhook & API Mở', shortDesc: 'Đẩy giao dịch sang Web/App bán hàng, Web Push & API Mở Realtime' },
  mcp: { label: 'Trợ lý AI quản lý', shortDesc: 'Cho phép trợ lý AI xem sổ thu chi, kiểm tra đơn & tạo mã QR' },
  settings: {
    label: 'Cài đặt cửa hàng',
    shortDesc: 'Tài khoản ngân hàng, thông tin quán, loa đọc tiền & bảo mật',
  },
};

const LEGACY_FINANCE_HASHES = new Set(['accounts', 'wallets', 'savings']);

function readLocationHash(): { tab: ActiveTab; mailId: number | null; invalidHash: string | null } {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const isLegacyFinance = LEGACY_FINANCE_HASHES.has(path);
  const isValid = VALID_TABS.includes(path as ActiveTab) || isLegacyFinance;
  const tab: ActiveTab = VALID_TABS.includes(path as ActiveTab)
    ? (path as ActiveTab)
    : isLegacyFinance
      ? 'finance'
      : 'dashboard';
  const invalidHash = path && !isValid ? raw : null;
  const id = Number(new URLSearchParams(query).get('id'));
  const mailId = tab === 'mailbox' && Number.isInteger(id) && id > 0 ? id : null;
  return { tab, mailId, invalidHash };
}

function normalizeDisplayTitle(raw?: string): string {
  return raw?.trim() || 'Finmark';
}

function formatClock(date: Date): string {
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function LiveClock() {
  const [clock, setClock] = useState(() => formatClock(new Date()));
  useEffect(() => {
    const update = () => {
      if (!document.hidden) setClock(formatClock(new Date()));
    };
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return <span className="runtime-clock mono">{clock}</span>;
}

function WorkspaceShell() {
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authCheckError, setAuthCheckError] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const verifyingUnauthorizedRef = useRef(false);
  const [accessEmail, setAccessEmail] = useState<string | null>(null);
  const [authMethod, setAuthMethod] = useState<AdminAuthMethod | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUserProfile | null>(null);
  const [passwordSource, setPasswordSource] = useState<AdminPasswordSource | undefined>(undefined);
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [edgeCapabilities, setEdgeCapabilities] = useState<EdgeCapabilities | undefined>(undefined);
  const [appTitle, setAppTitle] = useState('Finmark');
  const [enabledModules, setEnabledModules] = useState<ToggleableModuleId[]>(ALL_MODULE_IDS);
  const [sidebarLayout, setSidebarLayout] = useState<SidebarGroupConfig[]>(() => {
    try {
      const raw = window.localStorage.getItem('pp_sidebar_layout');
      if (raw) return normalizeSidebarLayout(raw);
    } catch {
      // ignore
    }
    return normalizeSidebarLayout(null);
  });
  const [passwordConfigured, setPasswordConfigured] = useState(true);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const [runtimeOnline, setRuntimeOnline] = useState(true);
  const [miniAppBlockedReason, setMiniAppBlockedReason] = useState<string | null>(null);

  useEffect(() => {
    try {
      const fromGlobal = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData;
      const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
      const searchParams = new URLSearchParams(window.location.search || '');
      const initData = (fromGlobal || hashParams.get('tgWebAppData') || searchParams.get('tgWebAppData') || '').trim();
      if (!initData) return;

      void fetch('/api/auth/telegram-miniapp-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ init_data: initData }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { blocked?: boolean; reason?: string } | null) => {
          if (data?.blocked) {
            setMiniAppBlockedReason(
              data.reason || 'Tài khoản Telegram của bạn đã bị chặn truy cập Web / Mini App.',
            );
          }
        })
        .catch(() => {
          // Fail open only if network probe fails; server login & RBAC still enforce security
        });
    } catch {
      // ignore
    }
  }, []);

  const [tab, setTab] = useState<ActiveTab>(() => {
    const t = readLocationHash().tab;
    return t === 'debts' || t === 'credit-cards' ? 'finance' : t;
  });
  const [openMailId, setOpenMailId] = useState<number | null>(() => readLocationHash().mailId);
  const [invalidHash, setInvalidHash] = useState<string | null>(() => readLocationHash().invalidHash);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('store');
  const [financeSection, setFinanceSection] = useState<FinanceSection>(() => {
    const initial = readLocationHash().tab;
    if (initial === 'credit-cards') return 'credit-cards';
    if (initial === 'debts') return 'debts';
    return 'accounts';
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileQuickNav, setMobileQuickNav] = useState<MobileQuickNavItem[]>(() => {
    try {
      const raw = window.localStorage.getItem('pp_mobile_quick_nav');
      return raw ? normalizeMobileQuickNav(JSON.parse(raw)) : normalizeMobileQuickNav();
    } catch {
      return normalizeMobileQuickNav();
    }
  });
  const [mobileQuickNavHidden, setMobileQuickNavHidden] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pp_mobile_quick_nav_hidden') === '1';
    } catch {
      return false;
    }
  });
  const [floatingQuickNav, setFloatingQuickNav] = useState<MobileQuickNavItem[]>(() => {
    try {
      const raw = window.localStorage.getItem('pp_floating_quick_nav');
      return raw ? normalizeFloatingQuickNav(JSON.parse(raw)) : normalizeFloatingQuickNav();
    } catch {
      return normalizeFloatingQuickNav();
    }
  });
  const [floatingQuickNavHidden, setFloatingQuickNavHidden] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pp_floating_quick_nav_hidden') === '1';
    } catch {
      return false;
    }
  });
  const [floatingQuickNavLayout, setFloatingQuickNavLayout] = useState<FloatingQuickNavLayout>(() => {
    try {
      return normalizeFloatingQuickNavLayout(window.localStorage.getItem('pp_floating_quick_nav_layout'));
    } catch {
      return 'vertical';
    }
  });
  const [floatingQuickNavShowCustomize, setFloatingQuickNavShowCustomize] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pp_floating_quick_nav_show_customize') === '1';
    } catch {
      return false;
    }
  });
  const [showFloatingQuickNavModal, setShowFloatingQuickNavModal] = useState(false);
  const [pendingTxAction, setPendingTxAction] = useState<{ kind: 'manual' | 'scan_bill'; seq: number } | null>(null);
  const [showQuickNavModal, setShowQuickNavModal] = useState(false);
  const [showQuickGuideModal, setShowQuickGuideModal] = useState(false);
  const [inspectTxId, setInspectTxId] = useState<number | null>(null);
  const [printTx, setPrintTx] = useState<TransactionRecord | null>(null);
  const [counterDraft, setCounterDraft] = useState<CounterOrderDraft | null>(null);
  const [lastRealtimeTx, setLastRealtimeTx] = useState<TransactionRecord | null>(null);
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [refreshTick, setRefreshTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncClock, setLastSyncClock] = useState<string>(() => formatClock(new Date()));
  const [showIosInstallHint, setShowIosInstallHint] = useState(false);

  const pwa = usePwaStatus();
  const { notify } = useToast();

  useEffect(() => {
    const onPrefs = (e: Event) => {
      const custom = e as CustomEvent<VoicePrefs>;
      if (custom.detail) setVoicePrefs(custom.detail);
    };
    window.addEventListener(VOICE_PREFS_EVENT, onPrefs);
    return () => window.removeEventListener(VOICE_PREFS_EVENT, onPrefs);
  }, []);

  const toggleQuickSound = async () => {
    await unlockAudioEngine();
    const currentlyActive = voicePrefs.chimeEnabled || voicePrefs.voiceEnabled;
    const next: VoicePrefs = currentlyActive
      ? { ...voicePrefs, chimeEnabled: false, voiceEnabled: false }
      : { ...voicePrefs, chimeEnabled: true, voiceEnabled: true };
    setVoicePrefs(next);
    saveVoicePrefs(next);
    if (!currentlyActive) {
      playTingTingSound(next.volume);
      notify('Đã bật chuông & loa đọc tiền về');
    } else {
      notify('Đã tắt âm báo tiền về trên trình duyệt', 'info');
    }
  };

  const checkSession = useCallback(async (silent = false) => {
    if (!silent) setCheckingAuth(true);
    try {
      const res = await api.authMe();
      setAuthCheckError(null);
      setAuthenticated(res.authenticated);
      setAccessEmail(res.access_email || null);
      setAuthMethod(res.auth_method ?? null);
      setUserEmail(res.user_email ?? res.access_email ?? null);
      setCurrentUser(res.authenticated ? (res.user ?? null) : null);
      setPasswordSource(res.password_source);
      setGoogleAuthEnabled(Boolean(res.google_auth_enabled));
      setGoogleClientId(res.google_client_id || null);
      setTurnstileSiteKey(res.turnstile_site_key || null);
      setEdgeCapabilities(res.edge_capabilities);
      setAppTitle(normalizeDisplayTitle(res.app_title));
      setEnabledModules(normalizeEnabledModules(res.enabled_modules));
      if (res.sidebar_layout) {
        const cleanLayout = normalizeSidebarLayout(res.sidebar_layout);
        setSidebarLayout(cleanLayout);
        try {
          window.localStorage.setItem('pp_sidebar_layout', JSON.stringify(cleanLayout));
        } catch {
          // ignore
        }
      }
      setPasswordConfigured(res.password_configured);
      setGeneratedPassword((prev) =>
        res.authenticated ? null : (res.generated_admin_password || prev),
      );
      setRuntimeOnline(true);
      setLastSyncClock(formatClock(new Date()));
    } catch (err) {
      setRuntimeOnline(false);
      setAuthCheckError(
        err instanceof Error && err.message ? err.message : 'Không kết nối được máy chủ',
      );
    } finally {
      if (!silent) setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setOnUnauthorized(() => {
      if (verifyingUnauthorizedRef.current) return;
      verifyingUnauthorizedRef.current = true;
      void api
        .authMe()
        .then((me) => {
          if (!active) return;
          setRuntimeOnline(true);
          if (!me.authenticated) {
            setAuthenticated(false);
            setAuthMethod(null);
            setUserEmail(null);
            setCurrentUser(null);
            setAuthCheckError(null);
          }
        })
        .catch(() => {
          if (!active) return;
          setRuntimeOnline(false);
        })
        .finally(() => {
          verifyingUnauthorizedRef.current = false;
        });
    });
    void checkSession();
    return () => {
      active = false;
      setOnUnauthorized(null);
    };
  }, [checkSession]);

  const refreshDebounceRef = useRef<number | null>(null);
  const scheduleRealtimeRefresh = useCallback(() => {
    if (refreshDebounceRef.current !== null) return;
    refreshDebounceRef.current = window.setTimeout(() => {
      refreshDebounceRef.current = null;
      setRefreshTick((n) => n + 1);
    }, 450);
  }, []);

  useEffect(() => {
    return () => {
      if (refreshDebounceRef.current !== null) {
        window.clearTimeout(refreshDebounceRef.current);
        refreshDebounceRef.current = null;
      }
    };
  }, []);

  const handleRealtimeTx = useCallback(
    (tx: TransactionRecord) => {
      setLastRealtimeTx(tx);
      scheduleRealtimeRefresh();
      setLastSyncClock(formatClock(new Date()));

      const sign = tx.transaction_type === 'debit' ? '-' : '+';
      notify(`${tx.bank_name}: ${sign}${formatVND(tx.amount)}${tx.order_id ? ` (${tx.order_id})` : ''}`, 'ok');

      const prefs = loadVoicePrefs();
      const shouldAnnounce = !prefs.creditOnly || tx.transaction_type === 'credit';
      if (!shouldAnnounce) return;

      if (prefs.voiceEnabled) {
        const ttsPrompt = buildTransactionTtsPrompt(tx, {
          includeBank: prefs.includeBank,
          includeOrder: prefs.includeOrder,
        });
        speakVietnamese(ttsPrompt, {
          rate: prefs.rate,
          pitch: prefs.pitch,
          volume: prefs.volume,
          voicePreset: prefs.voicePreset,
          engineMode: prefs.engineMode,
          nativeVoiceURI: prefs.nativeVoiceURI,
          playChimeFirst: prefs.chimeEnabled,
        });
      } else if (prefs.chimeEnabled) {
        playTingTingSound(prefs.volume);
      }
    },
    [notify, scheduleRealtimeRefresh],
  );

  const handleRealtimeTxUpdated = useCallback((_tx: TransactionRecord) => {
    scheduleRealtimeRefresh();
    setLastSyncClock(formatClock(new Date()));
  }, [scheduleRealtimeRefresh]);

  const canUseAdminRealtime =
    authenticated &&
    (!currentUser ||
      currentUser.is_owner ||
      (currentUser.allowed_banks.length === 0 &&
        hasPermission(currentUser, 'transactions.view') &&
        hasPermission(currentUser, 'balance.view')));

  const { status: realtimeStatus } = useRealtimeTransactions(
    canUseAdminRealtime,
    handleRealtimeTx,
    undefined,
    handleRealtimeTxUpdated,
  );

  useEffect(() => {
    const onHash = () => {
      const next = readLocationHash();
      if (next.tab === 'debts' || next.tab === 'credit-cards' || next.tab === 'finance') {
        if (next.tab === 'debts') setFinanceSection('debts');
        else if (next.tab === 'credit-cards') setFinanceSection('credit-cards');
        setTab('finance');
      } else {
        setTab(next.tab);
      }
      setOpenMailId(next.mailId);
      setInvalidHash(next.invalidHash);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  useEffect(() => {
    document.body.classList.toggle('has-mobile-quick-nav', !mobileQuickNavHidden);
    return () => {
      document.body.classList.remove('has-mobile-quick-nav');
    };
  }, [mobileQuickNavHidden]);

  useEffect(() => {
    if (!authenticated) return;
    if (!canAccessModule(currentUser, enabledModules, tab)) {
      const firstAllowed =
        sidebarLayout
          .flatMap((g) => g.items)
          .find((id) => canAccessModule(currentUser, enabledModules, id)) ||
        (canAccessModule(currentUser, enabledModules, 'settings') ? 'settings' : 'dashboard');
      if (firstAllowed !== tab) {
        setTab(firstAllowed);
        try {
          window.history.replaceState(null, '', `#${firstAllowed}`);
        } catch {
          window.location.hash = firstAllowed;
        }
      }
    }
  }, [authenticated, currentUser, enabledModules, sidebarLayout, tab]);

  useEffect(() => {
    const meta = TAB_META[tab];
    document.title = authenticated ? `${meta.label} — ${appTitle}` : `Đăng nhập — ${appTitle}`;
  }, [tab, appTitle, authenticated]);

  const openMailbox = (id?: number | null) => {
    const mailId = id && id > 0 ? id : null;
    window.location.hash = mailId ? `mailbox?id=${mailId}` : 'mailbox';
    setTab('mailbox');
    setOpenMailId(mailId);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  useEffect(() => {
    if (!authenticated) return;
    if (!hasPermission(currentUser, 'settings.view')) return;
    let active = true;
    api
      .getSettings()
      .then((res) => {
        if (!active || !res?.data) return;
        if (res.data.mobile_quick_nav) {
          const clean = normalizeMobileQuickNav(res.data.mobile_quick_nav);
          setMobileQuickNav(clean);
          try {
            window.localStorage.setItem('pp_mobile_quick_nav', JSON.stringify(clean));
          } catch {
            // ignore
          }
        }
        if (typeof res.data.mobile_quick_nav_hidden === 'boolean') {
          setMobileQuickNavHidden(res.data.mobile_quick_nav_hidden);
          try {
            window.localStorage.setItem('pp_mobile_quick_nav_hidden', res.data.mobile_quick_nav_hidden ? '1' : '0');
          } catch {
            // ignore
          }
        }
        if (res.data.floating_quick_nav) {
          const cleanFloat = normalizeFloatingQuickNav(res.data.floating_quick_nav);
          setFloatingQuickNav(cleanFloat);
          try {
            window.localStorage.setItem('pp_floating_quick_nav', JSON.stringify(cleanFloat));
          } catch {
            // ignore
          }
        }
        if (typeof res.data.floating_quick_nav_hidden === 'boolean') {
          setFloatingQuickNavHidden(res.data.floating_quick_nav_hidden);
          try {
            window.localStorage.setItem('pp_floating_quick_nav_hidden', res.data.floating_quick_nav_hidden ? '1' : '0');
          } catch {
            // ignore
          }
        }
        if (res.data.floating_quick_nav_layout) {
          const cleanLayout = normalizeFloatingQuickNavLayout(res.data.floating_quick_nav_layout);
          setFloatingQuickNavLayout(cleanLayout);
          try {
            window.localStorage.setItem('pp_floating_quick_nav_layout', cleanLayout);
          } catch {
            // ignore
          }
        }
        if (typeof res.data.floating_quick_nav_show_customize === 'boolean') {
          setFloatingQuickNavShowCustomize(res.data.floating_quick_nav_show_customize);
          try {
            window.localStorage.setItem(
              'pp_floating_quick_nav_show_customize',
              res.data.floating_quick_nav_show_customize ? '1' : '0',
            );
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        // fallback to localStorage / defaults
      });
    return () => {
      active = false;
    };
  }, [authenticated, currentUser, refreshTick]);

  const navigate = (next: string) => {
    if (next === 'mailbox') {
      if (!canAccessModule(currentUser, enabledModules, 'mailbox')) {
        notify('Tài khoản của bạn không có quyền truy cập Hộp thư đến', 'info');
        return;
      }
      openMailbox(null);
      return;
    }
    if (
      next === 'debts' ||
      next === 'credit-cards' ||
      next === 'wallets' ||
      next === 'savings' ||
      next === 'accounts' ||
      next === 'finance'
    ) {
      if (!canAccessModule(currentUser, enabledModules, 'finance')) {
        notify('Tài khoản của bạn không có quyền truy cập Tài chính & Ví', 'info');
        return;
      }
      if (next === 'debts') setFinanceSection('debts');
      else if (next === 'credit-cards') setFinanceSection('credit-cards');
      else if (next === 'wallets') setFinanceSection('wallets');
      else if (next === 'savings') setFinanceSection('savings');
      else if (next === 'accounts') setFinanceSection('accounts');
      window.location.hash = next === 'accounts' || next === 'wallets' || next === 'savings' ? 'finance' : next;
      setTab('finance');
      setOpenMailId(null);
      setSidebarOpen(false);
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    const safe = VALID_TABS.includes(next as ActiveTab) ? (next as ActiveTab) : 'dashboard';
    if (!canAccessModule(currentUser, enabledModules, safe)) {
      notify(
        isModuleEnabled(enabledModules, safe)
          ? 'Tài khoản của bạn không có quyền truy cập mục này'
          : 'Module này đang tắt trong Cài đặt cửa hàng → Quản lý Sidebar',
        'info',
      );
      return;
    }
    window.location.hash = safe;
    setTab(safe);
    setOpenMailId(null);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const openSettings = (section: SettingsSection = 'store') => {
    if (section === 'accounts') {
      setFinanceSection('accounts');
      navigate('finance');
      return;
    }
    setSettingsSection(section);
    navigate('settings');
  };

  const openGettingStartedGuide = () => {
    setSidebarOpen(false);
    setShowQuickGuideModal(true);
  };

  const openPrintForTransaction = (tx: TransactionRecord) => {
    if (!canAccessModule(currentUser, enabledModules, 'billing')) {
      notify('Tài khoản của bạn không có quyền in hoá đơn', 'info');
      return;
    }
    setPrintTx(tx);
    navigate('billing');
  };

  const triggerManualRefresh = async () => {
    setSyncing(true);
    try {
      const me = await api.authMe();
      setRuntimeOnline(true);
      if (!me.authenticated) {
        setAuthenticated(false);
        return;
      }
      setRefreshTick((n) => n + 1);
      setLastSyncClock(formatClock(new Date()));
      notify('Đã cập nhật dữ liệu mới nhất', 'info');
    } catch {
      setRuntimeOnline(false);
      notify('Chưa kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session state even if network logout fails
    } finally {
      setAuthenticated(false);
      setAuthMethod(null);
      setUserEmail(null);
      setCurrentUser(null);
      setGeneratedPassword(null);
      setInspectTxId(null);
      setPrintTx(null);
      setOpenMailId(null);
      setLastRealtimeTx(null);
      setCounterDraft(null);
      setPendingTxAction(null);
      notify('Đã đăng xuất');
    }
  };

  const handleInstallApp = async () => {
    if (pwa.canInstallNative) {
      const outcome = await pwa.triggerInstall();
      if (outcome === 'accepted') {
        notify(`Đã cài ${appTitle} thành ứng dụng trên thiết bị của bạn`);
      }
      return;
    }
    if (pwa.isIosInstallable) {
      setShowIosInstallHint((v) => !v);
    }
  };

  if (invalidHash) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <ErrorView
          status={404}
          path={`/#${invalidHash}`}
          appTitle={appTitle}
          onGoHome={() => {
            window.location.hash = '#dashboard';
            setInvalidHash(null);
            setTab('dashboard');
          }}
        />
      </Suspense>
    );
  }

  if (miniAppBlockedReason) {
    return (
      <main className="login-screen" aria-label="Truy cập bị chặn">
        <div
          className="auth-loading-card"
          role="alert"
          style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center', maxWidth: 420 }}
        >
          <strong style={{ fontSize: 18, color: 'var(--danger, #c62828)' }}>
            Truy cập bị chặn
          </strong>
          <p className="panel-sub" style={{ margin: 0, lineHeight: 1.55 }}>
            {miniAppBlockedReason}
          </p>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
            Vui lòng liên hệ quản trị viên nếu bạn cần mở lại quyền truy cập.
          </p>
        </div>
      </main>
    );
  }

  if (checkingAuth) {
    return (
      <main className="login-screen" aria-busy="true" aria-label="Đang kiểm tra phiên đăng nhập">
        <div className="auth-loading-card">
          <div className="skeleton" style={{ width: 180, height: 22 }} />
          <div className="skeleton" style={{ width: '100%', height: 42, marginTop: 18 }} />
          <div className="skeleton" style={{ width: '76%', height: 16, marginTop: 12 }} />
        </div>
      </main>
    );
  }

  if (!authenticated && authCheckError) {
    return (
      <main className="login-screen" aria-label="Lỗi kết nối máy chủ">
        <div className="auth-loading-card" role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <strong>Không thể kiểm tra phiên đăng nhập</strong>
          <p className="panel-sub" style={{ margin: 0 }}>{authCheckError}</p>
          <button type="button" className="btn btn-primary" onClick={() => void checkSession(false)}>
            Thử lại
          </button>
        </div>
      </main>
    );
  }

  if (!authenticated) {
    return (
        <LoginView
          appTitle={appTitle}
          passwordConfigured={passwordConfigured}
          turnstileSiteKey={turnstileSiteKey}
          generatedPassword={generatedPassword}
          googleAuthEnabled={googleAuthEnabled}
          googleClientId={googleClientId}
          onDismissGeneratedPassword={() => setGeneratedPassword(null)}
          onSuccess={() => checkSession(true)}
        />
    );
  }

  const navItemCatalog: Record<SidebarItemId, { key: ActiveTab; label: string; icon: React.ReactNode }> = {
    dashboard: { key: 'dashboard', label: 'Tổng quan', icon: <LayoutDashboard size={16} strokeWidth={1.85} aria-hidden="true" /> },
    orders: { key: 'orders', label: 'Link thu tiền', icon: <Link2 size={16} strokeWidth={1.85} aria-hidden="true" /> },
    vietqr: { key: 'vietqr', label: 'Tạo mã QR', icon: <QrCode size={16} strokeWidth={1.85} aria-hidden="true" /> },
    qrdisplay: { key: 'qrdisplay', label: 'QR tại quầy', icon: <Monitor size={16} strokeWidth={1.85} aria-hidden="true" /> },
    billing: { key: 'billing', label: 'In hoá đơn', icon: <Printer size={16} strokeWidth={1.85} aria-hidden="true" /> },
    voice: { key: 'voice', label: 'Loa đọc tiền về', icon: <Volume2 size={16} strokeWidth={1.85} aria-hidden="true" /> },
    transactions: { key: 'transactions', label: 'Lịch sử giao dịch', icon: <ListOrdered size={16} strokeWidth={1.85} aria-hidden="true" /> },
    finance: { key: 'finance', label: 'Tài chính & Ví', icon: <Wallet size={16} strokeWidth={1.85} aria-hidden="true" /> },
    precious: { key: 'precious', label: 'Sổ Vàng & Bạc', icon: <Coins size={16} strokeWidth={1.85} aria-hidden="true" /> },
    events: { key: 'events', label: 'Hiếu Hỉ & Lịch Âm', icon: <CalendarHeart size={16} strokeWidth={1.85} aria-hidden="true" /> },
    inbound: { key: 'inbound', label: 'Kết nối nhận tin', icon: <Inbox size={16} strokeWidth={1.85} aria-hidden="true" /> },
    parser: { key: 'parser', label: 'Universal Parser', icon: <FlaskConical size={16} strokeWidth={1.85} aria-hidden="true" /> },
    mailbox: { key: 'mailbox', label: 'Hộp thư đến', icon: <Mail size={16} strokeWidth={1.85} aria-hidden="true" /> },
    webhooks: { key: 'webhooks', label: 'Webhook & API Mở', icon: <Webhook size={16} strokeWidth={1.85} aria-hidden="true" /> },
    mcp: { key: 'mcp', label: 'Trợ lý AI (MCP)', icon: <Bot size={16} strokeWidth={1.85} aria-hidden="true" /> },
    settings: { key: 'settings', label: 'Cài đặt cửa hàng', icon: <Settings size={16} strokeWidth={1.85} aria-hidden="true" /> },
  };

  const navGroups = sidebarLayout.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.items.map((id) => navItemCatalog[id]).filter(Boolean),
  }));

  const activeMeta = TAB_META[tab];
  const soundActive = voicePrefs.chimeEnabled || voicePrefs.voiceEnabled;

  return (
    <div className={`app-shell${mobileQuickNavHidden ? ' hide-quick-nav' : ''}`}>
      <a href="#main-workspace" className="skip-link">
        Chuyển tới nội dung chính
      </a>

      <div
        className={`sidebar-backdrop${sidebarOpen ? ' is-open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside
        id="primary-sidebar"
        className={`sidebar no-print${sidebarOpen ? ' is-open' : ''}`}
        aria-label="Điều hướng chính"
      >
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">
            <ShieldCheck size={18} strokeWidth={2.1} />
          </span>
          <div className="brand-copy">
            <div className="brand-title">{appTitle}</div>
            <div className="brand-sub">Sổ thu chi &amp; Báo đơn tự động</div>
          </div>
          <button
            type="button"
            className="sidebar-mobile-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Đóng menu điều hướng"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Danh mục chức năng">
          {navGroups
            .map((group) => ({
              ...group,
              items: group.items.filter((item) => canAccessModule(currentUser, enabledModules, item.key)),
            }))
            .filter((group) => group.items.length > 0)
            .map((group) => (
            <div key={group.id} className="nav-group" role="group" aria-label={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((item) => {
                const active = tab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`nav-btn${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navigate(item.key)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          {!pwa.isStandalone && (pwa.canInstallNative || pwa.isIosInstallable) && (
            <>
              <button
                type="button"
                className="nav-btn pwa-install-btn"
                onClick={() => void handleInstallApp()}
              >
                <Download size={16} strokeWidth={1.85} aria-hidden="true" />
                <span>Cài ứng dụng về máy</span>
              </button>
              {showIosInstallHint && pwa.isIosInstallable && (
                <div className="pwa-install-hint" role="note">
                  Trên Safari iPhone/iPad: bấm nút <strong>Chia sẻ</strong> bên dưới rồi chọn{' '}
                  <strong>Thêm vào Màn hình chính</strong>.
                </div>
              )}
            </>
          )}
          {(currentUser || userEmail || accessEmail) && (
            <div
              className="rail-email-pill"
              title={
                currentUser
                  ? `${currentUser.display_name} (${USER_ROLE_LABELS[currentUser.role] || currentUser.role})`
                  : userEmail || accessEmail || ''
              }
            >
              <Database size={13} aria-hidden="true" />
              <span>
                {currentUser && !currentUser.is_owner
                  ? `${currentUser.display_name} · ${USER_ROLE_LABELS[currentUser.role] || currentUser.role}`
                  : userEmail || accessEmail || (currentUser ? currentUser.display_name : '')}
              </span>
            </div>
          )}
          <button
            type="button"
            className="nav-btn"
            onClick={openGettingStartedGuide}
            title="Xem hướng dẫn sử dụng"
          >
            <HelpCircle size={16} strokeWidth={1.85} aria-hidden="true" />
            <span>Hướng dẫn</span>
          </button>
          <button
            type="button"
            className="nav-btn"
            onClick={() => {
              setSidebarOpen(false);
              setShowQuickNavModal(true);
            }}
          >
            <SlidersHorizontal size={16} strokeWidth={1.85} aria-hidden="true" />
            <span>Tuỳ chỉnh thanh nhanh</span>
          </button>
          <div
            className="nav-btn"
            style={{ cursor: 'default', pointerEvents: 'none', opacity: 0.78 }}
          >
            <Sparkles size={15} strokeWidth={1.85} aria-hidden="true" />
            <span className="mono" style={{ fontSize: '12.5px' }}>Phiên bản v{APP_VERSION}</span>
          </div>
          <button type="button" className="nav-btn nav-btn-logout" onClick={() => void handleLogout()}>
            <LogOut size={16} strokeWidth={1.85} aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="workspace-topbar no-print">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-sm mobile-menu-trigger"
              onClick={() => setSidebarOpen(true)}
              aria-expanded={sidebarOpen}
              aria-controls="primary-sidebar"
              aria-label="Mở menu điều hướng"
            >
              <Menu size={16} aria-hidden="true" />
              <span>Menu</span>
            </button>
            <div className="topbar-context">
              <span className="topbar-section-name">{activeMeta.label}</span>
              <span className="topbar-sep" aria-hidden="true">/</span>
              <span className="topbar-section-desc">{activeMeta.shortDesc}</span>
            </div>
          </div>

          <div className="topbar-right">
            <div
              className={`runtime-pill${runtimeOnline ? ' is-online' : ' is-offline'}`}
              title={`${
                realtimeStatus === 'live'
                  ? 'Đang nhận thông báo tiền về trực tiếp'
                  : 'Trạng thái kết nối máy chủ'
              } · Đồng bộ gần nhất: ${lastSyncClock}`}
            >
              <span className="status-dot" aria-hidden="true" />
              <span>
                {!runtimeOnline ? 'Mất kết nối' : realtimeStatus === 'live' ? 'Trực tiếp' : 'Đang hoạt động'}
              </span>
              {realtimeStatus === 'live' && <Radio size={12} aria-hidden="true" />}
              <LiveClock />
            </div>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void toggleQuickSound()}
              aria-label={soundActive ? 'Tắt loa báo tiền về' : 'Bật loa báo tiền về'}
              title={soundActive ? 'Đang bật chuông/loa tiền về (bấm để tắt)' : 'Bấm để bật loa đọc tiền về'}
            >
              {soundActive ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />}
            </button>

            <ThemePicker />

            <button
              type="button"
              className="btn btn-sm"
              onClick={openGettingStartedGuide}
              aria-label="Hướng dẫn sử dụng"
              title="Hướng dẫn sử dụng"
            >
              <HelpCircle size={14} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="btn btn-sm topbar-refresh-btn"
              onClick={() => void triggerManualRefresh()}
              disabled={syncing}
              aria-label={syncing ? 'Đang tải lại dữ liệu' : 'Làm mới dữ liệu'}
              title="Tải lại dữ liệu giao dịch mới nhất"
            >
              <RefreshCw size={14} className={syncing ? 'spin-icon' : ''} aria-hidden="true" />
              <span>{syncing ? 'Đang tải...' : 'Làm mới'}</span>
            </button>
          </div>
        </header>

        {!pwa.isOnline && (
          <div className="offline-banner no-print" role="status">
            <WifiOff size={15} aria-hidden="true" />
            <span>
              Đang ngoại tuyến — giao diện vẫn mở bình thường, dữ liệu mới sẽ đồng bộ ngay khi có mạng.
            </span>
          </div>
        )}

        <main id="main-workspace" className="page-container" tabIndex={-1}>
          <ErrorBoundary activeTab={tab}>
            <Suspense fallback={<RouteFallback />}>
            {tab === 'dashboard' && (
              <DashboardView
                refreshTrigger={refreshTick}
                enabledModules={enabledModules}
                onNavigate={navigate}
                onInspectTransaction={(id) => setInspectTxId(id)}
              />
            )}
            {tab === 'transactions' && (
              <TransactionsView
                refreshTrigger={refreshTick}
                onInspectTransaction={(id) => setInspectTxId(id)}
                pendingAction={pendingTxAction}
                onActionConsumed={() => setPendingTxAction(null)}
              />
            )}
            {tab === 'orders' && (
              <PaymentLinksView
                refreshTrigger={refreshTick}
                onNavigate={navigate}
                onOpenSettings={openSettings}
              />
            )}
            {tab === 'vietqr' && (
              <VietQrView
                appTitle={appTitle}
                refreshTrigger={refreshTick}
                onNavigate={navigate}
                onOpenSettings={openSettings}
              />
            )}
            {tab === 'qrdisplay' && (
              <QrDisplayView
                appTitle={appTitle}
                refreshTrigger={refreshTick}
                realtimeStatus={realtimeStatus}
                lastRealtimeTx={lastRealtimeTx}
                initialOrder={counterDraft}
                onConsumeInitialOrder={() => setCounterDraft(null)}
                onPrintTransaction={openPrintForTransaction}
                onOpenSettings={openSettings}
              />
            )}
            {tab === 'voice' && (
              <VoiceAnnouncerView
                refreshTrigger={refreshTick}
                realtimeStatus={realtimeStatus}
                lastRealtimeTx={lastRealtimeTx}
                googleTtsConfigured={edgeCapabilities?.google_tts_configured}
                onPrintTransaction={openPrintForTransaction}
                onOpenSettings={openSettings}
              />
            )}
            {tab === 'billing' && (
              <ReceiptPrinterView
                appTitle={appTitle}
                refreshTrigger={refreshTick}
                initialTransaction={printTx}
                lastRealtimeTx={lastRealtimeTx}
                onClearInitialTransaction={() => setPrintTx(null)}
                onPushToCounterQr={(draft) => {
                  setCounterDraft(draft);
                  navigate('qrdisplay');
                }}
                onNavigateToOrders={() => navigate('orders')}
                onOpenSettings={openSettings}
              />
            )}
            {tab === 'inbound' && (
              <InboundView
                refreshTrigger={refreshTick}
                onNavigate={navigate}
                onOpenMail={(id) => openMailbox(id)}
                onTransactionCreated={() => {
                  setRefreshTick((n) => n + 1);
                  setLastSyncClock(formatClock(new Date()));
                }}
              />
            )}
            {tab === 'parser' && (
              <UniversalParserView
                refreshTrigger={refreshTick}
                onTransactionCreated={() => {
                  setRefreshTick((n) => n + 1);
                  setLastSyncClock(formatClock(new Date()));
                }}
              />
            )}
            {tab === 'mailbox' && (
              <MailboxView
                refreshTrigger={refreshTick}
                selectedId={openMailId}
                onSelectMail={(id) => openMailbox(id)}
                onInspectTransaction={(id) => setInspectTxId(id)}
                onNavigate={navigate}
              />
            )}
            {tab === 'precious' && <PreciousAssetsView refreshTrigger={refreshTick} />}
            {tab === 'events' && (
              <EventsCalendarView
                refreshTrigger={refreshTick}
                onInspectTransaction={(id) => setInspectTxId(id)}
                onDataChanged={() => {
                  setRefreshTick((n) => n + 1);
                  setLastSyncClock(formatClock(new Date()));
                }}
              />
            )}
            {(tab === 'finance' || tab === 'credit-cards' || tab === 'debts') && (
              <FinanceHubView
                refreshTrigger={refreshTick}
                initialSection={financeSection}
                onSectionChange={(sec) => setFinanceSection(sec)}
                onTransactionCreated={() => {
                  setRefreshTick((n) => n + 1);
                  setLastSyncClock(formatClock(new Date()));
                }}
                onInspectTransaction={(id) => setInspectTxId(id)}
                onAccountsChanged={() => {
                  setRefreshTick((n) => n + 1);
                  void checkSession(true);
                }}
                notify={notify}
              />
            )}
            {tab === 'webhooks' && (
              <WebhooksView
                refreshTrigger={refreshTick}
                onOpenTelegramSettings={() => openSettings('telegram')}
              />
            )}
            {tab === 'mcp' && (
              <McpControlView
                refreshTrigger={refreshTick}
                onMutated={() => setRefreshTick((n) => n + 1)}
              />
            )}
            {tab === 'settings' && (
              <SettingsView
                refreshTrigger={refreshTick}
                edgeCapabilities={edgeCapabilities}
                accessEmail={accessEmail}
                authMethod={authMethod}
                userEmail={userEmail}
                currentUser={currentUser}
                passwordSource={passwordSource}
                initialSection={settingsSection}
                onSettingsSaved={() => {
                  setRefreshTick((n) => n + 1);
                  void checkSession(true);
                }}
                onNavigate={navigate}
                onOpenQuickNavModal={() => openSettings('navigation')}
                onQuickNavSaved={(next, nextHidden) => {
                  setMobileQuickNav(next);
                  setMobileQuickNavHidden(nextHidden);
                  setRefreshTick((n) => n + 1);
                }}
                onFloatingQuickNavSaved={(next, nextHidden, nextLayout, nextShowCustomize) => {
                  setFloatingQuickNav(next);
                  setFloatingQuickNavHidden(nextHidden);
                  setFloatingQuickNavLayout(nextLayout);
                  if (typeof nextShowCustomize === 'boolean') {
                    setFloatingQuickNavShowCustomize(nextShowCustomize);
                  }
                  setRefreshTick((n) => n + 1);
                }}
              />
            )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Quick Navigation Icon Map + Bottom Bar + Draggable Floating Quick Button */}
      {(() => {
        const iconMap: Record<MobileQuickNavTabId, React.ReactNode> = {
          quick_tx: <PlusCircle size={18} strokeWidth={2} aria-hidden="true" />,
          scan_bill: <Camera size={18} strokeWidth={2} aria-hidden="true" />,
          dashboard: <LayoutDashboard size={18} strokeWidth={1.9} aria-hidden="true" />,
          transactions: <ListOrdered size={18} strokeWidth={1.9} aria-hidden="true" />,
          finance: <Wallet size={18} strokeWidth={1.9} aria-hidden="true" />,
          precious: <Coins size={18} strokeWidth={1.9} aria-hidden="true" />,
          events: <CalendarHeart size={18} strokeWidth={1.9} aria-hidden="true" />,
          orders: <Link2 size={18} strokeWidth={1.9} aria-hidden="true" />,
          vietqr: <QrCode size={18} strokeWidth={1.9} aria-hidden="true" />,
          qrdisplay: <Monitor size={18} strokeWidth={1.9} aria-hidden="true" />,
          billing: <Printer size={18} strokeWidth={1.9} aria-hidden="true" />,
          voice: <Volume2 size={18} strokeWidth={1.9} aria-hidden="true" />,
          inbound: <Inbox size={18} strokeWidth={1.9} aria-hidden="true" />,
          parser: <FlaskConical size={18} strokeWidth={1.9} aria-hidden="true" />,
          mailbox: <Mail size={18} strokeWidth={1.9} aria-hidden="true" />,
          webhooks: <Webhook size={18} strokeWidth={1.9} aria-hidden="true" />,
          mcp: <Bot size={18} strokeWidth={1.9} aria-hidden="true" />,
          settings: <Settings size={18} strokeWidth={1.9} aria-hidden="true" />,
          menu: <Menu size={18} strokeWidth={1.9} aria-hidden="true" />,
        };
        const handleQuickNavAction = (id: MobileQuickNavTabId) => {
          if (id === 'menu') {
            setSidebarOpen(true);
            return;
          }
          if (id === 'quick_tx') {
            setPendingTxAction({ kind: 'manual', seq: Date.now() });
            navigate('transactions');
            return;
          }
          if (id === 'scan_bill') {
            setPendingTxAction({ kind: 'scan_bill', seq: Date.now() });
            navigate('transactions');
            return;
          }
          navigate(id);
        };
        const visibleMobileQuickNav = mobileQuickNav.filter(
          (item) => item.id === 'menu' || isQuickActionNavId(item.id) || canAccessModule(currentUser, enabledModules, item.id),
        );
        const visibleFloatingQuickNav = floatingQuickNav.filter(
          (item) => item.id === 'menu' || isQuickActionNavId(item.id) || canAccessModule(currentUser, enabledModules, item.id),
        );
        const isCurrentInQuickBar = visibleMobileQuickNav.some(
          (item) => item.id !== 'menu' && !isQuickActionNavId(item.id) && item.id === tab,
        );
        const showBottomBar = !mobileQuickNavHidden && visibleMobileQuickNav.length > 0;
        return (
          <>
            {showBottomBar && (
              <nav
                className="mobile-bottom-nav no-print"
                aria-label="Điều hướng nhanh trên điện thoại"
                style={{ gridTemplateColumns: `repeat(${visibleMobileQuickNav.length}, minmax(0, 1fr))` }}
              >
                {visibleMobileQuickNav.map((item) => {
                  if (item.id === 'menu') {
                    return (
                      <button
                        key="menu"
                        type="button"
                        className={`mobile-tab-btn${sidebarOpen || !isCurrentInQuickBar ? ' is-active' : ''}`}
                        aria-expanded={sidebarOpen}
                        aria-controls="primary-sidebar"
                        onClick={() => handleQuickNavAction('menu')}
                      >
                        {iconMap.menu}
                        <span>{resolveMobileQuickNavLabel(item)}</span>
                      </button>
                    );
                  }
                  const active = !isQuickActionNavId(item.id) && tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`mobile-tab-btn${active ? ' is-active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleQuickNavAction(item.id)}
                    >
                      {iconMap[item.id]}
                      <span>{resolveMobileQuickNavLabel(item)}</span>
                    </button>
                  );
                })}
              </nav>
            )}

            {!floatingQuickNavHidden && visibleFloatingQuickNav.length > 0 && (
              <FloatingQuickButton
                items={visibleFloatingQuickNav}
                layout={floatingQuickNavLayout}
                showCustomize={floatingQuickNavShowCustomize}
                activeTab={tab}
                hasBottomBar={showBottomBar}
                iconMap={iconMap}
                onSelect={handleQuickNavAction}
                onConfigure={() => setShowFloatingQuickNavModal(true)}
              />
            )}
          </>
        );
      })()}

      <QuickGuideModal
        open={showQuickGuideModal}
        appTitle={appTitle}
        onClose={() => setShowQuickGuideModal(false)}
        onNavigate={(nextTab) => navigate(nextTab)}
        onOpenSettings={(section) => openSettings(section)}
      />

      <Suspense fallback={null}>
        {showQuickNavModal && (
          <MobileQuickNavModal
            open={showQuickNavModal}
            items={mobileQuickNav}
            hidden={mobileQuickNavHidden}
            enabledModules={enabledModules}
            onClose={() => setShowQuickNavModal(false)}
            onSaved={(next, nextHidden) => {
              setMobileQuickNav(next);
              setMobileQuickNavHidden(nextHidden);
              setRefreshTick((n) => n + 1);
            }}
          />
        )}
        {showFloatingQuickNavModal && (
          <MobileQuickNavModal
            open={showFloatingQuickNavModal}
            variant="floating"
            items={floatingQuickNav}
            hidden={floatingQuickNavHidden}
            layout={floatingQuickNavLayout}
            showCustomize={floatingQuickNavShowCustomize}
            enabledModules={enabledModules}
            onClose={() => setShowFloatingQuickNavModal(false)}
            onSaved={(next, nextHidden, nextLayout, nextShowCustomize) => {
              setFloatingQuickNav(next);
              setFloatingQuickNavHidden(nextHidden);
              if (nextLayout) setFloatingQuickNavLayout(nextLayout);
              if (typeof nextShowCustomize === 'boolean') {
                setFloatingQuickNavShowCustomize(nextShowCustomize);
              }
              setRefreshTick((n) => n + 1);
            }}
          />
        )}
        {inspectTxId !== null && (
          <TransactionDetailDrawer
            transactionId={inspectTxId}
            refreshTrigger={refreshTick}
            onClose={() => setInspectTxId(null)}
            onNavigate={navigate}
            onPrintTransaction={isModuleEnabled(enabledModules, 'billing') ? openPrintForTransaction : undefined}
            onChanged={() => {
              setRefreshTick((n) => n + 1);
              setLastSyncClock(formatClock(new Date()));
            }}
          />
        )}
      </Suspense>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const backdrops = Array.from(document.querySelectorAll<HTMLElement>('.modal-backdrop'));
      if (backdrops.length === 0) return;
      let top = backdrops[backdrops.length - 1];
      let maxZ = -Infinity;
      for (const el of backdrops) {
        const z = Number.parseInt(window.getComputedStyle(el).zIndex, 10);
        const effZ = Number.isNaN(z) ? 0 : z;
        if (effZ >= maxZ) {
          maxZ = effZ;
          top = el;
        }
      }
      top.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const publicPayMatch = pathname.match(/^\/pay\/([a-zA-Z0-9_-]{4,32})\/?$/);
  const staffMatch = pathname.match(/^\/staff\/([a-zA-Z0-9_-]{8,128})\/?$/);
  const docsMatch = pathname.match(/^\/docs\/?$/);
  const privacyMatch = pathname.match(/^\/(?:chinh-sach-bao-mat|privacy)\/?$/);
  const errorMatch = pathname.match(/^\/error\/?$/);
  const rootMatch = pathname === '/' || pathname === '/index.html';

  if (errorMatch) {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const rawCode = Number(params.get('code'));
    const status = Number.isInteger(rawCode) && rawCode >= 400 && rawCode <= 599 ? rawCode : 404;
    const errPath = params.get('path') || pathname;
    return (
      <ToastProvider>
        <Suspense fallback={<RouteFallback />}>
          <ErrorView status={status} path={errPath} />
        </Suspense>
      </ToastProvider>
    );
  }

  if (privacyMatch) {
    return (
      <ToastProvider>
        <Suspense fallback={<RouteFallback />}>
          <PrivacyPolicyView />
        </Suspense>
      </ToastProvider>
    );
  }

  if (docsMatch) {
    return (
      <ToastProvider>
        <Suspense fallback={<RouteFallback />}>
          <ApiDocsView />
        </Suspense>
      </ToastProvider>
    );
  }

  if (publicPayMatch) {
    return (
      <ToastProvider>
        <Suspense fallback={<RouteFallback />}>
          <PublicCheckoutView slug={publicPayMatch[1]} />
        </Suspense>
      </ToastProvider>
    );
  }

  if (staffMatch) {
    return (
      <ToastProvider>
        <Suspense fallback={<RouteFallback />}>
          <StaffPortalView staffToken={staffMatch[1]} />
        </Suspense>
      </ToastProvider>
    );
  }

  if (!rootMatch) {
    return (
      <ToastProvider>
        <Suspense fallback={<RouteFallback />}>
          <ErrorView status={404} path={pathname} />
        </Suspense>
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <WorkspaceShell />
    </ToastProvider>
  );
}
