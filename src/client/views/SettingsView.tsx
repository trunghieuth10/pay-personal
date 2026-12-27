import { PasskeySettings } from '../components/PasskeySettings';
import { TelegramMenuCustomizer } from '../components/TelegramMenuCustomizer';
import {
  DEFAULT_TELEGRAM_MENU_BUTTONS,
  normalizeTelegramMenuButtons,
  normalizeTelegramMenuColumns,
  type TelegramMenuButtonId,
} from '../../shared/telegram-menu';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CalendarHeart,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Landmark,
  Laptop,
  Lock,
  LogOut,
  Palette,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Send,
  Shield,
  SlidersHorizontal,
  ShoppingBag,
  Activity,
  Coins,
  FolderTree,
  ShieldAlert,
  Sparkles,
  Star,
  Store,
  Mail,
  Trash2,
  Upload,
  Users,
  Volume2,
  Camera,
  X,
  Zap,
} from 'lucide-react';
import { findInvalidDomainTokens, isLocalDevHost, isRequestHostAllowed, normalizeDomainHost, parseAllowedDomains, validateDomainLockConfig } from '../../shared/allowed-domains';
import { encryptBackupPayload, isEncryptedBackupEnvelope } from '../../shared/backup-crypto';
import { parseSqlBackupToPayload, serializeBackupToSql } from '../../shared/sql-backup';
import { gzipCompress, gzipDecompressText, isGzipBytes } from '../../shared/backup-compression';
import {
  AI_PROMPT_DEFINITIONS,
  resolveAiPrompt,
  sanitizeAiPromptByKey,
  type AiPromptKey,
} from '../../shared/ai-prompts';
import { parseInboundFilterConfig } from '../../shared/inbound-filter';
import {
  ALL_MODULE_IDS,
  normalizeEnabledModules,
  type ToggleableModuleId,
} from '../../shared/modules';
import {
  normalizeSidebarLayout,
  type SidebarGroupConfig,
} from '../../shared/sidebar-layout';
import { MobileQuickNavEditor } from '../components/MobileQuickNavModal';
import { SidebarManagerPanel } from '../components/SidebarManagerPanel';
import { TotpMfaSettings } from '../components/TotpMfaSettings';
import { UsersManagerPanel } from '../components/UsersManagerPanel';
import { hasPermission, type AuthUserProfile } from '../../shared/rbac';
import type {
  AiProviderMode,
  BankAccountRecord,
  BillSeqMode,
  CatalogFieldMapping,
  CatalogItem,
  CatalogMappingPreset,
  EdgeCapabilities,
  ParsedTransactionResult,
  BackupValidationResult,
  FullBackupPayload,
  ReceiptDividerStyle,
  S3BackupItem,
  ReceiptFontStyle,
  ReceiptLogoShape,
  ReceiptStyleConfig,
  ReportExcludeRule,
  TelegramHiddenRoutingMode,
} from '../../shared/types';
import { DEFAULT_AUTHORIZED_EMAIL_SENDERS, VIETQR_BANKS } from '../../shared/banks';
import { normalizeAccountNumber } from '../../shared/vietqr';
import {
  buildCatalogAiPrompts,
  CATALOG_MAPPING_PRESETS,
  DEFAULT_CATALOG_MAPPING,
  DEFAULT_RECEIPT_STYLE,
  formatBillCode,
  parseQuickMenuLines,
  sanitizeBillPrefix,
  sanitizeCatalogMapping,
} from '../../shared/catalog';
import {
  downscaleImageToLogoDataUrl,
  generatePresetLogoPngDataUrl,
  getReceiptTemplateMeta,
  PRESET_LOGO_EMBLEMS,
  RECEIPT_ACCENT_SWATCHES,
  RECEIPT_TEMPLATES,
  resolveEffectiveStyle,
  type ReceiptTemplateMeta,
} from '../receipt-templates';
import {
  describeBackupSchedule,
  validateCronExpression,
  type BackupAutoTarget,
  type BackupScheduleMode,
} from '../../shared/backup-schedule';
import { formatVND } from '../../shared/vietqr';
import { ResetDataPanel } from '../components/ResetDataPanel';
import { normalizeFloatingQuickNav, normalizeFloatingQuickNavLayout, normalizeMobileQuickNav, resolveMobileQuickNavLabel, type FloatingQuickNavLayout, type MobileQuickNavItem } from '../../shared/mobile-quick-nav';
import {
  CHART_IMAGE_PRESETS,
  DEFAULT_CHART_IMAGE_SCALE,
  getChartImageDimensions,
  normalizeChartImageScale,
  parseChartImageQualityInput,
} from '../../shared/report-charts';
import { amountToVietnameseWords, buildTransactionTtsPrompt } from '../../shared/vn-speech';
import {
  api,
  type AdminAuthMethod,
  type AdminPasswordSource,
  type AdminSessionRecord,
  type AppSettingsWithOtter,
} from '../api';
import {
  getVietnameseVoices,
  playTingTingSound,
  speakVietnamese,
  subscribeVietnameseVoices,
  unlockAudioEngine,
  type NativeVoiceOption,
} from '../audio';
import { CopyButton, useToast } from '../components/Toast';
import { fileToBoundedDataUrl } from '../push';
import {
  VOICE_PREFS_EVENT,
  loadVoicePrefs,
  saveVoicePrefs,
  type SpeechEngineMode,
  type VoicePrefs,
} from '../realtime';

export type SettingsSection =
  | 'store'
  | 'navigation'
  | 'receipt'
  | 'telegram'
  | 'voice'
  | 'inbound'
  | 'ai'
  | 'staff'
  | 'backup'
  | 'reset'
  | 'security'
  | 'categories'
  | 'report_rules'
  | 'precious'
  | 'events'
  | 'devices'
  | 'audit'
  | 'status'
  | 'accounts'
  | 'alerts'
  | 'parser';

type NormalizedSettingsTab =
  | 'store'
  | 'receipt'
  | 'navigation'
  | 'voice'
  | 'telegram'
  | 'inbound'
  | 'ai'
  | 'categories'
  | 'report_rules'
  | 'precious'
  | 'events'
  | 'staff'
  | 'security'
  | 'devices'
  | 'audit'
  | 'backup'
  | 'status'
  | 'reset';

const SETTINGS_TAB_TITLES: Record<NormalizedSettingsTab, { title: string; subtitle: string }> = {
  store: { title: 'Cửa hàng & QR', subtitle: 'Thương hiệu, thông tin hộ kinh doanh, pháp lý /pay/:slug và lời nhắc dưới mã QR quầy.' },
  receipt: { title: 'Hoá đơn & Thực đơn', subtitle: 'Số hoá đơn mặc định, danh mục món, mẫu in K80, logo và ghi chú hoá đơn.' },
  navigation: { title: 'Điều hướng & Giao diện', subtitle: 'Tùy chỉnh Sidebar máy tính, thanh điều hướng nhanh điện thoại và nút nổi.' },
  voice: { title: 'Loa & Chuông', subtitle: 'Âm báo ting ting và giọng đọc số tiền về (tự lưu riêng trên thiết bị này).' },
  telegram: { title: 'Telegram Bot', subtitle: 'Kết nối Bot báo thu chi, phân luồng giao dịch ẩn, menu bot và chất lượng ảnh biểu đồ.' },
  inbound: { title: 'Email & Mã đơn', subtitle: 'Từ khoá nhận diện mã đơn hàng, lọc email ngân hàng và danh sách người gửi hợp lệ.' },
  ai: { title: 'AI & Prompts', subtitle: 'Nhà cung cấp AI, API key, chọn model, system prompts và thử nghiệm nhận diện.' },
  categories: { title: 'Danh mục thu chi', subtitle: 'Phân cấp nhóm thu chi, chọn icon/màu, quy tắc tự gắn danh mục và ngân sách theo tháng.' },
  report_rules: { title: 'Ẩn khỏi báo cáo', subtitle: 'Quy tắc loại trừ giao dịch nội bộ/không tính doanh thu khỏi thống kê.' },
  precious: { title: 'Vàng & Ngoại tệ', subtitle: 'Tần suất cập nhật giá tự động và liên kết cấu hình báo giá Telegram.' },
  events: { title: 'Hiếu Hỉ & Lịch Âm', subtitle: 'Bật/tắt nhắc lịch Giỗ, Tết, sinh nhật qua Telegram và đồng bộ Google / Samsung Calendar.' },
  staff: { title: 'Nhân viên & Quyền', subtitle: 'Quản lý nhiều tài khoản đăng nhập (RBAC) và cổng Thu ngân /staff/...' },
  security: { title: 'Đăng nhập & 2FA', subtitle: 'Mật khẩu quản trị, Passkey, xác thực TOTP 6 số và đăng nhập Google.' },
  devices: { title: 'Thiết bị & Khoá', subtitle: 'Phiên trình duyệt đang đăng nhập, khoá tên miền và khoá API/HMAC kết nối điện thoại.' },
  audit: { title: 'Nhật ký kiểm toán', subtitle: 'Lịch sử bất biến các thao tác bảo mật và tài chính nhạy cảm.' },
  backup: { title: 'Sao lưu & Khôi phục', subtitle: 'Xuất/nhập JSON & SQL, kết nối S3/R2 và lịch sao lưu tự động.' },
  status: { title: 'Trạng thái hệ thống', subtitle: 'Theo dõi Cache Edge, RealtimeHub, Turnstile, Zero Trust và Trợ lý AI.' },
  reset: { title: 'Reset dữ liệu', subtitle: 'Vùng nguy hiểm — chỉ sử dụng khi cần xoá trắng dữ liệu để khởi tạo lại.' },
};

function normalizeSettingsSection(sec?: SettingsSection): NormalizedSettingsTab {
  if (sec === 'accounts' || sec === 'store' || !sec) return 'store';
  if (sec === 'alerts' || sec === 'telegram') return 'telegram';
  if (sec === 'parser' || sec === 'inbound') return 'inbound';
  return sec;
}

import {
  AI_MODEL_OPTIONS,
  AI_SAMPLE_MESSAGES,
  DEFAULT_QR_TAGS,
  OPENAI_PROVIDER_PRESETS,
  aiProviderLabel,
  authMethodLabel,
  formatSessionTime,
  previewChatCompletionsUrl,
  sameOriginLoose,
  splitDedupeWindow,
  summarizeUserAgent,
  toDedupeWindowSeconds,
  type DedupeTimeUnit,
  type OpenAiProviderPreset,
} from '../components/settings/constants';
import { AuditLogsPanel } from '../components/settings/AuditLogsPanel';
import CategoriesView from './CategoriesView';
import { StaffSettingsSection } from '../components/settings/StaffSettingsSection';
import { TelegramSettingsSection } from '../components/settings/TelegramSettingsSection';
import { TelegramUsersPanel } from '../components/settings/TelegramUsersPanel';
import { AiSettingsSection } from '../components/settings/AiSettingsSection';
import { BackupSettingsSection } from '../components/settings/BackupSettingsSection';
import { VoiceSettingsSection } from '../components/settings/VoiceSettingsSection';

export function SettingsView({
  refreshTrigger = 0,
  edgeCapabilities,
  accessEmail,
  authMethod = null,
  userEmail = null,
  currentUser = null,
  passwordSource,
  initialSection = 'accounts',
  onSettingsSaved,
  onNavigate,
  onOpenQuickNavModal,
  onQuickNavSaved,
  onFloatingQuickNavSaved,
}: {
  refreshTrigger?: number;
  edgeCapabilities?: EdgeCapabilities;
  accessEmail?: string | null;
  authMethod?: AdminAuthMethod | null;
  userEmail?: string | null;
  currentUser?: AuthUserProfile | null;
  passwordSource?: AdminPasswordSource;
  initialSection?: SettingsSection;
  onSettingsSaved?: () => void;
  onNavigate?: (tab: string) => void;
  onOpenQuickNavModal?: () => void;
  onQuickNavSaved?: (next: MobileQuickNavItem[], hidden: boolean) => void;
  onFloatingQuickNavSaved?: (next: MobileQuickNavItem[], hidden: boolean, layout: FloatingQuickNavLayout, showCustomize?: boolean) => void;
}) {
  const resolveDefaultSubTab = (section: SettingsSection): NormalizedSettingsTab => {
    const normalized = normalizeSettingsSection(section);
    if (
      currentUser &&
      !hasPermission(currentUser, 'settings.view') &&
      !hasPermission(currentUser, 'settings.manage') &&
      hasPermission(currentUser, 'users.manage')
    ) {
      return 'staff';
    }
    return normalized;
  };
  const [subTab, setSubTab] = useState<NormalizedSettingsTab>(() => resolveDefaultSubTab(initialSection));

  useEffect(() => {
    setSubTab(resolveDefaultSubTab(initialSection));
  }, [initialSection, currentUser]);

  // D1 Settings state
  const [settings, setSettings] = useState<AppSettingsWithOtter | null>(null);
  const [appTitleInput, setAppTitleInput] = useState('');
  const [enabledModules, setEnabledModules] = useState<ToggleableModuleId[]>(ALL_MODULE_IDS);
  const [sidebarLayout, setSidebarLayout] = useState<SidebarGroupConfig[]>(() => normalizeSidebarLayout(null));
  const [shopName, setShopName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [shopEmail, setShopEmail] = useState('');
  const [shopTaxId, setShopTaxId] = useState('');
  const [shopRefundPolicy, setShopRefundPolicy] = useState('');
  const [checkoutTaxNote, setCheckoutTaxNote] = useState('');
  const [publicMaskCustomerName, setPublicMaskCustomerName] = useState(true);
  const [searchDebounceMs, setSearchDebounceMs] = useState('250');
  const [dedupeWindowValue, setDedupeWindowValue] = useState('10');
  const [preciousCronMinutes, setPreciousCronMinutes] = useState('30');
  const [eventReminderEnabled, setEventReminderEnabled] = useState(true);
  const [eventReminderTime, setEventReminderTime] = useState('07:30');
  const [dedupeWindowUnit, setDedupeWindowUnit] = useState<DedupeTimeUnit>('minutes');
  const [backupIncludeSecrets, setBackupIncludeSecrets] = useState(true);
  const [backupPassword, setBackupPassword] = useState('');
  const [showBackupPassword, setShowBackupPassword] = useState(false);
  const [restorePassword, setRestorePassword] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [restorePreview, setRestorePreview] = useState<{
    fileName: string;
    encrypted: boolean;
    payload: FullBackupPayload | Record<string, unknown>;
    exported_at: string;
    counts: Record<string, number>;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreValidation, setRestoreValidation] = useState<BackupValidationResult | null>(null);
  const [validatingRestore, setValidatingRestore] = useState(false);
  const restoreFileInputRef = useRef<HTMLInputElement>(null);
  const [s3Endpoint, setS3Endpoint] = useState('');
  const [s3Region, setS3Region] = useState('auto');
  const [s3Bucket, setS3Bucket] = useState('');
  const [s3Prefix, setS3Prefix] = useState('finmark/');
  const [s3AccessKey, setS3AccessKey] = useState('');
  const [s3SecretKey, setS3SecretKey] = useState('');
  const [s3HasSecret, setS3HasSecret] = useState(false);
  const [showS3Secret, setShowS3Secret] = useState(false);
  const [s3Saving, setS3Saving] = useState(false);
  const [r2ApiToken, setR2ApiToken] = useState('');
  const [r2AutoBucket, setR2AutoBucket] = useState('finmark-backups');
  const [r2AutoBusy, setR2AutoBusy] = useState(false);
  const [s3Uploading, setS3Uploading] = useState(false);
  const [s3LoadingList, setS3LoadingList] = useState(false);
  const [s3Items, setS3Items] = useState<S3BackupItem[]>([]);
  const [s3RestoringKey, setS3RestoringKey] = useState<string | null>(null);
  const [r2Uploading, setR2Uploading] = useState(false);
  const [r2LoadingList, setR2LoadingList] = useState(false);
  const [r2Items, setR2Items] = useState<S3BackupItem[]>([]);
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(false);
  const [autoBackupTarget, setAutoBackupTarget] = useState<BackupAutoTarget>('s3');
  const [autoBackupMode, setAutoBackupMode] = useState<BackupScheduleMode>('daily');
  const [autoBackupInterval, setAutoBackupInterval] = useState('1');
  const [autoBackupTime, setAutoBackupTime] = useState('02:00');
  const [autoBackupDow, setAutoBackupDow] = useState(1);
  const [autoBackupDom, setAutoBackupDom] = useState(1);
  const [autoBackupCron, setAutoBackupCron] = useState('0 2 * * *');
  const [autoBackupIncludeSecrets, setAutoBackupIncludeSecrets] = useState(true);
  const [autoBackupFormat, setAutoBackupFormat] = useState<'json' | 'sql'>('json');
  const [autoBackupCompress, setAutoBackupCompress] = useState(true);
  const [autoBackupLastRunAt, setAutoBackupLastRunAt] = useState('');
  const [autoBackupLastStatus, setAutoBackupLastStatus] = useState('');
  const [autoBackupSaving, setAutoBackupSaving] = useState(false);
  const [retentionCount, setRetentionCount] = useState('7');
  const [retentionDays, setRetentionDays] = useState('7');
  const [autoBackupPassword, setAutoBackupPassword] = useState('');
  const [autoBackupHasPassword, setAutoBackupHasPassword] = useState(false);
  const [showAutoBackupPassword, setShowAutoBackupPassword] = useState(false);
  const [r2RestoringKey, setR2RestoringKey] = useState<string | null>(null);
  const [receiptFooter, setReceiptFooter] = useState('Cảm ơn Quý khách và hẹn gặp lại!');
  const [qrSubtitle, setQrSubtitle] = useState('Quét mã VietQR để thanh toán');
  const [qrPresetTags, setQrPresetTags] = useState<string[]>(DEFAULT_QR_TAGS);
  const [newQrTagInput, setNewQrTagInput] = useState('');

  // Bill Numbering & Product Catalog
  const [billPrefix, setBillPrefix] = useState('HD');
  const [billSeqMode, setBillSeqMode] = useState<BillSeqMode>('date_random');
  const [billNextSeq, setBillNextSeq] = useState(1);
  const [catalogApiUrl, setCatalogApiUrl] = useState('');
  const [catalogApiKey, setCatalogApiKey] = useState('');
  const [catalogMapping, setCatalogMapping] = useState<CatalogFieldMapping>(DEFAULT_CATALOG_MAPPING);
  const [showCatalogKey, setShowCatalogKey] = useState(false);
  const [catalogSourceMode, setCatalogSourceMode] = useState<'url' | 'paste_json'>('url');
  const [pastedAiJson, setPastedAiJson] = useState('');
  const [showMapperFields, setShowMapperFields] = useState(false);
  const [activeAiPromptTab, setActiveAiPromptTab] = useState<'api_endpoint' | 'google_sheets' | 'extract_or_mcp'>('api_endpoint');
  const [catalogPresetItems, setCatalogPresetItems] = useState<CatalogItem[]>([]);
  const [newMenuItemName, setNewMenuItemName] = useState('');
  const [newMenuItemPrice, setNewMenuItemPrice] = useState('');
  const [bulkMenuText, setBulkMenuText] = useState('');
  const [scanningMenuImage, setScanningMenuImage] = useState(false);
  const menuScanInputRef = useRef<HTMLInputElement>(null);
  const [testingCatalog, setTestingCatalog] = useState(false);
  const [catalogTestResult, setCatalogTestResult] = useState<{
    count: number;
    sample: CatalogItem[];
    allItems: CatalogItem[];
    detectedArrayPaths: string[];
    sampleKeys: string[];
    rawSample: Record<string, unknown>[];
  } | null>(null);

  const [prefixes, setPrefixes] = useState<string[]>(['DH', 'ORD', 'PAY']);
  const [newPrefixInput, setNewPrefixInput] = useState('');
  const [strictWhitelist, setStrictWhitelist] = useState(true);
  const [reportExcludeRules, setReportExcludeRules] = useState<ReportExcludeRule[]>([]);
  const [newExcludeName, setNewExcludeName] = useState('');
  const [newExcludeKeyword, setNewExcludeKeyword] = useState('');
  const [newExcludeBank, setNewExcludeBank] = useState('');
  const [newExcludeAccount, setNewExcludeAccount] = useState('');
  const [newExcludeType, setNewExcludeType] = useState<'all' | 'credit' | 'debit'>('all');
  const [applyingExcludeRules, setApplyingExcludeRules] = useState(false);
  const [allowedSendersText, setAllowedSendersText] = useState('');
  const [teleEnabled, setTeleEnabled] = useState(false);
  const [teleMiniAppEnabled, setTeleMiniAppEnabled] = useState(true);
  const [teleToken, setTeleToken] = useState('');
  const [teleChatId, setTeleChatId] = useState('');
  const [teleHiddenChatId, setTeleHiddenChatId] = useState('');
  const [teleHiddenMode, setTeleHiddenMode] = useState<TelegramHiddenRoutingMode>('same');
  const [teleAllowedUsers, setTeleAllowedUsers] = useState('');
  const [teleQrTtl, setTeleQrTtl] = useState('10');
  const [teleMenuButtons, setTeleMenuButtons] = useState<TelegramMenuButtonId[]>(() => [...DEFAULT_TELEGRAM_MENU_BUTTONS]);
  const [teleMenuColumns, setTeleMenuColumns] = useState<2 | 3>(3);
  const [chartImageScale, setChartImageScale] = useState(String(DEFAULT_CHART_IMAGE_SCALE));
  const [settingUpBot, setSettingUpBot] = useState(false);
  const [teleWebhookSecret, setTeleWebhookSecret] = useState('');
  const [showTeleWebhookSecret, setShowTeleWebhookSecret] = useState(false);
  const [revealingTeleWebhookSecret, setRevealingTeleWebhookSecret] = useState(false);
  const [teleWebhookInfo, setTeleWebhookInfo] = useState<{
    url: string;
    pending_update_count: number;
    last_error_message?: string;
  } | null>(null);
  const [aiFallbackEnabled, setAiFallbackEnabled] = useState(true);
  const [aiModel, setAiModel] = useState('@cf/meta/llama-3.1-8b-instruct-fp8');
  const [aiProvider, setAiProvider] = useState<AiProviderMode>('workers_ai');
  const [aiCustomBaseUrl, setAiCustomBaseUrl] = useState('');
  const [aiCustomApiKey, setAiCustomApiKey] = useState('');
  const [aiCustomTextModel, setAiCustomTextModel] = useState('');
  const [aiCustomVisionModel, setAiCustomVisionModel] = useState('');
  const [aiWorkersFallback, setAiWorkersFallback] = useState(true);
  const [aiFallbackTelegramNotify, setAiFallbackTelegramNotify] = useState(false);
  const [activeAiPromptKey, setActiveAiPromptKey] = useState<AiPromptKey>('receipt_scan');
  const [aiSystemPrompts, setAiSystemPrompts] = useState<Record<AiPromptKey, string>>(
    () =>
      Object.fromEntries(
        AI_PROMPT_DEFINITIONS.map((def) => [def.key, resolveAiPrompt(def.key)]),
      ) as Record<AiPromptKey, string>,
  );
  const [showCustomAiKey, setShowCustomAiKey] = useState(false);
  const [revealingAiKey, setRevealingAiKey] = useState(false);
  const [revealedAiKeyValue, setRevealedAiKeyValue] = useState<string | null>(null);
  const [revealingCatalogKey, setRevealingCatalogKey] = useState(false);
  const [revealedCatalogKeyValue, setRevealedCatalogKeyValue] = useState<string | null>(null);
  const [fetchedAiModels, setFetchedAiModels] = useState<string[]>([]);
  const [loadingAiModels, setLoadingAiModels] = useState(false);
  const [savingAiConfig, setSavingAiConfig] = useState(false);
  const [staffViewerEnabled, setStaffViewerEnabled] = useState(false);
  const [staffAllowedBanks, setStaffAllowedBanks] = useState<string[]>([]);

  // Receipt Template, Logo & Custom Style
  const [receiptStyle, setReceiptStyle] = useState<ReceiptStyleConfig>(DEFAULT_RECEIPT_STYLE);
  const [receiptLogo, setReceiptLogo] = useState('');
  const [activePresetEmblem, setActivePresetEmblem] = useState<string | null>(null);
  const [logoUrlInput, setLogoUrlInput] = useState('');
  const [fetchingLogo, setFetchingLogo] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement>(null);

  // Bank Accounts CRUD state
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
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
  const [newMakeDefault, setNewMakeDefault] = useState(true);
  const [savingAcc, setSavingAcc] = useState(false);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);
  const [deleteAccWithTx, setDeleteAccWithTx] = useState(false);
  const [editingAliasAccId, setEditingAliasAccId] = useState<number | null>(null);
  const [editingAliasInput, setEditingAliasInput] = useState('');
  const [savingAliasId, setSavingAliasId] = useState<number | null>(null);

  // Voice Announcer (device-local preferences synced across tabs via VOICE_PREFS_EVENT)
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [nativeVoices, setNativeVoices] = useState<NativeVoiceOption[]>(() => getVietnameseVoices());
  const [testingVoice, setTestingVoice] = useState(false);

  // Workers AI / Custom OpenAI Test state
  const [aiTestSender, setAiTestSender] = useState('MoMo');
  const [aiTestText, setAiTestText] = useState(
    'Hóa đơn đã đến kỳ thanh toán Hóa đơn CTĐL Lâm Đồng (PC13EE0307424) tháng này của bạn là 284.416đ. Nếu chưa thanh toán, chạm để thanh toán ngay nhé!',
  );
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    ai_bound: boolean;
    provider?: 'openai_compatible' | 'workers_ai' | 'workers_ai_fallback' | 'none';
    model: string;
    used_ai: boolean;
    ai_reason?: string;
    ai_error?: string;
    latency_ms?: number;
    endpoint_used?: string;
    parsed: ParsedTransactionResult;
  } | null>(null);

  const [saving, setSaving] = useState(false);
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
  const [testingTele, setTestingTele] = useState(false);

  const [showApiKey, setShowApiKey] = useState(false);
  const [showHmac, setShowHmac] = useState(false);
  const [showTeleToken, setShowTeleToken] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState<'api_key' | 'hmac' | 'staff_token' | null>(null);
  const [rotating, setRotating] = useState(false);

  // Admin auth, Google Sign-In & Active Sessions state
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [googleClientId, setGoogleClientId] = useState('');
  const [adminAllowedEmailsText, setAdminAllowedEmailsText] = useState('');
  const [domainLockEnabled, setDomainLockEnabled] = useState(false);
  const [allowedDomainsText, setAllowedDomainsText] = useState('');
  const [newDomainInput, setNewDomainInput] = useState('');
  const currentBrowserHost = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return normalizeDomainHost(window.location.hostname) || '';
  }, []);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showAdminPwFields, setShowAdminPwFields] = useState(false);
  const [showForgotCurrentPwHelp, setShowForgotCurrentPwHelp] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [adminSessions, setAdminSessions] = useState<AdminSessionRecord[]>([]);
  const [loadingAdminSessions, setLoadingAdminSessions] = useState(false);
  const [revokingAdminSessionId, setRevokingAdminSessionId] = useState<number | null>(null);
  const [revokingOtherSessions, setRevokingOtherSessions] = useState(false);

  const { notify } = useToast();

  const applyLoaded = (s: AppSettingsWithOtter) => {
    setSettings(s);
    if (s.mobile_quick_nav) {
      const cleanNav = normalizeMobileQuickNav(s.mobile_quick_nav);
      setMobileQuickNav(cleanNav);
      try { window.localStorage.setItem('pp_mobile_quick_nav', JSON.stringify(cleanNav)); } catch { /* ignore */ }
    }
    if (typeof s.mobile_quick_nav_hidden === 'boolean') {
      setMobileQuickNavHidden(s.mobile_quick_nav_hidden);
      try { window.localStorage.setItem('pp_mobile_quick_nav_hidden', s.mobile_quick_nav_hidden ? '1' : '0'); } catch { /* ignore */ }
    }
    if (s.floating_quick_nav) {
      const cleanFloat = normalizeFloatingQuickNav(s.floating_quick_nav);
      setFloatingQuickNav(cleanFloat);
      try { window.localStorage.setItem('pp_floating_quick_nav', JSON.stringify(cleanFloat)); } catch { /* ignore */ }
    }
    if (typeof s.floating_quick_nav_hidden === 'boolean') {
      setFloatingQuickNavHidden(s.floating_quick_nav_hidden);
      try { window.localStorage.setItem('pp_floating_quick_nav_hidden', s.floating_quick_nav_hidden ? '1' : '0'); } catch { /* ignore */ }
    }
    if (s.floating_quick_nav_layout) {
      const cleanLayout = normalizeFloatingQuickNavLayout(s.floating_quick_nav_layout);
      setFloatingQuickNavLayout(cleanLayout);
      try { window.localStorage.setItem('pp_floating_quick_nav_layout', cleanLayout); } catch { /* ignore */ }
    }
    if (typeof s.floating_quick_nav_show_customize === 'boolean') {
      setFloatingQuickNavShowCustomize(s.floating_quick_nav_show_customize);
      try {
        window.localStorage.setItem(
          'pp_floating_quick_nav_show_customize',
          s.floating_quick_nav_show_customize ? '1' : '0',
        );
      } catch { /* ignore */ }
    }
    setAppTitleInput(s.app_title || '');
    setEnabledModules(normalizeEnabledModules(s.enabled_modules));
    setSidebarLayout(normalizeSidebarLayout(s.sidebar_layout));
    setShopName(s.shop_name || '');
    setShopPhone(s.shop_phone || '');
    setShopAddress(s.shop_address || '');
    setShopEmail(s.shop_email || '');
    setShopTaxId(s.shop_tax_id || '');
    setShopRefundPolicy(s.shop_refund_policy || '');
    setCheckoutTaxNote(s.checkout_tax_note || '');
    setPublicMaskCustomerName(s.public_mask_customer_name !== false);
    setS3Endpoint(s.backup_s3_endpoint || '');
    setS3Region(s.backup_s3_region || 'auto');
    setS3Bucket(s.backup_s3_bucket || '');
    setS3Prefix(s.backup_s3_prefix ?? 'finmark/');
    setS3AccessKey(s.backup_s3_access_key || '');
    setS3SecretKey(s.backup_s3_secret_key || '');
    setS3HasSecret(Boolean(s.backup_s3_has_secret));
    setAutoBackupEnabled(Boolean(s.backup_auto_enabled));
    setAutoBackupTarget((s.backup_auto_target as BackupAutoTarget) || 's3');
    setAutoBackupMode((s.backup_auto_mode as BackupScheduleMode) || 'daily');
    setAutoBackupInterval(String(s.backup_auto_interval || 1));
    setAutoBackupTime(s.backup_auto_time || '02:00');
    setAutoBackupDow(typeof s.backup_auto_dow === 'number' ? s.backup_auto_dow : 1);
    setAutoBackupDom(typeof s.backup_auto_dom === 'number' ? s.backup_auto_dom : 1);
    setAutoBackupCron(s.backup_auto_cron || '0 2 * * *');
    setAutoBackupIncludeSecrets(s.backup_auto_include_secrets !== false);
    setAutoBackupFormat(s.backup_auto_format === 'sql' ? 'sql' : 'json');
    setAutoBackupCompress(s.backup_auto_compress !== false);
    setAutoBackupLastRunAt(s.backup_auto_last_run_at || '');
    setAutoBackupLastStatus(s.backup_auto_last_status || '');
    setRetentionCount(String(s.backup_retention_count ?? 7));
    setRetentionDays(String(s.backup_retention_days ?? 7));
    setAutoBackupHasPassword(Boolean(s.backup_auto_has_password));
    setAutoBackupPassword('');
    setSearchDebounceMs(
      typeof s.search_debounce_ms === 'number' && Number.isFinite(s.search_debounce_ms)
        ? String(Math.min(5000, Math.max(0, Math.round(s.search_debounce_ms))))
        : '250',
    );
    setReceiptFooter(s.receipt_footer || 'Cảm ơn Quý khách và hẹn gặp lại!');
    setQrSubtitle(s.qr_subtitle || 'Quét mã VietQR để thanh toán');
    setQrPresetTags(s.qr_preset_tags?.length ? s.qr_preset_tags : DEFAULT_QR_TAGS);
    setBillPrefix(s.bill_prefix || 'HD');
    setBillSeqMode(s.bill_seq_mode || 'date_random');
    setBillNextSeq(s.bill_next_seq || 1);
    setCatalogApiUrl(s.catalog_api_url || '');
    setCatalogApiKey(s.catalog_api_key || '');
    const loadedMap = s.catalog_mapping ? sanitizeCatalogMapping(s.catalog_mapping) : DEFAULT_CATALOG_MAPPING;
    setCatalogMapping(loadedMap);
    setCatalogPresetItems(Array.isArray(s.catalog_preset_items) ? s.catalog_preset_items : []);
    setPrefixes(s.order_prefixes);
    setStrictWhitelist(s.strict_email_whitelist);
    const dedupeParts = splitDedupeWindow(typeof s.dedupe_window_seconds === 'number' ? s.dedupe_window_seconds : 600);
    setDedupeWindowValue(dedupeParts.value);
    setDedupeWindowUnit(dedupeParts.unit);
    setPreciousCronMinutes(String(typeof s.precious_cron_minutes === 'number' ? s.precious_cron_minutes : 30));
    setEventReminderEnabled(s.event_reminder_enabled !== false);
    setEventReminderTime(s.event_reminder_time || '07:30');
    setReportExcludeRules(Array.isArray(s.report_exclude_rules) ? s.report_exclude_rules : []);
    setAllowedSendersText(s.allowed_email_senders.join('\n'));
    setTeleEnabled(s.telegram_enabled);
    setTeleMiniAppEnabled(s.telegram_miniapp_enabled !== false);
    setTeleToken(s.telegram_bot_token);
    setTeleChatId(s.telegram_chat_id);
    setTeleHiddenChatId(s.telegram_hidden_chat_id || '');
    setTeleHiddenMode(s.telegram_hidden_mode || 'same');
    setTeleAllowedUsers((s.telegram_allowed_users || []).join(', '));
    setTeleQrTtl(String(s.telegram_qr_ttl_minutes || 10));
    setTeleMenuButtons(normalizeTelegramMenuButtons(s.telegram_menu_buttons));
    setTeleMenuColumns(normalizeTelegramMenuColumns(s.telegram_menu_columns));
    setChartImageScale(String(normalizeChartImageScale(s.chart_image_scale)));
    setAiFallbackEnabled(s.ai_fallback_enabled);
    setAiModel(
      s.ai_model && s.ai_model !== '@cf/meta/llama-3.2-3b-instruct'
        ? s.ai_model
        : '@cf/meta/llama-3.1-8b-instruct-fp8',
    );
    setAiProvider(s.ai_provider === 'openai_compatible' ? 'openai_compatible' : 'workers_ai');
    setAiCustomBaseUrl(s.ai_custom_base_url || '');
    setAiCustomApiKey(s.ai_custom_api_key || '');
    setAiCustomTextModel(s.ai_custom_text_model || '');
    setAiCustomVisionModel(s.ai_custom_vision_model || '');
    setAiWorkersFallback(s.ai_workers_fallback !== false);
    setAiFallbackTelegramNotify(Boolean(s.ai_fallback_telegram_notify));
    setAiSystemPrompts(
      Object.fromEntries(
        AI_PROMPT_DEFINITIONS.map((def) => [def.key, resolveAiPrompt(def.key, s[def.settingKey])]),
      ) as Record<AiPromptKey, string>,
    );
    setShowCustomAiKey(false);
    setRevealedAiKeyValue(null);
    setShowCatalogKey(false);
    setRevealedCatalogKeyValue(null);
    setStaffViewerEnabled(s.staff_viewer_enabled);
    setStaffAllowedBanks(s.staff_allowed_banks || []);
    setReceiptStyle(s.receipt_style || DEFAULT_RECEIPT_STYLE);
    setReceiptLogo(s.receipt_logo || '');
    setActivePresetEmblem(null);
    setGoogleAuthEnabled(Boolean(s.google_auth_enabled));
    setGoogleClientId(s.google_client_id || '');
    setAdminAllowedEmailsText(Array.isArray(s.admin_allowed_emails) ? s.admin_allowed_emails.join('\n') : '');
    setDomainLockEnabled(Boolean(s.domain_lock_enabled));
    const loadedDomains = Array.isArray(s.allowed_domains) ? s.allowed_domains : [];
    if (loadedDomains.length > 0) {
      setAllowedDomainsText(loadedDomains.join('\n'));
    } else {
      const autoHost =
        typeof window !== 'undefined' && !isLocalDevHost(window.location.hostname)
          ? normalizeDomainHost(window.location.hostname) || ''
          : '';
      setAllowedDomainsText(autoHost);
    }
  };

  const load = useCallback(async () => {
    if (!hasPermission(currentUser, 'settings.view')) return;
    try {
      const [settingsRes, accountsRes] = await Promise.all([
        api.getSettings(),
        api.listBankAccounts(),
      ]);
      applyLoaded(settingsRes.data);
      if (settingsRes.data.telegram_bot_token) {
        void api.getTelegramWebhookInfo().then((w) => setTeleWebhookInfo(w.data)).catch(() => {});
      }
      setAccounts(accountsRes.data);
      if (accountsRes.data.length > 0) {
        setNewMakeDefault(false);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tải trang cài đặt', 'error');
    }
  }, [currentUser, notify]);

  const loadAdminSessions = useCallback(async () => {
    setLoadingAdminSessions(true);
    try {
      const res = await api.listAdminSessions();
      setAdminSessions(Array.isArray(res.data) ? res.data : []);
    } catch {
      setAdminSessions([]);
    } finally {
      setLoadingAdminSessions(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  useEffect(() => {
    if (subTab === 'security' || subTab === 'devices') {
      void loadAdminSessions();
    }
  }, [subTab, loadAdminSessions, refreshTrigger]);

  useEffect(() => {
    const syncVoice = (e: Event) => {
      const custom = e as CustomEvent<VoicePrefs>;
      setVoicePrefs(custom.detail ?? loadVoicePrefs());
    };
    window.addEventListener(VOICE_PREFS_EVENT, syncVoice);
    const unsubVoices = subscribeVietnameseVoices(setNativeVoices);
    return () => {
      window.removeEventListener(VOICE_PREFS_EVENT, syncVoice);
      unsubVoices();
    };
  }, []);

  const updateVoicePrefs = (patch: Partial<VoicePrefs>) => {
    setVoicePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  };

  const parsedSenders = useMemo(
    () =>
      allowedSendersText
        .split(/\r?\n|,/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    [allowedSendersText],
  );

  const parsedAllowedDomains = useMemo(
    () => parseAllowedDomains(allowedDomainsText),
    [allowedDomainsText],
  );
  const invalidDomainTokens = useMemo(
    () => findInvalidDomainTokens(allowedDomainsText),
    [allowedDomainsText],
  );
  const domainLockValidation = useMemo(
    () =>
      validateDomainLockConfig({
        enabled: domainLockEnabled,
        allowedDomains: parsedAllowedDomains,
        currentHost: typeof window !== 'undefined' ? window.location.hostname : '',
      }),
    [domainLockEnabled, parsedAllowedDomains],
  );

  const parsedAdminAllowedEmails = useMemo(
    () =>
      adminAllowedEmailsText
        .split(/\r?\n|,/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    [adminAllowedEmailsText],
  );

  const sidebarLayoutJson = useMemo(() => JSON.stringify(sidebarLayout), [sidebarLayout]);
  const savedSidebarLayoutJson = useMemo(
    () => (settings ? JSON.stringify(normalizeSidebarLayout(settings.sidebar_layout)) : ''),
    [settings?.sidebar_layout],
  );
  const catalogMappingJson = useMemo(() => JSON.stringify(sanitizeCatalogMapping(catalogMapping)), [catalogMapping]);
  const savedCatalogMappingJson = useMemo(
    () => (settings ? JSON.stringify(sanitizeCatalogMapping(settings.catalog_mapping || DEFAULT_CATALOG_MAPPING)) : ''),
    [settings?.catalog_mapping],
  );
  const catalogPresetItemsJson = useMemo(() => JSON.stringify(catalogPresetItems), [catalogPresetItems]);
  const savedCatalogPresetItemsJson = useMemo(
    () => (settings ? JSON.stringify(settings.catalog_preset_items || []) : ''),
    [settings?.catalog_preset_items],
  );
  const reportExcludeRulesJson = useMemo(() => JSON.stringify(reportExcludeRules), [reportExcludeRules]);
  const savedReportExcludeRulesJson = useMemo(
    () => (settings ? JSON.stringify(settings.report_exclude_rules || []) : ''),
    [settings?.report_exclude_rules],
  );
  const teleMenuButtonsJson = useMemo(() => JSON.stringify(teleMenuButtons), [teleMenuButtons]);
  const savedTeleMenuButtonsJson = useMemo(
    () => (settings ? JSON.stringify(normalizeTelegramMenuButtons(settings.telegram_menu_buttons)) : ''),
    [settings?.telegram_menu_buttons],
  );
  const receiptStyleJson = useMemo(() => JSON.stringify(receiptStyle), [receiptStyle]);
  const savedReceiptStyleJson = useMemo(
    () => (settings ? JSON.stringify(settings.receipt_style || DEFAULT_RECEIPT_STYLE) : ''),
    [settings?.receipt_style],
  );

  const isDirty = useMemo(() => {
    if (!settings) return false;
    return (
      appTitleInput.trim() !== (settings.app_title || '') ||
      enabledModules.join(',') !== normalizeEnabledModules(settings.enabled_modules).join(',') ||
      sidebarLayoutJson !== savedSidebarLayoutJson ||
      shopName.trim() !== (settings.shop_name || '') ||
      shopPhone.trim() !== (settings.shop_phone || '') ||
      shopAddress.trim() !== (settings.shop_address || '') ||
      shopEmail.trim() !== (settings.shop_email || '') ||
      shopTaxId.trim() !== (settings.shop_tax_id || '') ||
      shopRefundPolicy.trim() !== (settings.shop_refund_policy || '') ||
      checkoutTaxNote.trim() !== (settings.checkout_tax_note || '') ||
      publicMaskCustomerName !== (settings.public_mask_customer_name !== false) ||
      (() => {
        const parsed = Number(searchDebounceMs);
        const cur = Number.isFinite(parsed) ? Math.min(5000, Math.max(0, Math.round(parsed))) : 250;
        const saved =
          typeof settings.search_debounce_ms === 'number' && Number.isFinite(settings.search_debounce_ms)
            ? Math.min(5000, Math.max(0, Math.round(settings.search_debounce_ms)))
            : 250;
        return cur !== saved;
      })() ||
      receiptFooter.trim() !== (settings.receipt_footer || '') ||
      qrSubtitle.trim() !== (settings.qr_subtitle || '') ||
      qrPresetTags.join(',') !== (settings.qr_preset_tags || []).join(',') ||
      sanitizeBillPrefix(billPrefix, 'HD') !== (settings.bill_prefix || 'HD') ||
      billSeqMode !== (settings.bill_seq_mode || 'date_random') ||
      billNextSeq !== (settings.bill_next_seq || 1) ||
      catalogApiUrl.trim() !== (settings.catalog_api_url || '') ||
      (catalogApiKey.trim() !== (settings.catalog_api_key || '') && (revealedCatalogKeyValue === null || catalogApiKey.trim() !== revealedCatalogKeyValue.trim())) ||
      catalogMappingJson !== savedCatalogMappingJson ||
      catalogPresetItemsJson !== savedCatalogPresetItemsJson ||
      prefixes.join(',') !== settings.order_prefixes.join(',') ||
      strictWhitelist !== settings.strict_email_whitelist ||
      toDedupeWindowSeconds(dedupeWindowValue, dedupeWindowUnit) !==
        (typeof settings.dedupe_window_seconds === 'number' ? settings.dedupe_window_seconds : 600) ||
      (Number(preciousCronMinutes) || 0) !== (typeof settings.precious_cron_minutes === 'number' ? settings.precious_cron_minutes : 30) ||
      eventReminderEnabled !== (settings.event_reminder_enabled !== false) ||
      eventReminderTime !== (settings.event_reminder_time || '07:30') ||
      reportExcludeRulesJson !== savedReportExcludeRulesJson ||
      parsedSenders.join('\n') !== settings.allowed_email_senders.join('\n') ||
      teleEnabled !== settings.telegram_enabled ||
      teleMiniAppEnabled !== (settings.telegram_miniapp_enabled !== false) ||
      teleToken.trim() !== settings.telegram_bot_token ||
      teleChatId.trim() !== settings.telegram_chat_id ||
      teleHiddenChatId.trim() !== (settings.telegram_hidden_chat_id || '') ||
      teleHiddenMode !== (settings.telegram_hidden_mode || 'same') ||
      teleAllowedUsers
        .split(/[\s,;]+/)
        .map((v) => v.trim())
        .filter((v) => /^-?\d{4,20}$/.test(v))
        .join(',') !== (settings.telegram_allowed_users || []).join(',') ||
      Math.min(1440, Math.max(1, Number(teleQrTtl) || 10)) !== (settings.telegram_qr_ttl_minutes || 10) ||
      teleMenuButtonsJson !== savedTeleMenuButtonsJson ||
      teleMenuColumns !== normalizeTelegramMenuColumns(settings.telegram_menu_columns) ||
      (parseChartImageQualityInput(chartImageScale) ?? normalizeChartImageScale(settings.chart_image_scale)) !== normalizeChartImageScale(settings.chart_image_scale) ||
      aiFallbackEnabled !== settings.ai_fallback_enabled ||
      aiModel.trim() !== settings.ai_model ||
      aiProvider !== (settings.ai_provider || 'workers_ai') ||
      aiCustomBaseUrl.trim() !== (settings.ai_custom_base_url || '') ||
      (aiCustomApiKey.trim() !== (settings.ai_custom_api_key || '') && (revealedAiKeyValue === null || aiCustomApiKey.trim() !== revealedAiKeyValue.trim())) ||
      aiCustomTextModel.trim() !== (settings.ai_custom_text_model || '') ||
      aiCustomVisionModel.trim() !== (settings.ai_custom_vision_model || '') ||
      aiWorkersFallback !== (settings.ai_workers_fallback !== false) ||
      aiFallbackTelegramNotify !== Boolean(settings.ai_fallback_telegram_notify) ||
      AI_PROMPT_DEFINITIONS.some(
        (def) => sanitizeAiPromptByKey(def.key, aiSystemPrompts[def.key]) !== sanitizeAiPromptByKey(def.key, settings[def.settingKey]),
      ) ||
      staffViewerEnabled !== settings.staff_viewer_enabled ||
      staffAllowedBanks.join(',') !== (settings.staff_allowed_banks || []).join(',') ||
      receiptLogo !== (settings.receipt_logo || '') ||
      receiptStyleJson !== savedReceiptStyleJson ||
      googleAuthEnabled !== Boolean(settings.google_auth_enabled) ||
      s3Endpoint.trim() !== (settings.backup_s3_endpoint || '') ||
      (s3Region.trim() || 'auto') !== (settings.backup_s3_region || 'auto') ||
      s3Bucket.trim() !== (settings.backup_s3_bucket || '') ||
      s3Prefix !== (settings.backup_s3_prefix ?? 'finmark/') ||
      s3AccessKey.trim() !== (settings.backup_s3_access_key || '') ||
      s3SecretKey.trim() !== (settings.backup_s3_secret_key || '') ||
      googleClientId.trim() !== (settings.google_client_id || '') ||
      parsedAdminAllowedEmails.join('\n') !== (settings.admin_allowed_emails || []).join('\n') ||
      domainLockEnabled !== Boolean(settings.domain_lock_enabled) ||
      ((settings.allowed_domains || []).length > 0 || domainLockEnabled
        ? parsedAllowedDomains.join('\n') !== (settings.allowed_domains || []).join('\n')
        : parsedAllowedDomains.join('\n') !== (currentBrowserHost || ''))
    );
  }, [
    settings,
    appTitleInput,
    enabledModules,
    shopName,
    shopPhone,
    shopAddress,
    shopEmail,
    shopTaxId,
    shopRefundPolicy,
    checkoutTaxNote,
    publicMaskCustomerName,
    searchDebounceMs,
    receiptFooter,
    qrSubtitle,
    qrPresetTags,
    billPrefix,
    billSeqMode,
    billNextSeq,
    sidebarLayoutJson,
    savedSidebarLayoutJson,
    catalogApiUrl,
    catalogApiKey,
    revealedCatalogKeyValue,
    catalogMappingJson,
    savedCatalogMappingJson,
    catalogPresetItemsJson,
    savedCatalogPresetItemsJson,
    prefixes,
    strictWhitelist,
    dedupeWindowValue,
    dedupeWindowUnit,
    preciousCronMinutes,
    eventReminderEnabled,
    eventReminderTime,
    reportExcludeRulesJson,
    savedReportExcludeRulesJson,
    parsedSenders,
    teleEnabled,
    teleToken,
    teleChatId,
    teleHiddenChatId,
    teleHiddenMode,
    teleAllowedUsers,
    teleQrTtl,
    teleMenuButtonsJson,
    savedTeleMenuButtonsJson,
    teleMenuColumns,
    chartImageScale,
    aiFallbackEnabled,
    aiModel,
    aiProvider,
    aiCustomBaseUrl,
    aiCustomApiKey,
    revealedAiKeyValue,
    aiCustomTextModel,
    aiCustomVisionModel,
    aiWorkersFallback,
    aiFallbackTelegramNotify,
    aiSystemPrompts,
    staffViewerEnabled,
    staffAllowedBanks,
    receiptLogo,
    receiptStyleJson,
    savedReceiptStyleJson,
    s3Endpoint,
    s3Region,
    s3Bucket,
    s3Prefix,
    s3AccessKey,
    s3SecretKey,
    googleAuthEnabled,
    googleClientId,
    parsedAdminAllowedEmails,
    domainLockEnabled,
    parsedAllowedDomains,
    currentBrowserHost,
  ]);

  const addQrTag = () => {
    const cleaned = newQrTagInput.trim().toUpperCase().slice(0, 32);
    if (!cleaned) return;
    if (!qrPresetTags.includes(cleaned)) {
      setQrPresetTags((prev) => [...prev, cleaned].slice(0, 20));
    }
    setNewQrTagInput('');
  };

  const addPrefixTag = () => {
    const cleaned = newPrefixInput.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase().trim();
    if (!cleaned) return;
    if (!prefixes.includes(cleaned)) {
      setPrefixes((prev) => [...prev, cleaned]);
    }
    setNewPrefixInput('');
  };

  const removePrefixTag = (target: string) => {
    setPrefixes((prev) => prev.filter((p) => p !== target));
  };

  const addMenuItem = () => {
    const cleanName = newMenuItemName.trim().slice(0, 120);
    if (!cleanName) return;
    const price = Math.max(0, Math.round(Number(newMenuItemPrice.replace(/\D/g, '')) || 0));
    setCatalogPresetItems((prev) => [
      ...prev.filter((it) => !(it.name.toLowerCase() === cleanName.toLowerCase() && it.price === price)),
      { id: `preset-${Date.now()}`, name: cleanName, price },
    ].slice(0, 300));
    setNewMenuItemName('');
    setNewMenuItemPrice('');
  };

  const importBulkMenu = () => {
    const parsed = parseQuickMenuLines(bulkMenuText);
    if (parsed.length === 0) {
      notify('Chưa nhận diện được dòng món nào (VD: Cà phê sữa - 29k)', 'error');
      return;
    }
    setCatalogPresetItems((prev) => {
      const merged = [...prev];
      const seen = new Set(prev.map((it) => `${it.name.toLowerCase()}::${it.price}`));
      for (const item of parsed) {
        const key = `${item.name.toLowerCase()}::${item.price}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      return merged.slice(0, 300);
    });
    setBulkMenuText('');
    notify(`Đã thêm ${parsed.length} món / dịch vụ vào danh sách`);
  };

  const handleScanMenuImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanningMenuImage(true);
    try {
      const dataUrl = await fileToBoundedDataUrl(file);
      const res = await api.scanMenuImage(dataUrl);
      if (!res.data.lines_text) {
        notify(res.data.warnings[0] || 'Không đọc được món nào từ ảnh menu', 'error');
        return;
      }
      setBulkMenuText((prev) => (prev.trim() ? `${prev.trim()}\n${res.data.lines_text}` : res.data.lines_text));
      notify(`Đã quét ${res.data.items.length} món từ ảnh — kiểm tra lại rồi bấm Nạp danh sách`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể quét ảnh menu bằng Workers AI', 'error');
    } finally {
      setScanningMenuImage(false);
    }
  };

  const selectCatalogPreset = (preset: CatalogMappingPreset) => {
    if (preset === 'custom') {
      setCatalogMapping((prev) => ({ ...prev, preset: 'custom' }));
      setShowMapperFields(true);
      return;
    }
    setCatalogMapping({ ...CATALOG_MAPPING_PRESETS[preset] });
    setShowMapperFields(preset !== 'auto');
  };

  const updateMappingField = <K extends keyof CatalogFieldMapping>(key: K, value: CatalogFieldMapping[K]) => {
    setCatalogMapping((prev) => ({
      ...prev,
      preset: prev.preset === 'auto' ? 'custom' : prev.preset,
      [key]: value,
    }));
  };

  const handleTestCatalogApi = async () => {
    const isPasteMode = catalogSourceMode === 'paste_json';
    if (isPasteMode) {
      if (!pastedAiJson.trim()) {
        notify('Hãy dán đoạn dữ liệu JSON do AI xuất vào ô bên trên trước', 'error');
        return;
      }
    } else if (!catalogApiUrl.trim()) {
      notify('Hãy nhập đường dẫn lấy danh sách sản phẩm trước khi kiểm tra', 'error');
      return;
    }
    setTestingCatalog(true);
    setCatalogTestResult(null);
    try {
      const res = await api.testCatalogApi(
        isPasteMode
          ? { raw_json: pastedAiJson.trim(), mapping: catalogMapping }
          : {
              url: catalogApiUrl.trim(),
              api_key: catalogApiKey.trim() || undefined,
              mapping: catalogMapping,
            },
      );
      const data = res.data;
      setCatalogTestResult({
        count: data.count,
        sample: data.items.slice(0, 6),
        allItems: data.items,
        detectedArrayPaths: data.detected_array_paths,
        sampleKeys: data.sample_keys,
        rawSample: data.raw_sample,
      });
      if (data.count === 0 && (data.sample_keys.length > 0 || data.detected_array_paths.length > 0)) {
        setShowMapperFields(true);
        notify('Đã đọc được dữ liệu nhưng chưa khớp cột Tên món / Giá. Hãy chọn lại tên cột ở khung Ghép cột bên dưới!', 'info');
      } else {
        notify(`Đọc thành công: nhận diện được ${data.count} món / sản phẩm`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không kết nối được nguồn sản phẩm', 'error');
    } finally {
      setTestingCatalog(false);
    }
  };

  const importTestedItemsToPreset = () => {
    if (!catalogTestResult || catalogTestResult.allItems.length === 0) return;
    setCatalogPresetItems((prev) => {
      const merged = [...prev];
      const seen = new Set(prev.map((it) => `${it.name.toLowerCase()}::${it.price}`));
      for (const item of catalogTestResult.allItems) {
        const key = `${item.name.toLowerCase()}::${item.price}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      return merged.slice(0, 300);
    });
    notify(`Đã nạp ${catalogTestResult.allItems.length} món vào Danh sách lưu sẵn. Nhớ bấm "Lưu toàn bộ Cài đặt" bên dưới!`);
  };

  const aiPrompts = useMemo(
    () =>
      buildCatalogAiPrompts(typeof window !== 'undefined' ? window.location.origin : '', {
        api: aiSystemPrompts.catalog_api_endpoint,
        sheets: aiSystemPrompts.catalog_google_sheets,
        extract: aiSystemPrompts.catalog_extract_or_mcp,
      }),
    [
      aiSystemPrompts.catalog_api_endpoint,
      aiSystemPrompts.catalog_google_sheets,
      aiSystemPrompts.catalog_extract_or_mcp,
    ],
  );
  const selectedAiPrompt = useMemo(
    () => aiPrompts.find((p) => p.id === activeAiPromptTab) || aiPrompts[0],
    [aiPrompts, activeAiPromptTab],
  );

  const { meta: tplMeta, align: effectiveAlign, divider: effectiveDivider } = useMemo(
    () => resolveEffectiveStyle(receiptStyle),
    [receiptStyle],
  );

  const applyTemplatePreset = (tpl: ReceiptTemplateMeta) => {
    setReceiptStyle((prev) => ({
      ...prev,
      template: tpl.id,
      accent_color: tpl.defaultAccent,
      font_style: tpl.defaultFont,
      header_align: 'auto',
      divider_style: 'auto',
    }));
    if (activePresetEmblem) {
      setReceiptLogo(generatePresetLogoPngDataUrl(activePresetEmblem, tpl.defaultAccent, shopName.trim() || 'Finmark'));
    }
  };

  const updateAccentColor = (hex: string) => {
    setReceiptStyle((prev) => ({ ...prev, accent_color: hex }));
    if (activePresetEmblem) {
      setReceiptLogo(generatePresetLogoPngDataUrl(activePresetEmblem, hex, shopName.trim() || 'Finmark'));
    }
  };

  const handleSelectPresetEmblem = (key: string) => {
    const png = generatePresetLogoPngDataUrl(key, receiptStyle.accent_color, shopName.trim() || 'Finmark');
    setActivePresetEmblem(key);
    setReceiptLogo(png);
    setReceiptStyle((prev) => ({ ...prev, show_logo: true }));
  };

  const handleUploadLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreValidation(null);
    setValidatingRestore(false);
    try {
      const compactUrl = await downscaleImageToLogoDataUrl(file);
      setActivePresetEmblem(null);
      setReceiptLogo(compactUrl);
      setReceiptStyle((prev) => ({ ...prev, show_logo: true }));
      notify('Đã nạp ảnh logo vào bản xem trước (nhớ bấm Lưu cài đặt để áp dụng)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không xử lý được ảnh logo', 'error');
    }
  };

  const handleFetchLogoUrl = async () => {
    const cleanUrl = logoUrlInput.trim();
    if (!cleanUrl) return;
    setFetchingLogo(true);
    try {
      const res = await api.fetchLogoAsDataUrl(cleanUrl);
      const compactUrl = await downscaleImageToLogoDataUrl(res.data.data_url);
      setActivePresetEmblem(null);
      setReceiptLogo(compactUrl);
      setReceiptStyle((prev) => ({ ...prev, show_logo: true }));
      setLogoUrlInput('');
      notify('Đã tải logo từ đường dẫn (nhớ bấm Lưu cài đặt để áp dụng)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được ảnh logo từ đường dẫn', 'error');
    } finally {
      setFetchingLogo(false);
    }
  };

  const handleAddExcludeRule = () => {
    const keyword = newExcludeKeyword.trim();
    const bankCode = newExcludeBank.trim().toUpperCase();
    const accountNum = newExcludeAccount.trim();
    const txType = newExcludeType;
    if (!keyword && !bankCode && !accountNum && txType === 'all') {
      notify('Vui lòng nhập ít nhất 1 điều kiện khớp (từ khoá, ngân hàng hoặc số tài khoản)', 'error');
      return;
    }
    const name =
      newExcludeName.trim() ||
      [keyword && `Từ khoá: ${keyword}`, bankCode, accountNum].filter(Boolean).join(' · ') ||
      'Quy tắc ẩn báo cáo';
    const nextRule: ReportExcludeRule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.slice(0, 80),
      enabled: true,
      keyword: keyword || undefined,
      bank_code: bankCode || undefined,
      account_number: accountNum || undefined,
      transaction_type: txType,
    };
    setReportExcludeRules((prev) => [...prev, nextRule].slice(0, 50));
    setNewExcludeName('');
    setNewExcludeKeyword('');
    setNewExcludeBank('');
    setNewExcludeAccount('');
    setNewExcludeType('all');
    notify('Đã thêm quy tắc — nhớ bấm "Lưu toàn bộ Cài đặt" hoặc "Áp dụng cho GD hiện có"');
  };

  const handleToggleExcludeRule = (ruleId: string) => {
    setReportExcludeRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r)),
    );
  };

  const handleDeleteExcludeRule = (ruleId: string) => {
    setReportExcludeRules((prev) => prev.filter((r) => r.id !== ruleId));
  };

  const handleApplyExcludeRulesNow = async () => {
    setApplyingExcludeRules(true);
    try {
      const saved = await api.updateSettings({ report_exclude_rules: reportExcludeRules });
      applyLoaded(saved.data);
      const res = await api.applyReportExcludeRules(reportExcludeRules);
      notify(
        res.data.updated > 0
          ? `Đã lưu quy tắc và ẩn ${res.data.updated} giao dịch hiện có khỏi báo cáo`
          : 'Đã lưu quy tắc — không có thêm giao dịch nào mới khớp điều kiện',
      );
      onSettingsSaved?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Áp dụng quy tắc thất bại', 'error');
    } finally {
      setApplyingExcludeRules(false);
    }
  };

  const handleDownloadBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await api.exportBackup(backupIncludeSecrets);
      const payload = res.data;
      const pass = backupPassword.trim();
      const outData = pass ? await encryptBackupPayload(payload, pass) : payload;
      const dateStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(outData, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pass ? `finmark-backup-${dateStr}.enc.json` : `finmark-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      const txCount = payload.counts?.transactions ?? 0;
      const accCount = payload.counts?.bank_accounts ?? 0;
      notify(
        pass
          ? `Đã tải file sao lưu đã mã hoá (${txCount} giao dịch, ${accCount} tài khoản/thẻ)`
          : `Đã tải file sao lưu (${txCount} giao dịch, ${accCount} tài khoản/thẻ)`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tạo file sao lưu', 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDownloadSqlBackup = async (compress = false) => {
    setBackupBusy(true);
    try {
      const res = await api.exportBackup(backupIncludeSecrets);
      const payload = res.data;
      const sqlText = serializeBackupToSql(payload);
      const rawBytes = new TextEncoder().encode(sqlText);
      const dateStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
      let blob: Blob;
      let fileName: string;
      let sizeNote = `${Math.max(1, Math.round(rawBytes.byteLength / 1024))} KB`;
      if (compress) {
        const gzBytes = await gzipCompress(rawBytes);
        blob = new Blob([gzBytes as BlobPart], { type: 'application/gzip' });
        fileName = `finmark-backup-${dateStr}.sql.gz`;
        sizeNote = `${Math.max(1, Math.round(rawBytes.byteLength / 1024))} KB → ${Math.max(1, Math.round(gzBytes.byteLength / 1024))} KB`;
      } else {
        blob = new Blob([sqlText], { type: 'application/sql;charset=utf-8' });
        fileName = `finmark-backup-${dateStr}.sql`;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      const txCount = payload.counts?.transactions ?? 0;
      const walletCount = payload.counts?.wallets ?? 0;
      const savingsCount = payload.counts?.savings_books ?? 0;
      notify(
        `Đã tải ${fileName} (${sizeNote} · ${txCount} giao dịch, ${walletCount} ví, ${savingsCount} sổ tiết kiệm)`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tạo file sao lưu SQL', 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const rawBytes = new Uint8Array(await file.arrayBuffer());
      const text = isGzipBytes(rawBytes)
        ? await gzipDecompressText(rawBytes)
        : new TextDecoder().decode(rawBytes);
      const trimmed = text.trimStart();
      const lowerName = file.name.toLowerCase().replace(/\.gz$/, '');
      const looksLikeSql =
        lowerName.endsWith('.sql') ||
        (!trimmed.startsWith('{') && /^(?:--|\/\*|DELETE|INSERT|BEGIN|PRAGMA)/i.test(trimmed));
      if (looksLikeSql) {
        const sqlPayload = parseSqlBackupToPayload(text);
        setRestorePassword('');
        setRestorePreview({
          fileName: file.name,
          encrypted: false,
          payload: sqlPayload,
          exported_at: sqlPayload.exported_at,
          counts: sqlPayload.counts || {},
        });
        return;
      }
      const parsed = JSON.parse(text) as unknown;
      if (isEncryptedBackupEnvelope(parsed)) {
        setRestorePassword(backupPassword);
        setRestorePreview({
          fileName: file.name,
          encrypted: true,
          payload: parsed as unknown as Record<string, unknown>,
          exported_at: parsed.exported_at,
          counts: parsed.counts || {},
        });
        return;
      }
      const plain = parsed as FullBackupPayload;
      if (!plain || plain.format !== 'finmark-backup' || plain.version !== 1 || !plain.tables) {
        throw new Error('File không đúng định dạng sao lưu finmark-backup v1');
      }
      setRestorePassword('');
      setRestorePreview({
        fileName: file.name,
        encrypted: false,
        payload: plain,
        exported_at: plain.exported_at,
        counts: plain.counts || {},
      });
      setRestoreValidation(null);
      setValidatingRestore(true);
      api.validateBackup(plain)
        .then((res) => setRestoreValidation(res.data))
        .catch(() => setRestoreValidation(null))
        .finally(() => setValidatingRestore(false));
    } catch (err) {
      setRestorePreview(null);
      setRestoreValidation(null);
      notify(err instanceof Error ? err.message : 'Không đọc được file sao lưu (.json hoặc .sql)', 'error');
    }
  };

  const handleSaveAutoBackup = async () => {
    if (autoBackupMode === 'cron') {
      const check = validateCronExpression(autoBackupCron);
      if (!check.valid) {
        notify(check.error || 'Biểu thức Cron không hợp lệ', 'error');
        return;
      }
    }
    setAutoBackupSaving(true);
    try {
      const res = await api.updateSettings({
        backup_auto_enabled: autoBackupEnabled,
        backup_auto_target: autoBackupTarget,
        backup_auto_mode: autoBackupMode,
        backup_auto_interval: Math.max(1, Math.min(1440, Number(autoBackupInterval) || 1)),
        backup_auto_time: autoBackupTime.trim() || '02:00',
        backup_auto_dow: autoBackupDow,
        backup_auto_dom: autoBackupDom,
        backup_auto_cron: autoBackupCron.trim() || '0 2 * * *',
        backup_auto_include_secrets: autoBackupIncludeSecrets,
        backup_auto_format: autoBackupFormat,
        backup_auto_compress: autoBackupCompress,
        backup_retention_count: Math.max(0, Math.min(500, Math.round(Number(retentionCount) || 0))),
        backup_retention_days: Math.max(0, Math.min(3650, Math.round(Number(retentionDays) || 0))),
        ...(autoBackupPassword.trim() ? { backup_auto_password: autoBackupPassword.trim() } : {}),
      });
      setSettings(res.data);
      notify('Đã lưu lịch sao lưu tự động');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu lịch sao lưu tự động thất bại', 'error');
    } finally {
      setAutoBackupSaving(false);
    }
  };

  const handleSaveS3Config = async () => {
    setS3Saving(true);
    try {
      const res = await api.updateSettings({
        backup_s3_endpoint: s3Endpoint.trim(),
        backup_s3_region: s3Region.trim() || 'auto',
        backup_s3_bucket: s3Bucket.trim(),
        backup_s3_prefix: s3Prefix.trim(),
        backup_s3_access_key: s3AccessKey.trim(),
        backup_s3_secret_key: s3SecretKey.trim(),
      });
      applyLoaded(res.data);
      notify('Đã lưu cấu hình S3 / Cloudflare R2');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cấu hình S3 / R2 thất bại', 'error');
    } finally {
      setS3Saving(false);
    }
  };

  const handleAutoSetupR2 = async () => {
    const token = r2ApiToken.trim();
    if (!token) {
      notify('Vui lòng dán Cloudflare API Token trước', 'error');
      return;
    }
    setR2AutoBusy(true);
    try {
      const res = await api.autoSetupR2Backup({
        api_token: token,
        bucket: r2AutoBucket.trim() || s3Bucket.trim() || 'finmark-backups',
        prefix: s3Prefix.trim() || 'finmark/',
      });
      const d = res.data;
      setS3Endpoint(d.endpoint);
      setS3Region(d.region);
      setS3Bucket(d.bucket);
      setS3Prefix(d.prefix);
      if (d.access_key_id) setS3AccessKey(d.access_key_id);
      if (d.has_secret) {
        setS3HasSecret(true);
        setS3SecretKey('');
      }
      setR2ApiToken('');
      onSettingsSaved?.();
      if (d.warning) {
        notify(d.warning, 'info');
      } else {
        notify(
          `Đã tự động cấu hình Cloudflare R2 (${d.bucket_created ? 'tạo mới' : 'kết nối'} bucket "${d.bucket}") và xác thực thành công`,
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tự động cấu hình R2 thất bại', 'error');
    } finally {
      setR2AutoBusy(false);
    }
  };

  const handleLoadS3List = async () => {
    setS3LoadingList(true);
    try {
      const res = await api.listS3Backups();
      setS3Items(res.data || []);
      if (!res.data?.length) notify('Chưa có file sao lưu .json nào trong bucket S3 / R2', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không đọc được danh sách S3 / R2', 'error');
    } finally {
      setS3LoadingList(false);
    }
  };

  const handleUploadS3Backup = async () => {
    setS3Uploading(true);
    try {
      const pass = backupPassword.trim() || undefined;
      const res = await api.uploadS3Backup(backupIncludeSecrets, pass);
      notify(
        res.data.encrypted
          ? `Đã sao lưu (đã mã hoá) lên S3 / R2: ${res.data.key}`
          : `Đã sao lưu lên S3 / R2: ${res.data.key}`,
      );
      void handleLoadS3List();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tải sao lưu lên S3 / R2 thất bại', 'error');
    } finally {
      setS3Uploading(false);
    }
  };

  const handleRestoreFromS3 = async (key: string) => {
    if (key.endsWith('.enc.json') && !backupPassword.trim()) {
      notify('File này đã mã hoá — vui lòng nhập mật khẩu mã hoá / giải mã ở ô phía trên trước khi khôi phục', 'error');
      return;
    }
    if (!window.confirm(`Khôi phục toàn bộ dữ liệu từ file "${key}" trên S3 / R2? Dữ liệu hiện tại sẽ bị thay thế.`)) {
      return;
    }
    setS3RestoringKey(key);
    try {
      const res = await api.restoreS3Backup(key, backupPassword.trim() || undefined);
      await load();
      onSettingsSaved?.();
      notify(`Đã khôi phục từ S3 / R2 (${res.data.counts?.transactions ?? 0} giao dịch)`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Khôi phục từ S3 / R2 thất bại', 'error');
    } finally {
      setS3RestoringKey(null);
    }
  };

  const handleLoadR2List = async () => {
    setR2LoadingList(true);
    try {
      const res = await api.listR2Backups();
      setR2Items(res.data || []);
      if (!res.data?.length) notify('Chưa có file sao lưu .json nào trong R2 Bucket Binding', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không đọc được danh sách R2 Binding', 'error');
    } finally {
      setR2LoadingList(false);
    }
  };

  const handleUploadR2Backup = async () => {
    setR2Uploading(true);
    try {
      const pass = backupPassword.trim() || undefined;
      const res = await api.uploadR2Backup(backupIncludeSecrets, pass);
      notify(
        res.data.encrypted
          ? `Đã sao lưu (đã mã hoá) lên R2 Binding: ${res.data.key}`
          : `Đã sao lưu lên R2 Binding: ${res.data.key}`,
      );
      void handleLoadR2List();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tải sao lưu lên R2 Binding thất bại', 'error');
    } finally {
      setR2Uploading(false);
    }
  };

  const handleRestoreFromR2 = async (key: string) => {
    if (key.endsWith('.enc.json') && !backupPassword.trim()) {
      notify('File này đã mã hoá — vui lòng nhập mật khẩu mã hoá / giải mã ở ô phía trên trước khi khôi phục', 'error');
      return;
    }
    if (!window.confirm(`Khôi phục toàn bộ dữ liệu từ file "${key}" trên Cloudflare R2? Dữ liệu hiện tại sẽ bị thay thế.`)) {
      return;
    }
    setR2RestoringKey(key);
    try {
      const res = await api.restoreR2Backup(key, backupPassword.trim() || undefined);
      await load();
      onSettingsSaved?.();
      notify(`Đã khôi phục từ R2 Binding (${res.data.counts?.transactions ?? 0} giao dịch)`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Khôi phục từ R2 Binding thất bại', 'error');
    } finally {
      setR2RestoringKey(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview) return;
    if (restorePreview.encrypted && !restorePassword.trim()) {
      notify('Vui lòng nhập mật khẩu giải mã file sao lưu', 'error');
      return;
    }
    const txCount = restorePreview.counts?.transactions ?? 0;
    const accCount = restorePreview.counts?.bank_accounts ?? 0;
    if (
      !window.confirm(
        `Khôi phục toàn bộ dữ liệu từ "${restorePreview.fileName}" (${txCount} giao dịch, ${accCount} tài khoản/thẻ)? Dữ liệu hiện tại sẽ được thay thế bằng bản sao lưu này.`,
      )
    ) {
      return;
    }
    setRestoring(true);
    try {
      const res = await api.restoreBackup(
        restorePreview.payload,
        restorePreview.encrypted ? restorePassword.trim() : undefined,
      );
      setRestorePreview(null);
      setRestoreValidation(null);
      setRestorePassword('');
      await load();
      onSettingsSaved?.();
      notify(`Đã khôi phục thành công (${res.data.counts?.transactions ?? 0} giao dịch)`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Khôi phục dữ liệu thất bại', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalidDomainTokens.length > 0) {
      notify(`Tên miền không hợp lệ: ${invalidDomainTokens.slice(0, 3).join(', ')}`, 'error');
      return;
    }
    if (!domainLockValidation.ok) {
      notify(domainLockValidation.error, 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await api.updateSettings({
        expected_revision: settings?.settings_revision,
        app_title: appTitleInput.trim(),
        enabled_modules: enabledModules,
        sidebar_layout: sidebarLayout,
        shop_name: shopName.trim(),
        shop_phone: shopPhone.trim(),
        shop_address: shopAddress.trim(),
        shop_email: shopEmail.trim(),
        shop_tax_id: shopTaxId.trim(),
        shop_refund_policy: shopRefundPolicy.trim(),
        checkout_tax_note: checkoutTaxNote.trim(),
        public_mask_customer_name: publicMaskCustomerName,
        search_debounce_ms: (() => {
          const parsed = Number(searchDebounceMs);
          return Number.isFinite(parsed) ? Math.min(5000, Math.max(0, Math.round(parsed))) : 250;
        })(),
        receipt_footer: receiptFooter.trim(),
        receipt_logo: receiptLogo,
        receipt_style: receiptStyle,
        qr_subtitle: qrSubtitle.trim(),
        qr_preset_tags: qrPresetTags,
        bill_prefix: sanitizeBillPrefix(billPrefix, 'HD'),
        bill_seq_mode: billSeqMode,
        bill_next_seq: Math.max(1, Math.floor(Number(billNextSeq) || 1)),
        catalog_api_url: catalogApiUrl.trim(),
        catalog_api_key: catalogApiKey.trim(),
        catalog_mapping: sanitizeCatalogMapping(catalogMapping),
        catalog_preset_items: catalogPresetItems,
        order_prefixes: prefixes,
        strict_email_whitelist: strictWhitelist,
        dedupe_window_seconds: toDedupeWindowSeconds(dedupeWindowValue, dedupeWindowUnit),
        precious_cron_minutes: Math.min(1440, Math.max(0, Math.round(Number(preciousCronMinutes) || 0))),
        event_reminder_enabled: eventReminderEnabled,
        event_reminder_time: eventReminderTime || '07:30',
        report_exclude_rules: reportExcludeRules,
        allowed_email_senders: parsedSenders,
        telegram_enabled: teleEnabled,
        telegram_bot_token: teleToken.trim(),
        telegram_chat_id: teleChatId.trim(),
        telegram_hidden_chat_id: teleHiddenChatId.trim(),
        telegram_hidden_mode: teleHiddenMode,
        telegram_allowed_users: teleAllowedUsers
          .split(/[\s,;]+/)
          .map((v) => v.trim())
          .filter((v) => /^-?\d{4,20}$/.test(v)),
        telegram_qr_ttl_minutes: Math.min(1440, Math.max(1, Number(teleQrTtl) || 10)),
        telegram_miniapp_enabled: teleMiniAppEnabled,
        telegram_menu_buttons: teleMenuButtons,
        telegram_menu_columns: teleMenuColumns,
        chart_image_scale: parseChartImageQualityInput(chartImageScale) ?? DEFAULT_CHART_IMAGE_SCALE,
        ai_fallback_enabled: aiFallbackEnabled,
        ai_model: aiModel.trim(),
        ai_provider: aiProvider,
        ai_custom_base_url: aiCustomBaseUrl.trim(),
        ai_custom_api_key: aiCustomApiKey.trim(),
        ai_custom_text_model: aiCustomTextModel.trim(),
        ai_custom_vision_model: aiCustomVisionModel.trim(),
        ai_workers_fallback: aiWorkersFallback,
        ai_fallback_telegram_notify: aiFallbackTelegramNotify,
        ...(Object.fromEntries(
          AI_PROMPT_DEFINITIONS.map((def) => [def.settingKey, sanitizeAiPromptByKey(def.key, aiSystemPrompts[def.key])]),
        ) as Record<string, string>),
        staff_viewer_enabled: staffViewerEnabled,
        staff_allowed_banks: staffAllowedBanks,
        backup_s3_endpoint: s3Endpoint.trim(),
        backup_s3_region: s3Region.trim() || 'auto',
        backup_s3_bucket: s3Bucket.trim(),
        backup_s3_prefix: s3Prefix.trim(),
        backup_s3_access_key: s3AccessKey.trim(),
        backup_s3_secret_key: s3SecretKey.trim(),
        google_auth_enabled: googleAuthEnabled,
        google_client_id: googleClientId.trim(),
        admin_allowed_emails: parsedAdminAllowedEmails,
        domain_lock_enabled: domainLockEnabled,
        allowed_domains:
          domainLockEnabled || (settings?.allowed_domains || []).length > 0
            ? parsedAllowedDomains
            : parsedAllowedDomains.join('\n') !== (currentBrowserHost || '')
              ? parsedAllowedDomains
              : [],
      });
      applyLoaded(res.data);
      onSettingsSaved?.();
      notify('Đã lưu cài đặt đồng bộ cho toàn bộ quầy thu ngân');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cài đặt thất bại', 'error');
    } finally {
      setSaving(false);
    }
  };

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
      setNewMakeDefault(false);
      onSettingsSaved?.();
      notify('Đã lưu tài khoản ngân hàng — toàn bộ màn hình QR & Thu tiền sẽ tự dùng ngay');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể lưu tài khoản ngân hàng', 'error');
    } finally {
      setSavingAcc(false);
    }
  };

  const handleSetDefaultAcc = async (id: number) => {
    try {
      const res = await api.setDefaultBankAccount(id);
      setAccounts(res.data);
      onSettingsSaved?.();
      notify('Đã đặt làm tài khoản nhận tiền mặc định');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể đổi tài khoản mặc định', 'error');
    }
  };

  const handleSaveAliases = async (id: number) => {
    setSavingAliasId(id);
    try {
      const res = await api.updateBankAccount(id, { aliases: editingAliasInput });
      setAccounts(res.data);
      setEditingAliasAccId(null);
      onSettingsSaved?.();
      notify('Đã cập nhật alias cho tài khoản ngân hàng');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật alias thất bại', 'error');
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
      onSettingsSaved?.();
      notify(
        deleteAccWithTx
          ? `Đã xoá tài khoản và ${delCount} giao dịch liên quan`
          : 'Đã xoá tài khoản khỏi danh bạ (giữ nguyên giao dịch)',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá tài khoản thất bại', 'error');
    }
  };

  const handleTestVoice = async () => {
    setTestingVoice(true);
    try {
      await unlockAudioEngine();
      if (voicePrefs.voiceEnabled) {
        const ttsPrompt = buildTransactionTtsPrompt(
          {
            amount: 250000,
            transaction_type: 'credit',
            bank_name: 'Vietcombank',
            order_id: 'DH1024',
          },
          {
            includeBank: voicePrefs.includeBank,
            includeOrder: voicePrefs.includeOrder,
          },
        );
        speakVietnamese(ttsPrompt, {
          rate: voicePrefs.rate,
          pitch: voicePrefs.pitch,
          volume: voicePrefs.volume,
          voicePreset: voicePrefs.voicePreset,
          engineMode: voicePrefs.engineMode,
          nativeVoiceURI: voicePrefs.nativeVoiceURI,
          playChimeFirst: voicePrefs.chimeEnabled,
          interruptCurrent: true,
        });
      } else if (voicePrefs.chimeEnabled) {
        playTingTingSound(voicePrefs.volume);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể phát âm thanh thử', 'error');
    } finally {
      setTestingVoice(false);
    }
  };

  const handleRotate = async (target: 'api_key' | 'hmac' | 'staff_token') => {
    setRotating(true);
    try {
      const res = await api.rotateKeys(target);
      applyLoaded(res.data);
      setConfirmRotate(null);
      notify(
        target === 'api_key'
          ? 'Đã tạo mã kết nối điện thoại mới (nhớ dán lại vào iPhone / Android)'
          : target === 'staff_token'
            ? 'Đã đổi đường dẫn chia sẻ cho Thu ngân (link cũ không còn hiệu lực)'
            : 'Đã tạo mã chữ ký bảo mật mới',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Đổi khoá thất bại', 'error');
    } finally {
      setRotating(false);
    }
  };

  const activeAiPreset = useMemo(
    () =>
      OPENAI_PROVIDER_PRESETS.find((p) => p.baseUrl && sameOriginLoose(p.baseUrl, aiCustomBaseUrl)) ||
      OPENAI_PROVIDER_PRESETS[OPENAI_PROVIDER_PRESETS.length - 1],
    [aiCustomBaseUrl],
  );

  const resolvedPreviewEndpoint = useMemo(
    () => previewChatCompletionsUrl(aiCustomBaseUrl),
    [aiCustomBaseUrl],
  );

  const modelSuggestions = useMemo(() => {
    const merged = [...fetchedAiModels, ...(activeAiPreset?.models || [])];
    return Array.from(new Set(merged.map((m) => m.trim()).filter(Boolean)));
  }, [fetchedAiModels, activeAiPreset]);

  const handleApplyAiPreset = (preset: OpenAiProviderPreset) => {
    setAiProvider('openai_compatible');
    setFetchedAiModels([]);
    setAiTestResult(null);

    if (preset.id === 'custom') {
      const wasKnownPreset = OPENAI_PROVIDER_PRESETS.some(
        (p) => p.baseUrl && sameOriginLoose(p.baseUrl, aiCustomBaseUrl),
      );
      if (wasKnownPreset) {
        setAiCustomBaseUrl('');
        setAiCustomTextModel('');
        setAiCustomVisionModel('');
        if (aiCustomApiKey.includes('••••')) setAiCustomApiKey('');
      }
      return;
    }

    if (aiCustomBaseUrl.trim() && !sameOriginLoose(aiCustomBaseUrl, preset.baseUrl) && aiCustomApiKey.includes('••••')) {
      setAiCustomApiKey('');
    }
    setAiCustomBaseUrl(preset.baseUrl);
    setAiCustomTextModel(preset.textModel);
    setAiCustomVisionModel(preset.visionModel);
  };

  const handleFetchAiModels = async () => {
    const cleanUrl = aiCustomBaseUrl.trim();
    if (!cleanUrl) {
      notify('Vui lòng chọn nhà cung cấp hoặc nhập Base URL trước', 'error');
      return;
    }
    setLoadingAiModels(true);
    try {
      const res = await api.fetchAiModels({
        base_url: cleanUrl,
        api_key: aiCustomApiKey.trim(),
      });
      setFetchedAiModels(res.data.models);
      if (res.data.models.length > 0 && !aiCustomTextModel.trim()) {
        setAiCustomTextModel(res.data.models[0]);
      }
      notify(`Đã tải ${res.data.models.length} model từ máy chủ AI`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không lấy được danh sách model', 'error');
    } finally {
      setLoadingAiModels(false);
    }
  };

  const handleSaveAiConfig = async () => {
    setSavingAiConfig(true);
    try {
      const res = await api.updateSettings({
        ai_fallback_enabled: aiFallbackEnabled,
        ai_model: aiModel.trim(),
        ai_provider: aiProvider,
        ai_custom_base_url: aiCustomBaseUrl.trim(),
        ai_custom_api_key: aiCustomApiKey.trim(),
        ai_custom_text_model: aiCustomTextModel.trim(),
        ai_custom_vision_model: aiCustomVisionModel.trim(),
        ai_workers_fallback: aiWorkersFallback,
        ai_fallback_telegram_notify: aiFallbackTelegramNotify,
        ...(Object.fromEntries(
          AI_PROMPT_DEFINITIONS.map((def) => [def.settingKey, sanitizeAiPromptByKey(def.key, aiSystemPrompts[def.key])]),
        ) as Record<string, string>),
      });
      applyLoaded(res.data);
      onSettingsSaved?.();
      notify(
        res.data.ai_provider === 'openai_compatible'
          ? 'Đã lưu cấu hình API AI riêng (OpenAI-compatible)'
          : 'Đã lưu cấu hình Cloudflare Workers AI',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cấu hình AI thất bại', 'error');
    } finally {
      setSavingAiConfig(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await api.testAi({
        text: aiTestText,
        sender: aiTestSender.trim() || 'MoMo',
        draft_ai: {
          ai_provider: aiProvider,
          ai_model: aiModel.trim(),
          ai_custom_base_url: aiCustomBaseUrl.trim(),
          ai_custom_api_key: aiCustomApiKey.trim(),
          ai_custom_text_model: aiCustomTextModel.trim(),
          ai_custom_vision_model: aiCustomVisionModel.trim(),
          ai_workers_fallback: aiWorkersFallback,
          ai_fallback_telegram_notify: aiFallbackTelegramNotify,
          ai_classifier_prompt: sanitizeAiPromptByKey('classifier', aiSystemPrompts.classifier),
          ai_classifier_user_prompt: sanitizeAiPromptByKey('classifier_user', aiSystemPrompts.classifier_user),
        },
      });
      setAiTestResult(res.data);
      if (res.data.used_ai) {
        notify(`Đã chạy thử thành công qua ${aiProviderLabel(res.data.provider)} (${res.data.model})`);
      } else if (res.data.ai_error) {
        notify(`API AI gặp lỗi: ${res.data.ai_error}`, 'error');
      } else {
        notify(
          res.data.ai_bound
            ? 'Đã chạy kiểm tra bằng bộ lọc thông minh AI'
            : 'Bộ lọc thông minh AI chưa sẵn sàng',
          'info',
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi kiểm tra phân loại tin nhắn', 'error');
    } finally {
      setTestingAi(false);
    }
  };

  const handleSaveTelegram = async () => {
    const parsedChartScale = parseChartImageQualityInput(chartImageScale);
    if (parsedChartScale === null) {
      notify('Chất lượng ảnh biểu đồ phải từ 1x đến 4x (hoặc chiều rộng 640 đến 2560 px)', 'error');
      return;
    }
    setSaving(true);
    try {
      const parsedAllowed = teleAllowedUsers
        .split(/[\s,;]+/)
        .map((v) => v.trim())
        .filter((v) => /^-?\d{4,20}$/.test(v));
      const saved = await api.updateSettings({
        telegram_enabled: teleEnabled,
        telegram_bot_token: teleToken.trim(),
        telegram_chat_id: teleChatId.trim(),
        telegram_hidden_chat_id: teleHiddenChatId.trim(),
        telegram_hidden_mode: teleHiddenMode,
        telegram_allowed_users: parsedAllowed,
        telegram_qr_ttl_minutes: Math.min(1440, Math.max(1, Number(teleQrTtl) || 10)),
        telegram_miniapp_enabled: teleMiniAppEnabled,
        telegram_menu_buttons: teleMenuButtons,
        telegram_menu_columns: teleMenuColumns,
        chart_image_scale: parseChartImageQualityInput(chartImageScale) ?? DEFAULT_CHART_IMAGE_SCALE,
      });
      applyLoaded(saved.data);
      notify('Đã lưu cấu hình Telegram!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cấu hình Telegram thất bại', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTele(true);
    try {
      const parsedAllowed = teleAllowedUsers
        .split(/[\s,;]+/)
        .map((v) => v.trim())
        .filter((v) => /^-?\d{4,20}$/.test(v));
      const saved = await api.updateSettings({
        telegram_enabled: true,
        telegram_bot_token: teleToken.trim(),
        telegram_chat_id: teleChatId.trim(),
        telegram_hidden_chat_id: teleHiddenChatId.trim(),
        telegram_hidden_mode: teleHiddenMode,
        telegram_allowed_users: parsedAllowed,
        telegram_qr_ttl_minutes: Math.min(1440, Math.max(1, Number(teleQrTtl) || 10)),
        telegram_miniapp_enabled: teleMiniAppEnabled,
        telegram_menu_buttons: teleMenuButtons,
        telegram_menu_columns: teleMenuColumns,
        chart_image_scale: parseChartImageQualityInput(chartImageScale) ?? DEFAULT_CHART_IMAGE_SCALE,
      });
      applyLoaded(saved.data);
      const res = await api.testTelegram();
      if (res.data.ok) notify('Đã gửi tin nhắn mẫu tới tất cả Chat ID Telegram!');
      else notify(res.data.description || 'Gửi Telegram thất bại — hãy kiểm tra lại mã bot và Chat ID', 'error');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi kết nối Telegram', 'error');
    } finally {
      setTestingTele(false);
    }
  };

  const handleSetupTelegramBot = async () => {
    setSettingUpBot(true);
    try {
      const parsedAllowed = teleAllowedUsers
        .split(/[\s,;]+/)
        .map((v) => v.trim())
        .filter((v) => /^-?\d{4,20}$/.test(v));
      const saved = await api.updateSettings({
        telegram_enabled: teleEnabled,
        telegram_bot_token: teleToken.trim(),
        telegram_chat_id: teleChatId.trim(),
        telegram_hidden_chat_id: teleHiddenChatId.trim(),
        telegram_hidden_mode: teleHiddenMode,
        telegram_allowed_users: parsedAllowed,
        telegram_qr_ttl_minutes: Math.min(1440, Math.max(1, Number(teleQrTtl) || 10)),
        telegram_miniapp_enabled: teleMiniAppEnabled,
        telegram_menu_buttons: teleMenuButtons,
        telegram_menu_columns: teleMenuColumns,
        chart_image_scale: parseChartImageQualityInput(chartImageScale) ?? DEFAULT_CHART_IMAGE_SCALE,
      });
      applyLoaded(saved.data);
      const res = await api.setupTelegramBot();
      if (res.data.info) setTeleWebhookInfo(res.data.info);
      if (showTeleWebhookSecret) {
        void api.revealTelegramWebhookSecret().then((r) => setTeleWebhookSecret(r.data.telegram_webhook_secret || '')).catch(() => {});
      }
      if (res.data.ok) {
        notify('Đã kích hoạt Bot Telegram, Webhook & Menu lệnh (/menu, /homnay, /the)!');
      } else {
        notify(res.data.description || 'Không thể kích hoạt Bot Telegram', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi cài đặt Webhook Bot Telegram', 'error');
    } finally {
      setSettingUpBot(false);
    }
  };

  const handleChangePassword = async () => {
    setPasswordError('');
    if (!currentPasswordInput) {
      setPasswordError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (newPasswordInput.length < 8 || newPasswordInput.length > 128) {
      setPasswordError('Mật khẩu mới cần dài từ 8 đến 128 ký tự.');
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setPasswordError('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }
    setChangingPassword(true);
    try {
      await api.changePassword(currentPasswordInput, newPasswordInput);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmPasswordInput('');
      notify('Đã đổi mật khẩu quản trị và làm mới phiên hiện tại');
      onSettingsSaved?.();
      void loadAdminSessions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đổi mật khẩu quản trị';
      setPasswordError(msg);
      notify(msg, 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleRevokeAdminSession = async (id: number) => {
    setRevokingAdminSessionId(id);
    try {
      await api.revokeAdminSession(id);
      notify('Đã thu hồi phiên đăng nhập thiết bị');
      await loadAdminSessions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể thu hồi phiên đăng nhập', 'error');
    } finally {
      setRevokingAdminSessionId(null);
    }
  };

  const handleRevokeOtherAdminSessions = async () => {
    setRevokingOtherSessions(true);
    try {
      await api.revokeOtherAdminSessions();
      notify('Đã đăng xuất toàn bộ các thiết bị khác');
      await loadAdminSessions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể đăng xuất các thiết bị khác', 'error');
    } finally {
      setRevokingOtherSessions(false);
    }
  };

  const displayApiKey = settings?.ingest_api_key
    ? showApiKey
      ? settings.ingest_api_key
      : `${settings.ingest_api_key.slice(0, 8)}••••••••••••••••••••`
    : '';

  const displayHmac = settings?.ingest_hmac_secret
    ? showHmac
      ? settings.ingest_hmac_secret
      : `${settings.ingest_hmac_secret.slice(0, 8)}••••••••••••••••••••`
    : '';

  const defaultAcc = accounts.find((a) => a.is_default) ?? accounts[0] ?? null;

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>{SETTINGS_TAB_TITLES[subTab].title}</h1>
          <p>
            Thiết lập 1 lần duy nhất tài khoản ngân hàng, thông tin quán, loa đọc tiền và bảo mật — tự động áp dụng cho mọi màn hình thu tiền.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {defaultAcc && (
            <span className="badge badge-success mono">
              TK mặc định: {defaultAcc.bank_code} · {defaultAcc.account_number}
            </span>
          )}
          <span className={teleEnabled ? 'badge badge-brand' : 'badge badge-neutral'}>
            {teleEnabled ? 'Telegram Bật' : 'Telegram Tắt'}
          </span>
          <button
            type="button"
            className={aiFallbackEnabled ? 'badge badge-success' : 'badge badge-neutral'}
            style={{ cursor: 'pointer', border: 'none' }}
            onClick={() => setSubTab('inbound')}
            title="Mở nhanh cài đặt AI"
          >
            {!aiFallbackEnabled
              ? 'AI: Đang tắt'
              : aiProvider === 'openai_compatible'
                ? 'AI: API riêng'
                : 'AI: Cloudflare Free'}
          </button>
        </div>
      </header>

      <div className="notice notice-info settings-ai-tip">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <Bot size={17} style={{ flexShrink: 0, color: 'var(--brand-ink)' }} aria-hidden="true" />
          <span style={{ fontSize: '13px', lineHeight: 1.45 }}>
            <strong>Mẹo nhanh:</strong> Bạn có thể nhờ Trợ lý AI (MCP) tự động cấu hình cửa hàng, mẫu hoá đơn &amp; danh mục món
          </span>
        </div>
        {onNavigate && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onNavigate('mcp')}
          >
            <Bot size={13} aria-hidden="true" />
            <span>Mở Trợ lý AI (MCP)</span>
          </button>
        )}
      </div>

      {/* Sub-tabs navigation (8 focused tabs) */}
      <div style={{ marginBottom: 18 }}>
        <div className="segmented" role="tablist" aria-label="Nhóm cấu hình" style={{ flexWrap: 'wrap', gap: 4 }}>
          {[
            { id: 'store', label: 'Cửa hàng & QR', Icon: Store },
            { id: 'receipt', label: 'Hoá đơn & Món', Icon: Palette },
            { id: 'navigation', label: 'Điều hướng', Icon: SlidersHorizontal },
            { id: 'voice', label: 'Loa & Chuông', Icon: Volume2 },
            { id: 'telegram', label: 'Telegram Bot', Icon: Send },
            { id: 'inbound', label: 'Email & Mã đơn', Icon: Mail },
            { id: 'ai', label: 'AI & Prompts', Icon: Sparkles },
            { id: 'categories', label: 'Danh mục thu chi', Icon: FolderTree },
            { id: 'report_rules', label: 'Ẩn báo cáo', Icon: EyeOff },
            { id: 'precious', label: 'Vàng & Ngoại tệ', Icon: Coins },
            { id: 'events', label: 'Hiếu Hỉ & Lịch', Icon: CalendarHeart },
            { id: 'staff', label: 'Nhân viên & Quyền', Icon: Users },
            { id: 'security', label: 'Đăng nhập & 2FA', Icon: Shield },
            { id: 'devices', label: 'Thiết bị & Khoá', Icon: Laptop },
            { id: 'audit', label: 'Nhật ký', Icon: ShieldAlert },
            { id: 'backup', label: 'Sao lưu', Icon: Database },
            { id: 'status', label: 'Trạng thái HT', Icon: Activity },
            { id: 'reset', label: 'Reset dữ liệu', Icon: RotateCcw, danger: true },
          ].map(({ id, label, Icon, danger }) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className={active ? 'is-active' : ''}
                onClick={() => setSubTab(id as NormalizedSettingsTab)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  ...(danger && !active ? { color: 'var(--danger, #c62828)' } : {}),
                }}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        <p style={{ margin: '8px 2px 0', fontSize: '12.5px', color: 'var(--ink-muted)' }}>
          {SETTINGS_TAB_TITLES[subTab].subtitle}
        </p>
      </div>

      {subTab === 'navigation' && (
        <>
        <section className="panel" style={{ marginBottom: 18 }}>
          <div className="panel-header">
            <div>
              <h2>Thanh điều hướng nhanh (Điện thoại)</h2>
              <p className="panel-sub">
                Tuỳ chỉnh trực tiếp các nút truy cập nhanh dưới đáy màn hình điện thoại — không cần mở popup.
              </p>
            </div>
          </div>
          <div className="panel-body">
            <MobileQuickNavEditor
              items={mobileQuickNav}
              hidden={mobileQuickNavHidden}
              enabledModules={enabledModules}
              onSaved={(next, nextHidden) => {
                setMobileQuickNav(next);
                setMobileQuickNavHidden(nextHidden);
                onQuickNavSaved?.(next, nextHidden);
              }}
            />
          </div>
        </section>

        <section className="panel" style={{ marginTop: 14 }}>
          <div className="panel-header">
            <div>
              <h2>Nút nổi truy cập nhanh</h2>
              <p className="panel-sub">
                Nút tròn nổi mặc định ở góc dưới bên phải, có thể kéo thả tự do. Bấm vào để mở nhanh Ghi giao dịch, Quét bill và các màn hình hay dùng.
              </p>
            </div>
          </div>
          <div className="panel-body">
            <MobileQuickNavEditor
              variant="floating"
              items={floatingQuickNav}
              hidden={floatingQuickNavHidden}
              layout={floatingQuickNavLayout}
              showCustomize={floatingQuickNavShowCustomize}
              enabledModules={enabledModules}
              onSaved={(next, nextHidden, nextLayout, nextShowCustomize) => {
                const resolvedLayout = normalizeFloatingQuickNavLayout(nextLayout ?? floatingQuickNavLayout);
                const resolvedShowCustomize =
                  typeof nextShowCustomize === 'boolean' ? nextShowCustomize : floatingQuickNavShowCustomize;
                setFloatingQuickNav(next);
                setFloatingQuickNavHidden(nextHidden);
                setFloatingQuickNavLayout(resolvedLayout);
                setFloatingQuickNavShowCustomize(resolvedShowCustomize);
                onFloatingQuickNavSaved?.(next, nextHidden, resolvedLayout, resolvedShowCustomize);
              }}
            />
          </div>
        </section>
        </>
      )}

      {/* Centralized D1 Settings Form */}
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {subTab === 'store' && (
          <>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Store size={17} aria-hidden="true" />
                  <span>Thông tin cửa hàng, Hoá đơn &amp; Màn hình QR Quầy</span>
                </h2>
                <p className="panel-sub">
                  Hiển thị tự động trên đầu bill in K58/K80/A5, trang Link thanh toán công khai (<code className="mono">/pay/...</code>) và Màn hình QR đặt tại quầy.
                </p>
              </div>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Tên phần mềm / Giao diện</span>
                  <input
                    className="input"
                    maxLength={80}
                    placeholder="VD: Sổ Thu Chi Cá Nhân"
                    value={appTitleInput}
                    onChange={(e) => setAppTitleInput(e.target.value)}
                  />
                  <span className="field-hint">
                    Hiển thị trên thanh tiêu đề, trang đăng nhập, tab trình duyệt và toàn bộ giao diện (để trống để dùng tên mặc định).
                  </span>
                </label>
                <label className="field">
                  <span className="field-label">Tên cửa hàng / Shop</span>
                  <input
                    className="input"
                    placeholder="VD: Cà phê Mộc / Shop Thành Nam"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Số điện thoại / Hotline (in trên bill)</span>
                  <input
                    className="input mono"
                    placeholder="VD: 0909 123 456"
                    value={shopPhone}
                    onChange={(e) => setShopPhone(e.target.value)}
                  />
                </label>
              </div>

              <label className="field">
                <span className="field-label">Địa chỉ cửa hàng (in trên đầu bill)</span>
                <input
                  className="input"
                  placeholder="VD: 123 Nguyễn Trãi, Q.1, TP.HCM"
                  value={shopAddress}
                  onChange={(e) => setShopAddress(e.target.value)}
                />
              </label>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Email tiếp nhận khiếu nại &amp; yêu cầu dữ liệu</span>
                  <input
                    type="email"
                    className="input"
                    placeholder="VD: hotro@shopcuaban.vn"
                    value={shopEmail}
                    onChange={(e) => setShopEmail(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Mã số thuế / Mã số hộ kinh doanh (tùy chọn)</span>
                  <input
                    className="input mono"
                    placeholder="VD: 0123456789"
                    value={shopTaxId}
                    onChange={(e) => setShopTaxId(e.target.value)}
                  />
                </label>
              </div>

              <label className="field">
                <span className="field-label">Ghi chú thuế &amp; phí vận chuyển trên trang /pay/:slug</span>
                <input
                  className="input"
                  placeholder="VD: Giá đã bao gồm VAT, chưa gồm phí ship (nếu có)"
                  value={checkoutTaxNote}
                  onChange={(e) => setCheckoutTaxNote(e.target.value)}
                />
              </label>

              <label className="field">
                <span className="field-label">Chính sách đổi trả / hoàn tiền &amp; xử lý chuyển dư (tùy chọn)</span>
                <textarea
                  className="input"
                  rows={2}
                  placeholder="VD: Hỗ trợ đổi trả trong 7 ngày nếu sản phẩm lỗi; hoàn lại tiền chuyển dư trong 24h qua tài khoản ngân hàng."
                  value={shopRefundPolicy}
                  onChange={(e) => setShopRefundPolicy(e.target.value)}
                />
              </label>

              <label className="checkbox-row" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={publicMaskCustomerName}
                  onChange={(e) => setPublicMaskCustomerName(e.target.checked)}
                />
                <span>Che bớt tên khách hàng trên link thanh toán công khai <code>/pay/:slug</code></span>
              </label>

              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <div className="field-label" style={{ marginBottom: 2 }}>
                      Độ trễ tìm kiếm tự động trên Lịch sử giao dịch (ms)
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                      Chờ ngừng gõ đủ số mili-giây mới gọi API tìm kiếm (mặc định <strong>250ms</strong>, đặt <strong>0</strong> để tìm ngay mỗi ký tự hoặc bấm Enter để tìm tức thì).
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={50}
                      className="input mono"
                      style={{ width: 96, textAlign: 'right' }}
                      aria-label="Độ trễ tìm kiếm tự động (ms)"
                      value={searchDebounceMs}
                      onChange={(e) => setSearchDebounceMs(e.target.value)}
                    />
                    <span className="mono" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>ms</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    { value: '0', label: '0ms (Tức thì)' },
                    { value: '250', label: '250ms (Mặc định)' },
                    { value: '500', label: '500ms' },
                    { value: '800', label: '800ms' },
                  ].map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      className={`filter-chip${searchDebounceMs === preset.value ? ' is-active' : ''}`}
                      onClick={() => setSearchDebounceMs(preset.value)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flat-well" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                Các thông tin pháp lý trên sẽ tự động điền vào trang{' '}
                <a
                  href="/chinh-sach-bao-mat"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--accent)', fontWeight: 600 }}
                >
                  Xem trang Chính sách bảo mật công khai (/chinh-sach-bao-mat)
                </a>{' '}
                và chân trang thanh toán <code>/pay/:slug</code> để hỗ trợ tuân thủ quy định bảo vệ dữ liệu &amp; TMĐT tại Việt Nam.
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Câu ghi chú cuối hoá đơn</span>
                  <input
                    className="input"
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Lời nhắc dưới mã QR tại quầy</span>
                  <input
                    className="input"
                    value={qrSubtitle}
                    onChange={(e) => setQrSubtitle(e.target.value)}
                  />
                </label>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="field-label">Mẫu nội dung chuyển khoản nhanh trên Màn hình QR Quầy</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setQrPresetTags(DEFAULT_QR_TAGS)}
                  >
                    Đặt lại mặc định
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {qrPresetTags.map((tag) => (
                    <span
                      key={tag}
                      className="badge badge-neutral mono"
                      style={{ padding: '4px 8px 4px 10px', gap: 6, fontSize: '12.5px' }}
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => setQrPresetTags((prev) => prev.filter((t) => t !== tag))}
                        aria-label={`Xoá mẫu ${tag}`}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          padding: 0,
                          display: 'inline-flex',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="copy-row" style={{ maxWidth: 460, marginTop: 4 }}>
                  <input
                    className="input mono"
                    placeholder="Thêm mẫu nhanh (VD: BAN 03, SHIP COD)..."
                    value={newQrTagInput}
                    onChange={(e) => setNewQrTagInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addQrTag();
                      }
                    }}
                  />
                  <button type="button" className="btn" onClick={addQrTag}>
                    <Plus size={14} aria-hidden="true" />
                    <span>Thêm</span>
                  </button>
                </div>
              </div>

              {settings && (
                <div className="flat-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {receiptLogo && (
                      <img
                        src={receiptLogo}
                        alt="Logo hoá đơn hiện tại"
                        width={38}
                        height={38}
                        className={`r-logo-img is-${receiptStyle.logo_shape}`}
                        style={{ border: '1px solid var(--border-subtle)' }}
                      />
                    )}
                    <div style={{ fontSize: '13px', lineHeight: 1.45 }}>
                      <div>
                        <strong>Mẫu hoá đơn mặc định:</strong> {getReceiptTemplateMeta(receiptStyle.template).name}
                      </div>
                      <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>
                        {receiptLogo ? 'Đã gắn logo riêng cho hoá đơn.' : 'Chưa gắn logo riêng — có thể tự tải lên hoặc chọn từ 10 biểu tượng sẵn.'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSubTab('receipt')}
                  >
                    <Palette size={13} aria-hidden="true" />
                    <span>Tuỳ chỉnh 10 mẫu &amp; Logo →</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          </>
        )}

        {subTab === 'navigation' && (
          <SidebarManagerPanel
            layout={sidebarLayout}
            enabledModules={enabledModules}
            onChangeLayout={setSidebarLayout}
            onChangeEnabledModules={setEnabledModules}
          />
        )}

        {subTab === 'receipt' && (
          <>
          <section className="panel" style={{ marginBottom: 18 }}>
            <div className="panel-header">
              <div>
                <h2>Số hoá đơn / Mã đơn mặc định</h2>
                <p className="panel-sub">
                  Cấu hình cách hệ thống tự tạo Số hoá đơn mới trong mục In hoá đơn. Chữ đầu này cũng tự động được nhận diện khi khách chuyển khoản kèm mã đơn.
                </p>
              </div>
              <span className="badge badge-brand mono">
                Mẫu: {formatBillCode(billPrefix, billSeqMode, billNextSeq)}
              </span>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-grid-3">
                <label className="field">
                  <span className="field-label">Chữ đầu mã hoá đơn</span>
                  <input
                    className="input mono"
                    placeholder="VD: HD, BILL, CAFE"
                    value={billPrefix}
                    onChange={(e) => setBillPrefix(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10))}
                  />
                </label>

                <label className="field">
                  <span className="field-label">Kiểu tạo số hoá đơn</span>
                  <select
                    className="select"
                    value={billSeqMode}
                    onChange={(e) => setBillSeqMode(e.target.value as BillSeqMode)}
                  >
                    <option value="date_random">Theo ngày + 3 số (VD: HD0412839)</option>
                    <option value="counter">Số thứ tự tăng dần (VD: HD0001, HD0002)</option>
                    <option value="random">5 chữ số ngẫu nhiên (VD: HD48291)</option>
                  </select>
                </label>

                {billSeqMode === 'counter' ? (
                  <label className="field">
                    <span className="field-label">Số thứ tự kế tiếp</span>
                    <input
                      type="number"
                      min={1}
                      max={9999999}
                      className="input mono"
                      value={billNextSeq}
                      onChange={(e) => setBillNextSeq(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                    />
                  </label>
                ) : (
                  <div className="field">
                    <span className="field-label">Ví dụ mã sẽ tạo</span>
                    <div className="flat-well mono" style={{ padding: '9px 12px', fontSize: '13.5px', fontWeight: 700 }}>
                      {formatBillCode(billPrefix, billSeqMode, billNextSeq)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="panel" style={{ marginTop: 18 }}>
            <div className="panel-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <ShoppingBag size={17} aria-hidden="true" />
                  <span>Danh sách món / dịch vụ &amp; Kết nối nguồn hàng có sẵn</span>
                </h2>
                <p className="panel-sub">
                  Nhân viên chỉ cần gõ tìm và bấm chọn món trong lúc tạo hoá đơn, không phải gõ lại tên và giá thủ công.
                </p>
              </div>
              <span className="badge badge-neutral">
                {catalogPresetItems.length} món đã lưu
              </span>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '13.5px' }}>
                    1. Nối nguồn hàng có sẵn &amp; Ghép cột dữ liệu (Web / Google Trang tính / AI)
                  </strong>
                  <div className="segmented" role="tablist" aria-label="Cách lấy danh sách món">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={catalogSourceMode === 'url'}
                      className={catalogSourceMode === 'url' ? 'is-active' : ''}
                      onClick={() => setCatalogSourceMode('url')}
                    >
                      Từ đường dẫn (URL)
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={catalogSourceMode === 'paste_json'}
                      className={catalogSourceMode === 'paste_json' ? 'is-active' : ''}
                      onClick={() => setCatalogSourceMode('paste_json')}
                    >
                      Dán JSON từ AI
                    </button>
                  </div>
                </div>

                {catalogSourceMode === 'url' ? (
                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Đường dẫn lấy danh sách sản phẩm (catalog_api_url)</span>
                      <input
                        type="url"
                        className="input mono"
                        placeholder="https://shopcuaban.vn/api/products hoặc https://script.google.com/macros/s/.../exec"
                        value={catalogApiUrl}
                        onChange={(e) => {
                          const nextUrl = e.target.value;
                          if (
                            settings?.catalog_api_url &&
                            nextUrl.trim() &&
                            !sameOriginLoose(settings.catalog_api_url, nextUrl) &&
                            catalogApiKey.includes('••••')
                          ) {
                            setCatalogApiKey('');
                          }
                          setCatalogApiUrl(nextUrl);
                        }}
                      />
                    </label>

                    <div className="field">
                      <label htmlFor="catalog-api-key-input" className="field-label">
                        Mã khoá bảo mật (nếu web của bạn có yêu cầu)
                      </label>
                      <div className="input-with-action">
                        <input
                          id="catalog-api-key-input"
                          type={showCatalogKey || catalogApiKey.includes('••••') ? 'text' : 'password'}
                          className="input mono"
                          style={{ paddingRight: 36 }}
                          placeholder="Bỏ trống nếu đường dẫn mở công khai"
                          value={catalogApiKey}
                          onChange={(e) => setCatalogApiKey(e.target.value)}
                        />
                        <button
                          type="button"
                          className="input-trailing-btn"
                          disabled={revealingCatalogKey}
                          onClick={async () => {
                            if (catalogApiKey.includes('••••')) {
                              setRevealingCatalogKey(true);
                              try {
                                const res = await api.revealAiKey();
                                const raw = res.data.catalog_api_key || '';
                                setRevealedCatalogKeyValue(raw);
                                setCatalogApiKey(raw);
                                setShowCatalogKey(true);
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Không lấy được mã khoá đã lưu', 'error');
                              } finally {
                                setRevealingCatalogKey(false);
                              }
                            } else {
                              setShowCatalogKey((v) => !v);
                            }
                          }}
                          aria-label={showCatalogKey ? 'Ẩn mã khoá' : 'Hiện mã khoá'}
                        >
                          {showCatalogKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <label className="field">
                    <span className="field-label">Dán đoạn dữ liệu JSON mà ChatGPT / Claude / Gemini xuất ra</span>
                    <textarea
                      className="textarea mono"
                      rows={5}
                      placeholder={'[\n  { "name": "Cà phê sữa đá", "price": 29000, "sku": "CF01", "unit": "Ly" },\n  { "name": "Trà đào cam sả", "price": 35000, "sku": "TD02", "unit": "Ly" }\n]'}
                      value={pastedAiJson}
                      onChange={(e) => setPastedAiJson(e.target.value)}
                    />
                  </label>
                )}

                <div className="field">
                  <span className="field-label">Kiểu dữ liệu nguồn (chọn nhanh hoặc tự ghép cột)</span>
                  <div className="chip-group">
                    {(
                      [
                        ['auto', 'Tự nhận diện'],
                        ['sheets', 'Google Trang tính'],
                        ['woocommerce', 'WordPress / Woo'],
                        ['shopify', 'Shopify / Haravan'],
                        ['airtable', 'Airtable'],
                        ['custom', 'Tự ghép cột (JSON Map)'],
                      ] as const
                    ).map(([presetKey, label]) => (
                      <button
                        key={presetKey}
                        type="button"
                        className={`filter-chip${catalogMapping.preset === presetKey ? ' is-active' : ''}`}
                        onClick={() => selectCatalogPreset(presetKey)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void handleTestCatalogApi()}
                    disabled={
                      testingCatalog ||
                      (catalogSourceMode === 'url' ? !catalogApiUrl.trim() : !pastedAiJson.trim())
                    }
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>
                      {testingCatalog
                        ? 'Đang đọc cấu trúc...'
                        : catalogSourceMode === 'url'
                          ? 'Kiểm tra & Đọc cấu trúc'
                          : 'Đọc thử dữ liệu JSON'}
                    </span>
                  </button>
                  {catalogSourceMode === 'paste_json' && catalogTestResult && catalogTestResult.allItems.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={importTestedItemsToPreset}
                    >
                      <Plus size={13} aria-hidden="true" />
                      <span>Nạp {catalogTestResult.allItems.length} món vào Menu của quán</span>
                    </button>
                  )}
                  {catalogTestResult && (
                    <span className={catalogTestResult.count > 0 ? 'badge badge-success' : 'badge badge-neutral'}>
                      Đọc được {catalogTestResult.count} sản phẩm
                    </span>
                  )}
                </div>

                <details
                  className="raw-details"
                  open={showMapperFields}
                  onToggle={(e) => setShowMapperFields(e.currentTarget.open)}
                >
                  <summary>
                    <span>Ghép cột dữ liệu nâng cao (JSON Map)</span>
                  </summary>
                  <div
                    className="raw-details-body"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <datalist id="catalog-array-paths">
                      {(catalogTestResult?.detectedArrayPaths || []).map((p) => (
                        <option key={p || '__root__'} value={p}>
                          {p || '(Mảng ở ngoài cùng)'}
                        </option>
                      ))}
                    </datalist>
                    <datalist id="catalog-sample-keys">
                      {(catalogTestResult?.sampleKeys || []).map((k) => (
                        <option key={k} value={k} />
                      ))}
                    </datalist>

                    <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                      Nếu web của bạn đặt tên cột khác (ví dụ <code className="mono">TenMon</code>,{' '}
                      <code className="mono">GiaBan</code> hoặc lồng trong{' '}
                      <code className="mono">variants.0.price</code>), hãy chọn tên cột tương ứng dưới đây. Bỏ trống = hệ thống tự tìm.
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span className="field-label">Vị trí danh sách món (items_path)</span>
                        <input
                          className="input mono"
                          list="catalog-array-paths"
                          placeholder="Tự tìm (VD: data.items, products, records)"
                          value={catalogMapping.items_path}
                          onChange={(e) => updateMappingField('items_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Đơn vị giá trong dữ liệu</span>
                        <select
                          className="select"
                          value={String(catalogMapping.price_multiplier)}
                          onChange={(e) => updateMappingField('price_multiplier', Number(e.target.value) || 1)}
                        >
                          <option value="1">Đúng số tiền VND (VD: 29000 → 29.000 đ)</option>
                          <option value="1000">Viết tắt nghìn đồng (VD: 29 → 29.000 đ)</option>
                        </select>
                      </label>
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span className="field-label">Cột Tên món (name_path)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: name, title, TenMon)"
                          value={catalogMapping.name_path}
                          onChange={(e) => updateMappingField('name_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Cột Giá bán (price_path)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: price, variants.0.price, Gia)"
                          value={catalogMapping.price_path}
                          onChange={(e) => updateMappingField('price_path', e.target.value)}
                        />
                      </label>
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span className="field-label">Cột Mã món / SKU (tuỳ chọn)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: sku, code, MaSP)"
                          value={catalogMapping.sku_path}
                          onChange={(e) => updateMappingField('sku_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Cột Nhóm hàng (tuỳ chọn)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: category, product_type)"
                          value={catalogMapping.category_path}
                          onChange={(e) => updateMappingField('category_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Cột Đơn vị tính (tuỳ chọn)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: unit, DVT)"
                          value={catalogMapping.unit_path}
                          onChange={(e) => updateMappingField('unit_path', e.target.value)}
                        />
                      </label>
                    </div>

                    {catalogTestResult && catalogTestResult.sampleKeys.length > 0 && (
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        <strong>Các cột vừa tìm thấy:</strong>{' '}
                        {catalogTestResult.sampleKeys.slice(0, 14).map((k) => (
                          <code key={k} className="mono" style={{ marginRight: 8 }}>
                            {k}
                          </code>
                        ))}
                      </div>
                    )}
                  </div>
                </details>

                {catalogTestResult && catalogTestResult.sample.length > 0 && (
                  <div className="chip-group">
                    {catalogTestResult.sample.map((item) => (
                      <span key={item.id} className="badge badge-neutral">
                        {item.name} · {formatVND(item.price)}
                      </span>
                    ))}
                  </div>
                )}

                {catalogTestResult && catalogTestResult.rawSample.length > 0 && (
                  <details className="raw-details">
                    <summary>
                      <span>Xem dữ liệu gốc đọc được từ nguồn (2 sản phẩm đầu)</span>
                    </summary>
                    <div className="raw-details-body">
                      <pre className="code-block">{JSON.stringify(catalogTestResult.rawSample, null, 2)}</pre>
                    </div>
                  </details>
                )}

                <details className="raw-details">
                  <summary>
                    <span>
                      Câu lệnh mẫu giao cho AI xuất JSON / Tự sửa qua MCP (Bấm chép 1 chạm)
                    </span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div className="segmented" role="tablist" aria-label="Chọn mẫu câu lệnh AI">
                        {aiPrompts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            role="tab"
                            aria-selected={activeAiPromptTab === p.id}
                            className={activeAiPromptTab === p.id ? 'is-active' : ''}
                            onClick={() => setActiveAiPromptTab(p.id)}
                          >
                            {p.title}
                          </button>
                        ))}
                      </div>
                      {onNavigate && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onNavigate('mcp')}
                        >
                          <Bot size={13} aria-hidden="true" />
                          <span>Mở cấu hình MCP cho AI →</span>
                        </button>
                      )}
                    </div>

                    <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                      {selectedAiPrompt.subtitle}
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: '12.5px' }}>Câu lệnh gửi cho AI (ChatGPT / Claude / Cursor / Antigravity):</strong>
                        <CopyButton value={selectedAiPrompt.prompt} label="Chép câu lệnh AI" />
                      </div>
                      <pre className="code-block" style={{ whiteSpace: 'pre-wrap' }}>{selectedAiPrompt.prompt}</pre>
                    </div>

                    {selectedAiPrompt.script && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: '12.5px' }}>Mã Google Apps Script (dán thẳng vào Extensions → Apps Script):</strong>
                          <CopyButton value={selectedAiPrompt.script} label="Chép mã Google Script" />
                        </div>
                        <pre className="code-block">{selectedAiPrompt.script}</pre>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              <div className="field">
                <span className="field-label">2. Hoặc lưu sẵn danh sách món / dịch vụ trực tiếp tại đây</span>
                <div className="form-grid" style={{ alignItems: 'end' }}>
                  <label className="field">
                    <span className="field-label">Tên món / dịch vụ</span>
                    <input
                      className="input"
                      placeholder="VD: Cà phê muối"
                      value={newMenuItemName}
                      onChange={(e) => setNewMenuItemName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addMenuItem();
                        }
                      }}
                    />
                  </label>
                  <div className="copy-row" style={{ alignItems: 'flex-end' }}>
                    <label className="field" style={{ flex: 1 }}>
                      <span className="field-label">Đơn giá (VND)</span>
                      <input
                        className="input mono"
                        inputMode="numeric"
                        placeholder="VD: 35000"
                        value={newMenuItemPrice}
                        onChange={(e) => setNewMenuItemPrice(e.target.value.replace(/\D/g, ''))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addMenuItem();
                          }
                        }}
                      />
                    </label>
                    <button type="button" className="btn" onClick={addMenuItem}>
                      <Plus size={14} aria-hidden="true" />
                      <span>Thêm món</span>
                    </button>
                  </div>
                </div>

                {catalogPresetItems.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {catalogPresetItems.map((item, idx) => (
                      <span
                        key={`${item.id}-${idx}`}
                        className="badge badge-neutral"
                        style={{ padding: '4px 8px 4px 10px', gap: 6, fontSize: '12.5px' }}
                      >
                        <span>
                          {item.name} · <strong className="mono">{formatVND(item.price)}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCatalogPresetItems((prev) => prev.filter((_, pIdx) => pIdx !== idx))
                          }
                          aria-label={`Xoá ${item.name}`}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'inherit',
                            padding: 0,
                            display: 'inline-flex',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <details className="raw-details" style={{ marginTop: 8 }}>
                  <summary>
                    <span>Nhập nhanh nhiều món cùng lúc (mỗi dòng 1 món)</span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <textarea
                      className="textarea"
                      rows={4}
                      placeholder={'Cà phê sữa đá - 29k\nTrà đào cam sả - 35.000\nBánh mì pate | 25000'}
                      value={bulkMenuText}
                      onChange={(e) => setBulkMenuText(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        ref={menuScanInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => void handleScanMenuImage(e)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={scanningMenuImage}
                        onClick={() => menuScanInputRef.current?.click()}
                      >
                        <Camera size={13} aria-hidden="true" />
                        <span>{scanningMenuImage ? 'Đang quét ảnh...' : 'Quét ảnh menu (AI)'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={importBulkMenu}
                        disabled={!bulkMenuText.trim()}
                      >
                        <Plus size={13} aria-hidden="true" />
                        <span>Nạp danh sách vào menu</span>
                      </button>
                      <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        Nhớ bấm <strong>Lưu toàn bộ Cài đặt</strong> bên dưới sau khi thêm món.
                      </span>
                    </div>
                  </div>
                </details>
              </div>
            </div>
          </section>
          </>
        )}

        {subTab === 'receipt' && (
          <div className="receipt-workspace">
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Palette size={17} aria-hidden="true" />
                    <span>Mẫu hoá đơn (10 kiểu), Logo &amp; Phong cách riêng</span>
                  </h2>
                  <p className="panel-sub">
                    Chọn 1 trong 10 hình dáng hoá đơn, gắn logo cửa hàng và tuỳ chỉnh màu sắc mặc định cho toàn bộ mục In hoá đơn.
                  </p>
                </div>
                <button
                  type="submit"
                  className="btn btn-sm btn-primary"
                  disabled={saving}
                >
                  <Save size={13} aria-hidden="true" />
                  <span>{saving ? 'Đang lưu...' : 'Lưu làm mặc định'}</span>
                </button>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="field">
                  <span className="field-label">10 Mẫu hoá đơn với hình dáng &amp; phong cách khác nhau</span>
                  <div className="template-picker-grid" role="radiogroup" aria-label="Chọn mẫu hoá đơn">
                    {RECEIPT_TEMPLATES.map((tpl) => {
                      const active = receiptStyle.template === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`template-card${active ? ' is-active' : ''}`}
                          onClick={() => applyTemplatePreset(tpl)}
                          style={{ ['--tpl-c' as string]: tpl.defaultAccent }}
                        >
                          <div className={`template-mini-shape shape-${tpl.id}`} aria-hidden="true" />
                          <div className="template-card-title">{tpl.name}</div>
                          <div className="template-card-sub">{tpl.shapeLabel}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <ImageIcon size={15} aria-hidden="true" />
                      <span>Logo cửa hàng trên đầu hoá đơn</span>
                    </strong>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12.5px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={receiptStyle.show_logo}
                        onChange={(e) => setReceiptStyle((p) => ({ ...p, show_logo: e.target.checked }))}
                      />
                      <span>Hiện logo</span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    {receiptLogo ? (
                      <img
                        src={receiptLogo}
                        alt="Xem trước logo cửa hàng"
                        width={52}
                        height={52}
                        className={`r-logo-img is-${receiptStyle.logo_shape}`}
                        style={{ border: '1px solid var(--border-subtle)' }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 52,
                          height: 52,
                          borderRadius: 10,
                          border: '1px dashed var(--border-strong)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--ink-muted)',
                          fontSize: '11px',
                        }}
                      >
                        Chưa có
                      </div>
                    )}

                    <input
                      ref={logoFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => void handleUploadLogoFile(e)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => logoFileInputRef.current?.click()}
                    >
                      <Upload size={13} aria-hidden="true" />
                      <span>Tải ảnh logo từ máy</span>
                    </button>

                    {receiptLogo && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setActivePresetEmblem(null);
                          setReceiptLogo('');
                        }}
                      >
                        <X size={13} aria-hidden="true" />
                        <span>Xoá logo</span>
                      </button>
                    )}
                  </div>

                  <div className="field">
                    <span className="field-label">Hoặc chọn nhanh 1 trong 10 biểu tượng ngành nghề</span>
                    <div className="chip-group">
                      {PRESET_LOGO_EMBLEMS.map((em) => (
                        <button
                          key={em.key}
                          type="button"
                          className={`filter-chip${activePresetEmblem === em.key ? ' is-active' : ''}`}
                          onClick={() => handleSelectPresetEmblem(em.key)}
                        >
                          {em.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-grid">
                    <div className="field">
                      <span className="field-label">Khung &amp; Kích cỡ logo</span>
                      <div className="chip-group">
                        {(
                          [
                            ['rounded', 'Bo góc'],
                            ['circle', 'Hình tròn'],
                            ['square', 'Hình vuông'],
                          ] as Array<[ReceiptLogoShape, string]>
                        ).map(([shape, label]) => (
                          <button
                            key={shape}
                            type="button"
                            className={`filter-chip${receiptStyle.logo_shape === shape ? ' is-active' : ''}`}
                            onClick={() => setReceiptStyle((p) => ({ ...p, logo_shape: shape }))}
                          >
                            {label}
                          </button>
                        ))}
                        {(
                          [
                            [42, 'Nhỏ'],
                            [56, 'Vừa'],
                            [74, 'Lớn'],
                          ] as const
                        ).map(([sz, label]) => (
                          <button
                            key={sz}
                            type="button"
                            className={`filter-chip${receiptStyle.logo_size === sz ? ' is-active' : ''}`}
                            onClick={() => setReceiptStyle((p) => ({ ...p, logo_size: sz }))}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="field">
                      <span className="field-label">Lấy logo từ đường dẫn ảnh có sẵn</span>
                      <div className="copy-row">
                        <input
                          type="url"
                          className="input mono"
                          placeholder="https://tenmien.vn/logo.png"
                          value={logoUrlInput}
                          onChange={(e) => setLogoUrlInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={fetchingLogo || !logoUrlInput.trim()}
                          onClick={() => void handleFetchLogoUrl()}
                        >
                          <span>{fetchingLogo ? 'Đang tải...' : 'Lấy ảnh'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">Màu chủ đạo hoá đơn</span>
                    <div className="color-swatch-row">
                      {RECEIPT_ACCENT_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          aria-label={`Chọn màu ${sw.label}`}
                          title={sw.label}
                          className={`color-swatch-btn${receiptStyle.accent_color.toLowerCase() === sw.hex ? ' is-active' : ''}`}
                          style={{ background: sw.hex }}
                          onClick={() => updateAccentColor(sw.hex)}
                        />
                      ))}
                      <input
                        type="color"
                        aria-label="Chọn màu tuỳ ý"
                        value={receiptStyle.accent_color}
                        onChange={(e) => updateAccentColor(e.target.value)}
                        style={{ width: 32, height: 28, padding: 1, border: '1px solid var(--border-subtle)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <span className="field-label">Kiểu chữ &amp; Căn lề tiêu đề</span>
                    <div className="chip-group">
                      {(
                        [
                          ['sans', 'Hiện đại'],
                          ['mono', 'Máy in bill'],
                          ['serif', 'Thanh lịch'],
                        ] as Array<[ReceiptFontStyle, string]>
                      ).map(([f, label]) => (
                        <button
                          key={f}
                          type="button"
                          className={`filter-chip${receiptStyle.font_style === f ? ' is-active' : ''}`}
                          onClick={() => setReceiptStyle((p) => ({ ...p, font_style: f }))}
                        >
                          {label}
                        </button>
                      ))}
                      {(
                        [
                          ['center', 'Căn giữa'],
                          ['left', 'Căn trái'],
                        ] as const
                      ).map(([al, label]) => (
                        <button
                          key={al}
                          type="button"
                          className={`filter-chip${effectiveAlign === al ? ' is-active' : ''}`}
                          onClick={() => setReceiptStyle((p) => ({ ...p, header_align: al }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Đường kẻ phân tách</span>
                    <select
                      className="select"
                      value={receiptStyle.divider_style}
                      onChange={(e) =>
                        setReceiptStyle((p) => ({ ...p, divider_style: e.target.value as 'auto' | ReceiptDividerStyle }))
                      }
                    >
                      <option value="auto">Tự động theo mẫu ({tplMeta.defaultDivider})</option>
                      <option value="dashed">Nét đứt (- - - -)</option>
                      <option value="dotted">Chấm tròn (. . . .)</option>
                      <option value="solid">Nét liền (————)</option>
                      <option value="double">Kẻ đôi trang trọng (════)</option>
                      <option value="ornament">Hoa văn ở giữa (— ❖ —)</option>
                    </select>
                  </label>

                  <label className="field">
                    <span className="field-label">Khẩu hiệu dưới tên cửa hàng (tuỳ chọn)</span>
                    <input
                      className="input"
                      placeholder="VD: Cà phê rang xay nguyên chất · Open 7h-22h"
                      value={receiptStyle.custom_tagline}
                      onChange={(e) => setReceiptStyle((p) => ({ ...p, custom_tagline: e.target.value }))}
                    />
                  </label>
                </div>

                <div className="field">
                  <span className="field-label">Con dấu đóng trên hoá đơn (tuỳ chọn)</span>
                  <div className="chip-group" style={{ alignItems: 'center' }}>
                    {['', 'ĐÃ THANH TOÁN', 'CHỜ THANH TOÁN', 'KHÁCH VIP'].map((st) => (
                      <button
                        key={st || 'none'}
                        type="button"
                        className={`filter-chip${receiptStyle.stamp_label === st ? ' is-active' : ''}`}
                        onClick={() => setReceiptStyle((p) => ({ ...p, stamp_label: st }))}
                      >
                        {st || 'Không đóng dấu'}
                      </button>
                    ))}
                    <input
                      className="input mono"
                      style={{ maxWidth: 190 }}
                      placeholder="Hoặc tự gõ chữ dấu..."
                      value={receiptStyle.stamp_label}
                      onChange={(e) => setReceiptStyle((p) => ({ ...p, stamp_label: e.target.value.toUpperCase().slice(0, 36) }))}
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="panel receipt-preview-wrap">
              <div className="panel-header">
                <div>
                  <h2>Xem trước mẫu hoá đơn (K80)</h2>
                  <p className="panel-sub">{tplMeta.name} · {tplMeta.shapeLabel}</p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onNavigate('billing')}
                  >
                    <Printer size={13} aria-hidden="true" />
                    <span>Mở In hoá đơn →</span>
                  </button>
                )}
              </div>

              <div className="receipt-canvas">
                <article
                  className={`printable-receipt-sheet paper-k80 tpl-${receiptStyle.template} font-${receiptStyle.font_style} header-${effectiveAlign}`}
                  style={{ ['--r-accent' as string]: receiptStyle.accent_color }}
                >
                  <div className="r-header">
                    {receiptStyle.show_logo && receiptLogo && (
                      <div className="r-logo-wrap">
                        <img
                          src={receiptLogo}
                          alt={`Logo ${shopName.trim() || 'Finmark'}`}
                          width={receiptStyle.logo_size}
                          height={receiptStyle.logo_size}
                          className={`r-logo-img is-${receiptStyle.logo_shape}`}
                        />
                      </div>
                    )}
                    <div className="r-shop">{shopName.trim() || 'Finmark'}</div>
                    {receiptStyle.custom_tagline && <div className="r-tagline">{receiptStyle.custom_tagline}</div>}
                    {shopAddress.trim() && <div className="r-sub">{shopAddress.trim()}</div>}
                    {shopPhone.trim() && <div className="r-sub">ĐT: {shopPhone.trim()}</div>}
                  </div>

                  {effectiveDivider === 'ornament' ? (
                    <div className="r-divider-ornament" aria-hidden="true">❖</div>
                  ) : (
                    <div className={`r-divider div-${effectiveDivider}`} />
                  )}

                  <div className="r-title">HOÁ ĐƠN THANH TOÁN</div>
                  <div className="r-kv">
                    <span>Số HĐ:</span>
                    <strong className="mono">{formatBillCode(billPrefix, billSeqMode, billNextSeq)}</strong>
                  </div>
                  <div className="r-kv">
                    <span>Khách hàng:</span>
                    <span>Khách lẻ</span>
                  </div>

                  <div className={`r-divider div-${effectiveDivider}`} />

                  <table className="r-table">
                    <thead>
                      <tr>
                        <th>Tên hàng</th>
                        <th style={{ textAlign: 'center' }}>SL</th>
                        <th style={{ textAlign: 'right' }}>T.Tiền</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          <div>Cà phê sữa đá</div>
                          <div className="r-item-unit mono">{formatVND(35000)}</div>
                        </td>
                        <td style={{ textAlign: 'center' }} className="mono">1</td>
                        <td style={{ textAlign: 'right' }} className="mono">{formatVND(35000)}</td>
                      </tr>
                      <tr>
                        <td>
                          <div>Bánh ngọt tươi</div>
                          <div className="r-item-unit mono">{formatVND(50000)}</div>
                        </td>
                        <td style={{ textAlign: 'center' }} className="mono">1</td>
                        <td style={{ textAlign: 'right' }} className="mono">{formatVND(50000)}</td>
                      </tr>
                    </tbody>
                  </table>

                  <div className={receiptStyle.template === 'ticket_stub' ? 'r-ticket-perf' : `r-divider div-${effectiveDivider}`} />

                  <div className="r-total-box" style={{ marginTop: 6 }}>
                    <div className="r-total-label">TỔNG CỘNG</div>
                    <div className="r-total-val mono">{formatVND(85000)}</div>
                    <div className="r-words">({amountToVietnameseWords(85000)})</div>
                    {receiptStyle.stamp_label && (
                      <div className="r-stamp-wrap">
                        <span className="r-stamp-badge">{receiptStyle.stamp_label}</span>
                      </div>
                    )}
                  </div>

                  {effectiveDivider === 'ornament' ? (
                    <div className="r-divider-ornament" aria-hidden="true">❖</div>
                  ) : (
                    <div className={`r-divider div-${effectiveDivider}`} />
                  )}
                  <div className="r-footer">{receiptFooter.trim() || 'Cảm ơn Quý khách và hẹn gặp lại!'}</div>
                </article>
              </div>
            </section>
          </div>
        )}

        {subTab === 'telegram' && (
          <>
            <TelegramSettingsSection
              saving={saving}
              settingUpBot={settingUpBot}
              testingTele={testingTele}
              teleEnabled={teleEnabled}
              setTeleEnabled={setTeleEnabled}
              teleMiniAppEnabled={teleMiniAppEnabled}
              setTeleMiniAppEnabled={setTeleMiniAppEnabled}
              teleToken={teleToken}
              setTeleToken={setTeleToken}
              showTeleToken={showTeleToken}
              setShowTeleToken={setShowTeleToken}
              teleChatId={teleChatId}
              setTeleChatId={setTeleChatId}
              teleHiddenMode={teleHiddenMode}
              setTeleHiddenMode={setTeleHiddenMode}
              teleHiddenChatId={teleHiddenChatId}
              setTeleHiddenChatId={setTeleHiddenChatId}
              teleAllowedUsers={teleAllowedUsers}
              setTeleAllowedUsers={setTeleAllowedUsers}
              teleQrTtl={teleQrTtl}
              setTeleQrTtl={setTeleQrTtl}
              teleWebhookSecret={teleWebhookSecret}
              setTeleWebhookSecret={setTeleWebhookSecret}
              showTeleWebhookSecret={showTeleWebhookSecret}
              setShowTeleWebhookSecret={setShowTeleWebhookSecret}
              revealingTeleWebhookSecret={revealingTeleWebhookSecret}
              setRevealingTeleWebhookSecret={setRevealingTeleWebhookSecret}
              teleWebhookInfo={teleWebhookInfo}
              teleMenuButtons={teleMenuButtons}
              setTeleMenuButtons={setTeleMenuButtons}
              teleMenuColumns={teleMenuColumns}
              setTeleMenuColumns={setTeleMenuColumns}
              chartImageScale={chartImageScale}
              setChartImageScale={setChartImageScale}
              handleSaveTelegram={handleSaveTelegram}
              handleSetupTelegramBot={handleSetupTelegramBot}
              handleTestTelegram={handleTestTelegram}
              notify={notify}
            />
            {hasPermission(currentUser, 'users.manage') && <TelegramUsersPanel />}
          </>
        )}

        {subTab === 'voice' && (
          <VoiceSettingsSection
            voicePrefs={voicePrefs}
            updateVoicePrefs={updateVoicePrefs}
            nativeVoices={nativeVoices}
            edgeCapabilities={edgeCapabilities}
            testingVoice={testingVoice}
            handleTestVoice={handleTestVoice}
          />
        )}

        {subTab === 'inbound' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Từ khoá nhận diện mã đơn hàng &amp; Lọc Email</h2>
                  <p className="panel-sub">
                    Giúp hệ thống tự tách đúng mã đơn (như <code className="mono">DH1024</code>, <code className="mono">NAP88</code>) từ nội dung chuyển khoản của khách.
                  </p>
                </div>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
                <div className="field">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="field-label">Các tiền tố mã đơn đang nhận diện</span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setPrefixes(['DH', 'ORD', 'PAY', 'TT'])}
                    >
                      Đặt lại mặc định
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {prefixes.map((p) => (
                      <span
                        key={p}
                        className="badge badge-brand mono"
                        style={{ padding: '4px 8px 4px 10px', gap: 6, fontSize: '12.5px' }}
                      >
                        <span>{p}*</span>
                        <button
                          type="button"
                          onClick={() => removePrefixTag(p)}
                          aria-label={`Xoá tiền tố ${p}`}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'inherit',
                            padding: 0,
                            display: 'inline-flex',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="copy-row" style={{ maxWidth: 460, marginTop: 4 }}>
                    <input
                      className="input mono"
                      placeholder="Thêm tiền tố mới (VD: NAP, SHOP)..."
                      value={newPrefixInput}
                      onChange={(e) => setNewPrefixInput(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addPrefixTag();
                        }
                      }}
                    />
                    <button type="button" className="btn" onClick={addPrefixTag}>
                      <Plus size={14} aria-hidden="true" />
                      <span>Thêm</span>
                    </button>
                  </div>
                  <span className="field-hint">
                    Hệ thống tự động gộp danh sách tiền tố này với các tiền tố riêng được cấu hình trong mục Universal Parser.
                  </span>
                </div>

                <hr className="section-divider" />

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Chỉ nhận Email gửi từ các địa chỉ ngân hàng chính thức bên dưới</strong>
                    <span>Nên bật nếu bạn dùng tính năng chuyển tiếp Gmail để chặn thư rác hoặc thư giả mạo.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={strictWhitelist}
                    onChange={(e) => setStrictWhitelist(e.target.checked)}
                  />
                </label>

                {strictWhitelist && (
                  <details className="raw-details">
                    <summary>
                      <span>Xem / sửa danh sách Email ngân hàng cho phép ({parsedSenders.length} địa chỉ)</span>
                    </summary>
                    <div className="raw-details-body field">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <label htmlFor="allowed-senders-textarea" className="field-label">
                          Mỗi địa chỉ Email 1 dòng
                        </label>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setAllowedSendersText(DEFAULT_AUTHORIZED_EMAIL_SENDERS.join('\n'))}
                        >
                          Khôi phục danh sách chuẩn
                        </button>
                      </div>
                      <textarea
                        id="allowed-senders-textarea"
                        className="textarea mono"
                        rows={5}
                        value={allowedSendersText}
                        onChange={(e) => setAllowedSendersText(e.target.value)}
                      />
                    </div>
                  </details>
                )}

                <hr className="section-divider" />

                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px' }}>
                      <div className="field-label" style={{ marginBottom: 2 }}>
                        Cửa sổ thời gian chống trùng giao dịch đa kênh
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                        Tự động gộp khi cả <strong>thông báo điện thoại</strong> và <strong>email</strong> cùng báo một giao dịch
                        (trùng mã đơn, trùng số dư sau GD hoặc khác kênh nhận tin). Đặt <strong>0</strong> để chỉ chặn theo mã tham chiếu.
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="number"
                        min={0}
                        max={dedupeWindowUnit === 'hours' ? 24 : dedupeWindowUnit === 'minutes' ? 1440 : 86400}
                        step={1}
                        className="input mono"
                        style={{ width: 92, textAlign: 'right' }}
                        aria-label="Thời gian chống trùng giao dịch"
                        value={dedupeWindowValue}
                        onChange={(e) => setDedupeWindowValue(e.target.value)}
                      />
                      <select
                        className="input"
                        style={{ width: 102 }}
                        aria-label="Đơn vị thời gian chống trùng"
                        value={dedupeWindowUnit}
                        onChange={(e) => setDedupeWindowUnit(e.target.value as DedupeTimeUnit)}
                      >
                        <option value="seconds">Giây</option>
                        <option value="minutes">Phút</option>
                        <option value="hours">Giờ</option>
                      </select>
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {[
                        { sec: 0, value: '0', unit: 'seconds' as DedupeTimeUnit, label: 'Tắt (0s)' },
                        { sec: 60, value: '1', unit: 'minutes' as DedupeTimeUnit, label: '1 phút' },
                        { sec: 300, value: '5', unit: 'minutes' as DedupeTimeUnit, label: '5 phút' },
                        { sec: 600, value: '10', unit: 'minutes' as DedupeTimeUnit, label: '10 phút (Mặc định)' },
                        { sec: 1800, value: '30', unit: 'minutes' as DedupeTimeUnit, label: '30 phút' },
                        { sec: 3600, value: '1', unit: 'hours' as DedupeTimeUnit, label: '1 giờ' },
                      ].map((preset) => {
                        const active = toDedupeWindowSeconds(dedupeWindowValue, dedupeWindowUnit) === preset.sec;
                        return (
                          <button
                            key={preset.sec}
                            type="button"
                            className={`filter-chip${active ? ' is-active' : ''}`}
                            onClick={() => {
                              setDedupeWindowValue(preset.value);
                              setDedupeWindowUnit(preset.unit);
                            }}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                    <span className="mono" style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
                      {(() => {
                        const sec = toDedupeWindowSeconds(dedupeWindowValue, dedupeWindowUnit);
                        if (sec <= 0) return 'Chỉ chặn theo mã tham chiếu';
                        return `= ${sec.toLocaleString('vi-VN')} giây`;
                      })()}
                    </span>
                  </div>
                </div>
              </div>
            </section>

          </>
        )}

        {subTab === 'precious' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Sổ Vàng, Bạc &amp; Ngoại tệ (Cron &amp; Báo giá Telegram)</h2>
                  <p className="panel-sub">
                    Đồng bộ tần suất cập nhật bảng giá tự động và lịch gửi biến động giá qua Telegram.
                  </p>
                </div>
                {onNavigate && (
                  <button type="button" className="btn btn-sm" onClick={() => onNavigate('precious')}>
                    <span>Mở Sổ Vàng &amp; Bạc →</span>
                  </button>
                )}
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="field" style={{ maxWidth: 280 }}>
                  <span className="field-label">Cron cập nhật giá tự động (phút, 0 = tắt)</span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    className="input"
                    value={preciousCronMinutes}
                    onChange={(e) => setPreciousCronMinutes(e.target.value)}
                  />
                </label>

                <div
                  className="flat-well"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: '1 1 240px', fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    <strong style={{ color: 'var(--ink-primary)' }}>
                      Lịch gửi báo giá Telegram:{' '}
                      {settings?.precious_telegram_enabled ? 'Đang bật' : 'Đang tắt'}
                    </strong>
                    <div>
                      Chế độ gửi, khung giờ, ngưỡng biến động và danh sách mã ưu tiên được quản lý tại mục <strong>Sổ Vàng &amp; Bạc</strong>.
                    </div>
                  </div>
                  {onNavigate && (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => onNavigate('precious')}>
                      <span>Cấu hình tại Sổ Vàng &amp; Bạc →</span>
                    </button>
                  )}
                </div>
              </div>
            </section>

          </>
        )}

        {subTab === 'events' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Hiếu Hỉ, Sự kiện &amp; Lịch Âm Dương</h2>
                  <p className="panel-sub">
                    Cấu hình nhắc lịch Giỗ, Tết, sinh nhật qua Telegram và đồng bộ Google / Samsung Calendar (.ics).
                  </p>
                </div>
                {onNavigate && (
                  <button type="button" className="btn btn-sm" onClick={() => onNavigate('events')}>
                    <span>Mở Hiếu Hỉ &amp; Lịch Âm →</span>
                  </button>
                )}
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="field-inline" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={eventReminderEnabled}
                    onChange={(e) => setEventReminderEnabled(e.target.checked)}
                  />
                  <span>Bật tự động gửi nhắc lịch Giỗ, Tết, sinh nhật &amp; sự kiện qua Telegram</span>
                </label>

                <label className="field" style={{ maxWidth: 240 }}>
                  <span className="field-label">Giờ gửi nhắc lịch hàng ngày (giờ VN)</span>
                  <input
                    type="time"
                    className="input mono"
                    value={eventReminderTime}
                    onChange={(e) => setEventReminderTime(e.target.value)}
                  />
                </label>

                <div
                  className="flat-well"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: '1 1 240px', fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    <strong style={{ color: 'var(--ink-primary)' }}>
                      Đồng bộ Google Calendar &amp; Samsung Calendar (.ics)
                    </strong>
                    <div>
                      Tải file <code>.ics</code> hoặc sao chép link đăng ký lịch tự động (đã quy đổi sẵn lịch Âm 5 năm tới) trong mục <strong>Hiếu Hỉ &amp; Lịch Âm → Sự kiện &amp; Nhắc lịch</strong>.
                    </div>
                  </div>
                  {onNavigate && (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => onNavigate('events')}>
                      <span>Mở quản lý lịch &amp; .ics →</span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          </>
        )}

        {subTab === 'ai' && (
          <AiSettingsSection
            settings={settings}
            edgeCapabilities={edgeCapabilities}
            aiProvider={aiProvider}
            setAiProvider={setAiProvider}
            aiModel={aiModel}
            setAiModel={setAiModel}
            aiFallbackEnabled={aiFallbackEnabled}
            setAiFallbackEnabled={setAiFallbackEnabled}
            aiWorkersFallback={aiWorkersFallback}
            setAiWorkersFallback={setAiWorkersFallback}
            aiFallbackTelegramNotify={aiFallbackTelegramNotify}
            setAiFallbackTelegramNotify={setAiFallbackTelegramNotify}
            aiCustomBaseUrl={aiCustomBaseUrl}
            setAiCustomBaseUrl={setAiCustomBaseUrl}
            aiCustomApiKey={aiCustomApiKey}
            setAiCustomApiKey={setAiCustomApiKey}
            aiCustomTextModel={aiCustomTextModel}
            setAiCustomTextModel={setAiCustomTextModel}
            aiCustomVisionModel={aiCustomVisionModel}
            setAiCustomVisionModel={setAiCustomVisionModel}
            showCustomAiKey={showCustomAiKey}
            setShowCustomAiKey={setShowCustomAiKey}
            revealingAiKey={revealingAiKey}
            setRevealingAiKey={setRevealingAiKey}
            setRevealedAiKeyValue={setRevealedAiKeyValue}
            fetchedAiModels={fetchedAiModels}
            loadingAiModels={loadingAiModels}
            savingAiConfig={savingAiConfig}
            activeAiPreset={activeAiPreset}
            resolvedPreviewEndpoint={resolvedPreviewEndpoint}
            modelSuggestions={modelSuggestions}
            activeAiPromptKey={activeAiPromptKey}
            setActiveAiPromptKey={setActiveAiPromptKey}
            aiSystemPrompts={aiSystemPrompts}
            setAiSystemPrompts={setAiSystemPrompts}
            aiTestSender={aiTestSender}
            setAiTestSender={setAiTestSender}
            aiTestText={aiTestText}
            setAiTestText={setAiTestText}
            testingAi={testingAi}
            aiTestResult={aiTestResult}
            handleApplyAiPreset={handleApplyAiPreset}
            handleFetchAiModels={handleFetchAiModels}
            handleSaveAiConfig={handleSaveAiConfig}
            handleTestAi={handleTestAi}
            notify={notify}
            onNavigate={onNavigate}
          />
        )}

        {subTab === 'categories' && (
          <CategoriesView refreshTrigger={refreshTrigger} notify={notify} />
        )}

        {subTab === 'report_rules' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <EyeOff size={17} aria-hidden="true" />
                    <span>Tự động ẩn khỏi báo cáo thu chi</span>
                  </h2>
                  <p className="panel-sub">
                    Giao dịch khớp quy tắc bên dưới vẫn được lưu vào sổ, tìm kiếm và xuất Excel bình thường, nhưng sẽ tự động đánh dấu <strong>Ẩn khỏi báo cáo</strong> (không cộng vào báo cáo Telegram &amp; tổng quan Dashboard).
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={applyingExcludeRules || reportExcludeRules.filter((r) => r.enabled).length === 0}
                  onClick={() => void handleApplyExcludeRulesNow()}
                  title="Lưu quy tắc hiện tại và quét ẩn các giao dịch đã lưu trước đó"
                >
                  <RefreshCw size={13} className={applyingExcludeRules ? 'spin-icon' : ''} aria-hidden="true" />
                  <span>{applyingExcludeRules ? 'Đang quét...' : 'Áp dụng cho GD hiện có'}</span>
                </button>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {reportExcludeRules.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {reportExcludeRules.map((rule) => (
                      <div
                        key={rule.id}
                        className="flat-well"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                          opacity: rule.enabled ? 1 : 0.6,
                          minWidth: 0,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            minWidth: 0,
                          }}
                        >
                          <label
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 9,
                              flex: 1,
                              minWidth: 0,
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={() => handleToggleExcludeRule(rule.id)}
                              aria-label={`Bật/tắt quy tắc ${rule.name}`}
                              style={{ flexShrink: 0 }}
                            />
                            <strong
                              style={{
                                fontSize: '13.5px',
                                wordBreak: 'break-word',
                                minWidth: 0,
                              }}
                            >
                              {rule.name}
                            </strong>
                          </label>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => handleDeleteExcludeRule(rule.id)}
                            aria-label={`Xoá quy tắc ${rule.name}`}
                            style={{ color: 'var(--danger, #b91c1c)', flexShrink: 0 }}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                            <span>Xoá</span>
                          </button>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: '12px', paddingLeft: 24, minWidth: 0 }}>
                          {rule.keyword && (
                            <span
                              className="badge badge-neutral"
                              style={{ whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'left', maxWidth: '100%' }}
                            >
                              Từ khoá: <code className="mono" style={{ wordBreak: 'break-word' }}>{rule.keyword}</code>
                            </span>
                          )}
                          {rule.bank_code && (
                            <span className="badge badge-neutral">NH: {rule.bank_code}</span>
                          )}
                          {rule.account_number && (
                            <span
                              className="badge badge-neutral"
                              style={{ whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'left', maxWidth: '100%' }}
                            >
                              STK: {rule.account_number}
                            </span>
                          )}
                          {rule.transaction_type && rule.transaction_type !== 'all' && (
                            <span className="badge badge-neutral">
                              {rule.transaction_type === 'credit' ? 'Chỉ tiền vào (+)' : 'Chỉ tiền ra (-)'}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flat-well" style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                    Chưa có quy tắc tự động ẩn nào. Bạn có thể thêm quy tắc bên dưới (VD: khớp từ khoá <code className="mono">chuyen noi bo, tiet kiem</code> hoặc theo số tài khoản riêng).
                  </div>
                )}

                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong style={{ fontSize: '13px' }}>Thêm quy tắc tự động ẩn mới</strong>
                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Tên gợi nhớ</span>
                      <input
                        className="input"
                        placeholder="VD: Chuyển nội bộ / Quỹ tiết kiệm"
                        value={newExcludeName}
                        onChange={(e) => setNewExcludeName(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Từ khoá khớp (ngăn cách bằng dấu phẩy)</span>
                      <input
                        className="input"
                        placeholder="VD: chuyen noi bo, tiet kiem, rut tien"
                        value={newExcludeKeyword}
                        onChange={(e) => setNewExcludeKeyword(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Ngân hàng (tuỳ chọn)</span>
                      <select
                        className="select"
                        value={newExcludeBank}
                        onChange={(e) => setNewExcludeBank(e.target.value)}
                      >
                        <option value="">Tất cả ngân hàng</option>
                        {VIETQR_BANKS.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.shortName} ({b.code})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Số tài khoản / Tên TK (tuỳ chọn)</span>
                      <input
                        className="input mono"
                        placeholder="VD: Tên tài khoản hoặc số STK"
                        value={newExcludeAccount}
                        onChange={(e) => setNewExcludeAccount(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Loại giao dịch</span>
                      <select
                        className="select"
                        value={newExcludeType}
                        onChange={(e) => setNewExcludeType(e.target.value as 'all' | 'credit' | 'debit')}
                      >
                        <option value="all">Cả tiền vào &amp; tiền ra</option>
                        <option value="credit">Chỉ tiền vào (+)</option>
                        <option value="debit">Chỉ tiền ra (-)</option>
                      </select>
                    </label>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm" onClick={handleAddExcludeRule}>
                      <Plus size={13} aria-hidden="true" />
                      <span>Thêm quy tắc</span>
                    </button>
                    <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                      Không phân biệt dấu tiếng Việt &amp; hoa/thường. Nếu điền nhiều ô (VD: Từ khoá + Ngân hàng), giao dịch phải khớp cả hai.
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {subTab === 'security' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Đăng nhập quản trị</h2>
                  <p className="panel-sub">
                    Quản lý passkey, đổi mật khẩu quản trị (PBKDF2) và bật đăng nhập nhanh bằng tài khoản Google được cấp phép.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className={authMethod && authMethod !== 'password' ? 'badge badge-success' : 'badge badge-brand'}>
                    Đang đăng nhập: {authMethodLabel(authMethod)}
                  </span>
                  {(userEmail || accessEmail) && (
                    <span className="badge badge-neutral mono">{userEmail || accessEmail}</span>
                  )}
                </div>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <PasskeySettings defaultName={summarizeUserAgent(navigator.userAgent)} />
                <hr className="section-divider" />
                <TotpMfaSettings />
                <hr className="section-divider" />
                <div
                  className="flat-well"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    padding: '11px 14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <Lock size={16} style={{ flexShrink: 0, color: 'var(--brand-ink)' }} aria-hidden="true" />
                    <div style={{ fontSize: '13px' }}>
                      <strong>Nguồn mật khẩu quản trị: </strong>
                      {passwordSource === 'env' ? (
                        <span>Biến môi trường <code className="mono">ADMIN_PASSWORD</code> (đã khoá chỉnh sửa trên web)</span>
                      ) : passwordSource === 'custom' ? (
                        <span>Mật khẩu tuỳ chỉnh (PBKDF2 SHA-256 trong D1)</span>
                      ) : (
                        <span>Mật khẩu khởi tạo tự động (có thể đổi sang mật khẩu riêng bên dưới)</span>
                      )}
                    </div>
                  </div>
                  <span className={passwordSource === 'env' ? 'badge badge-neutral' : 'badge badge-success'}>
                    {passwordSource === 'env' ? 'Khoá bởi env' : passwordSource === 'custom' ? 'PBKDF2' : 'Khởi tạo'}
                  </span>
                </div>

                {passwordSource === 'env' ? (
                  <div className="notice notice-info" style={{ marginBottom: 0, flexDirection: 'column', gap: 10 }}>
                    <span style={{ fontSize: '13px', lineHeight: 1.5 }}>
                      Mật khẩu đang được cố định bởi secret <code className="mono">ADMIN_PASSWORD</code> trên máy chủ Cloudflare Workers. Bạn có thể đổi sang mật khẩu mới (kể cả khi quên mật khẩu cũ) hoặc xoá secret để mở lại chức năng đổi mật khẩu trên web:
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
                      <div className="copy-row" style={{ width: '100%' }}>
                        <input
                          readOnly
                          className="input mono"
                          value="pnpm exec wrangler secret put ADMIN_PASSWORD --name finmark"
                          aria-label="Lệnh đổi ADMIN_PASSWORD"
                        />
                        <CopyButton
                          value="pnpm exec wrangler secret put ADMIN_PASSWORD --name finmark"
                          label="lệnh đặt lại ADMIN_PASSWORD"
                          text="Chép"
                          size="sm"
                        />
                      </div>
                      <div className="copy-row" style={{ width: '100%' }}>
                        <input
                          readOnly
                          className="input mono"
                          value="pnpm exec wrangler secret delete ADMIN_PASSWORD --name finmark"
                          aria-label="Lệnh xoá ADMIN_PASSWORD để mở khoá đổi trên web"
                        />
                        <CopyButton
                          value="pnpm exec wrangler secret delete ADMIN_PASSWORD --name finmark"
                          label="lệnh xoá ADMIN_PASSWORD"
                          text="Chép"
                          size="sm"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '13.5px', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <KeyRound size={15} aria-hidden="true" />
                        <span>Đổi mật khẩu quản trị</span>
                      </strong>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setShowAdminPwFields((v) => !v)}
                      >
                        {showAdminPwFields ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        <span>{showAdminPwFields ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}</span>
                      </button>
                    </div>

                    <div className="form-grid-3">
                      <label className="field">
                        <span className="field-label">Mật khẩu hiện tại</span>
                        <input
                          type={showAdminPwFields ? 'text' : 'password'}
                          className="input"
                          autoComplete="current-password"
                          placeholder="Nhập mật khẩu đang dùng..."
                          value={currentPasswordInput}
                          onChange={(e) => setCurrentPasswordInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleChangePassword();
                            }
                          }}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Mật khẩu mới (tối thiểu 8 ký tự)</span>
                        <input
                          type={showAdminPwFields ? 'text' : 'password'}
                          className="input"
                          autoComplete="new-password"
                          placeholder="Tối thiểu 8 ký tự..."
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleChangePassword();
                            }
                          }}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Xác nhận mật khẩu mới</span>
                        <input
                          type={showAdminPwFields ? 'text' : 'password'}
                          className="input"
                          autoComplete="new-password"
                          placeholder="Nhập lại mật khẩu mới..."
                          value={confirmPasswordInput}
                          onChange={(e) => setConfirmPasswordInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleChangePassword();
                            }
                          }}
                        />
                      </label>
                    </div>

                    {passwordError && (
                      <div role="alert" className="notice notice-danger" style={{ marginBottom: 0, padding: '9px 12px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 500 }}>{passwordError}</span>
                      </div>
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span className="field-hint">
                          Sau khi đổi mật khẩu, phiên đang mở được giữ lại và các thiết bị khác sẽ tự động đăng xuất.
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ padding: '2px 8px', height: 26, fontSize: '12px' }}
                          aria-expanded={showForgotCurrentPwHelp}
                          aria-controls="settings-forgot-password-guide"
                          onClick={() => setShowForgotCurrentPwHelp((v) => !v)}
                        >
                          {showForgotCurrentPwHelp ? 'Ẩn hướng dẫn reset' : 'Quên mật khẩu hiện tại?'}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={changingPassword || !currentPasswordInput || !newPasswordInput || !confirmPasswordInput}
                        onClick={() => void handleChangePassword()}
                      >
                        <KeyRound size={14} aria-hidden="true" />
                        <span>{changingPassword ? 'Đang cập nhật...' : 'Đổi mật khẩu quản trị'}</span>
                      </button>
                    </div>

                    {showForgotCurrentPwHelp && (
                      <div
                        id="settings-forgot-password-guide"
                        className="flat-well"
                        style={{
                          padding: '12px 14px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          fontSize: '12.5px',
                          lineHeight: 1.5,
                        }}
                      >
                        <strong style={{ fontSize: '13px' }}>
                          Hướng dẫn đổi / đặt lại mật khẩu khi quên mật khẩu hiện tại
                        </strong>
                        <div>
                          <div style={{ fontWeight: 600, marginBottom: 4 }}>
                            Cách 1 — Ghi đè nhanh bằng Cloudflare Secret (Terminal hoặc Dashboard → Variables and Secrets):
                          </div>
                          <div className="copy-row" style={{ width: '100%' }}>
                            <input
                              readOnly
                              className="input mono"
                              value="pnpm exec wrangler secret put ADMIN_PASSWORD --name finmark"
                              aria-label="Lệnh đặt lại ADMIN_PASSWORD"
                            />
                            <CopyButton
                              value="pnpm exec wrangler secret put ADMIN_PASSWORD --name finmark"
                              label="lệnh đặt lại ADMIN_PASSWORD"
                              text="Chép"
                              size="sm"
                            />
                          </div>
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, marginBottom: 4 }}>
                            Cách 2 — Đặt mật khẩu tạm trong D1 Console (giữ chế độ đổi mật khẩu trên Web PBKDF2):
                          </div>
                          <div style={{ color: 'var(--ink-muted)', marginBottom: 6 }}>
                            Vào <strong>Cloudflare Dashboard → Storage &amp; Databases → D1 → finmark-db → Console</strong>, chạy lệnh SQL bên dưới để đặt mật khẩu tạm{' '}
                            <code className="mono">MatKhauTam_2026!</code> rồi nhập vào ô <strong>Mật khẩu hiện tại</strong> ở trên:
                          </div>
                          <div className="copy-row" style={{ width: '100%' }}>
                            <input
                              readOnly
                              className="input mono"
                              value="DELETE FROM settings WHERE key = 'admin_password_hash'; INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('generated_admin_password', 'MatKhauTam_2026!', datetime('now')), ('generated_admin_password_claimed', 'true', datetime('now'));"
                              aria-label="Lệnh SQL đặt lại mật khẩu tạm trong D1"
                            />
                            <CopyButton
                              value="DELETE FROM settings WHERE key = 'admin_password_hash'; INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('generated_admin_password', 'MatKhauTam_2026!', datetime('now')), ('generated_admin_password_claimed', 'true', datetime('now'));"
                              label="câu lệnh SQL đặt lại mật khẩu"
                              text="Chép"
                              size="sm"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <hr className="section-divider" />

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Bật đăng nhập bằng Google (Google Identity Services)</strong>
                    <span>Cho phép mở trang quản trị bằng tài khoản Google có email thuộc danh sách cho phép bên dưới.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={googleAuthEnabled}
                    onChange={(e) => setGoogleAuthEnabled(e.target.checked)}
                  />
                </label>

                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Google OAuth Client ID</span>
                    <input
                      className="input mono"
                      placeholder="1234567890-abc....apps.googleusercontent.com"
                      value={googleClientId}
                      onChange={(e) => setGoogleClientId(e.target.value)}
                    />
                    <span className="field-hint">
                      Có thể bỏ trống nếu đã cấu hình qua biến môi trường <code className="mono">GOOGLE_CLIENT_ID</code>.
                    </span>
                  </label>

                  <label className="field">
                    <span className="field-label">
                      Email quản trị được phép đăng nhập ({parsedAdminAllowedEmails.length} email)
                    </span>
                    <textarea
                      className="textarea mono"
                      rows={3}
                      placeholder={'ban@gmail.com\nquanly@cuahang.vn'}
                      value={adminAllowedEmailsText}
                      onChange={(e) => setAdminAllowedEmailsText(e.target.value)}
                    />
                    <span className="field-hint">
                      Mỗi dòng 1 email hoặc ngăn cách bằng dấu phẩy (tự ghép cùng <code className="mono">ADMIN_ALLOWED_EMAILS</code> nếu có).
                    </span>
                  </label>
                </div>

                <details className="raw-details">
                  <summary>
                    <span>Hướng dẫn lấy Google OAuth Client ID (không cần Redirect URI)</span>
                  </summary>
                  <div className="raw-details-body" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
                    <ol style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      <li>Mở Google Cloud Console &rarr; <strong>APIs &amp; Services &rarr; Credentials</strong> &rarr; <strong>Create Credentials &rarr; OAuth client ID</strong> (loại <strong>Web application</strong>).</li>
                      <li>
                        Tại mục <strong>Authorized JavaScript origins</strong>, thêm domain hiện tại:{' '}
                        <code className="mono">{typeof window !== 'undefined' ? window.location.origin : 'https://your-domain'}</code>.
                      </li>
                      <li>
                        Không cần điền Authorized redirect URIs vì Finmark xác thực trực tiếp bằng <strong>Google ID Token (RS256 JWKS)</strong> ngay trên trang đăng nhập.
                      </li>
                      <li>Dán Client ID và thêm ít nhất 1 email vào danh sách cho phép, rồi bấm <strong>Lưu cài đặt</strong> bên dưới.</li>
                    </ol>
                  </div>
                </details>
              </div>
            </section>

          </>
        )}

        {subTab === 'devices' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Thiết bị đang đăng nhập ({adminSessions.length})</h2>
                  <p className="panel-sub">
                    Theo dõi các phiên trình duyệt đang có quyền quản trị và thu hồi ngay thiết bị lạ hoặc không còn sử dụng.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={loadingAdminSessions}
                    onClick={() => void loadAdminSessions()}
                  >
                    <RefreshCw size={13} className={loadingAdminSessions ? 'spin-icon' : ''} aria-hidden="true" />
                    <span>Làm mới</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={revokingOtherSessions || adminSessions.filter((s) => !s.is_current).length === 0}
                    onClick={() => void handleRevokeOtherAdminSessions()}
                  >
                    <LogOut size={13} aria-hidden="true" />
                    <span>{revokingOtherSessions ? 'Đang đăng xuất...' : 'Đăng xuất mọi thiết bị khác'}</span>
                  </button>
                </div>
              </div>

              <div className="panel-body">
                {adminSessions.length === 0 ? (
                  <div className="empty-state" style={{ padding: '22px 14px' }}>
                    <div className="empty-state-icon" aria-hidden="true">
                      <Laptop size={18} />
                    </div>
                    <h3>Chưa ghi nhận phiên đăng nhập nào</h3>
                    <p style={{ marginBottom: 0 }}>
                      {loadingAdminSessions
                        ? 'Đang tải danh sách thiết bị đang hoạt động...'
                        : 'Các phiên đăng nhập bằng mật khẩu hoặc Google sẽ hiển thị tại đây để bạn kiểm soát và thu hồi bất kỳ lúc nào.'}
                    </p>
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Thiết bị / Trình duyệt</th>
                          <th>Phương thức</th>
                          <th>Địa chỉ IP</th>
                          <th>Hoạt động gần nhất</th>
                          <th className="align-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminSessions.map((session) => {
                          const isRevoking = revokingAdminSessionId === session.id;
                          return (
                            <tr key={session.id}>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                                  <strong title={session.user_agent || undefined}>
                                    {summarizeUserAgent(session.user_agent)}
                                  </strong>
                                  {session.is_current && (
                                    <span className="badge badge-success">Thiết bị này</span>
                                  )}
                                </div>
                                {session.user_email && (
                                  <div className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: 2 }}>
                                    {session.user_email}
                                  </div>
                                )}
                              </td>
                              <td>
                                <span className={session.auth_method !== 'password' ? 'badge badge-success' : 'badge badge-brand'}>
                                  {authMethodLabel(session.auth_method)}
                                </span>
                              </td>
                              <td className="mono" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                                {session.ip_address || '—'}
                              </td>
                              <td className="mono" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                                {formatSessionTime(session.last_used_at)}
                              </td>
                              <td className="align-right">
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={isRevoking}
                                  onClick={() => void handleRevokeAdminSession(session.id)}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                  <span>{isRevoking ? 'Đang thu hồi...' : 'Thu hồi'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>

          </>
        )}

        {subTab === 'staff' && (
          <StaffSettingsSection
            currentUser={currentUser}
            settings={settings}
            staffViewerEnabled={staffViewerEnabled}
            setStaffViewerEnabled={setStaffViewerEnabled}
            staffAllowedBanks={staffAllowedBanks}
            setStaffAllowedBanks={setStaffAllowedBanks}
            confirmRotate={confirmRotate}
            setConfirmRotate={setConfirmRotate}
            rotating={rotating}
            handleRotate={handleRotate}
          />
        )}

        {subTab === 'devices' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Khoá tên miền truy cập</h2>
                  <p className="panel-sub">
                    Chỉ cho phép truy cập từ các tên miền đã cấu hình và chặn toàn bộ tên miền khác (kể cả <code className="mono">*.workers.dev</code>).
                  </p>
                </div>
                <span className={domainLockEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                  {domainLockEnabled ? `Đang khoá (${parsedAllowedDomains.length})` : 'Đang mở mọi domain'}
                </span>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Bật khoá tên miền (trả về 403 cho domain ngoài danh sách)</strong>
                    <span>
                      Khi bật, chỉ các tên miền liệt kê bên dưới mới truy cập được Web Admin, API và Webhook. Máy chủ local (<code className="mono">localhost</code> / <code className="mono">127.0.0.1</code>) luôn được bỏ qua.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={domainLockEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setDomainLockEnabled(next);
                      if (next && !allowedDomainsText.trim() && currentBrowserHost) {
                        setAllowedDomainsText(currentBrowserHost);
                      }
                    }}
                  />
                </label>

                <div className="field">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span className="field-label">
                      Danh sách tên miền được phép ({parsedAllowedDomains.length}/50 — hỗ trợ nhiều tên miền)
                    </span>
                    {currentBrowserHost && !parsedAllowedDomains.includes(currentBrowserHost) && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          const next = [...parsedAllowedDomains, currentBrowserHost];
                          setAllowedDomainsText(next.join('\n'));
                        }}
                      >
                        + Điền tên miền đang mở ({currentBrowserHost})
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      className="input mono"
                      style={{ flex: '1 1 220px' }}
                      placeholder="Nhập 1 hoặc nhiều tên miền (cách nhau bằng dấu phẩy)"
                      value={newDomainInput}
                      onChange={(e) => setNewDomainInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const raw = newDomainInput.trim();
                          if (!raw) return;
                          const bad = findInvalidDomainTokens(raw);
                          if (bad.length > 0) {
                            notify(`Tên miền chưa hợp lệ: ${bad.slice(0, 3).join(', ')}`, 'error');
                            return;
                          }
                          const added = parseAllowedDomains(raw);
                          if (added.length === 0) return;
                          const merged = Array.from(new Set([...parsedAllowedDomains, ...added]));
                          setAllowedDomainsText(merged.join('\n'));
                          setNewDomainInput('');
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        const raw = newDomainInput.trim();
                        if (!raw) return;
                        const bad = findInvalidDomainTokens(raw);
                        if (bad.length > 0) {
                          notify(`Tên miền chưa hợp lệ: ${bad.slice(0, 3).join(', ')}`, 'error');
                          return;
                        }
                        const added = parseAllowedDomains(raw);
                        if (added.length === 0) return;
                        const merged = Array.from(new Set([...parsedAllowedDomains, ...added]));
                        setAllowedDomainsText(merged.join('\n'));
                        setNewDomainInput('');
                      }}
                    >
                      + Thêm tên miền
                    </button>
                  </div>
                  {parsedAllowedDomains.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                      {parsedAllowedDomains.map((dom) => {
                        const isExactCurrent = Boolean(currentBrowserHost && dom === currentBrowserHost);
                        const isWildcardMatch = Boolean(
                          currentBrowserHost &&
                          !isExactCurrent &&
                          dom.startsWith('*.') &&
                          !isLocalDevHost(currentBrowserHost) &&
                          isRequestHostAllowed(currentBrowserHost, [dom], true),
                        );
                        return (
                        <span
                          key={dom}
                          className="tag-chip mono"
                          style={{
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            borderColor: isExactCurrent || isWildcardMatch ? 'var(--accent)' : undefined,
                          }}
                        >
                          <span>{dom}</span>
                          {isExactCurrent && (
                            <span style={{ fontSize: 10, color: 'var(--accent)', fontFamily: 'inherit' }}>(đang mở)</span>
                          )}
                          {isWildcardMatch && (
                            <span style={{ fontSize: 10, color: 'var(--accent)', fontFamily: 'inherit' }}>(khớp tên miền đang mở)</span>
                          )}
                          <button
                            type="button"
                            aria-label={`Xóa tên miền ${dom}`}
                            onClick={() => {
                              const next = parsedAllowedDomains.filter((d) => d !== dom);
                              setAllowedDomainsText(next.join('\n'));
                            }}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--ink-muted)',
                              cursor: 'pointer',
                              padding: '0 2px',
                              lineHeight: 1,
                              fontSize: 13,
                            }}
                          >
                            ×
                          </button>
                        </span>
                        );
                      })}
                    </div>
                  )}
                  <textarea
                    className="input mono"
                    rows={3}
                    placeholder={"pay.tenmien1.com\n*.tenmien2.com"}
                    value={allowedDomainsText}
                    onChange={(e) => setAllowedDomainsText(e.target.value)}
                  />
                  {invalidDomainTokens.length > 0 && (
                    <span className="field-hint" style={{ color: 'var(--danger-ink)' }}>
                      Tên miền chưa hợp lệ: {invalidDomainTokens.slice(0, 3).join(', ')}
                    </span>
                  )}
                  {!domainLockValidation.ok && (
                    <span className="field-hint" style={{ color: 'var(--danger-ink)' }}>
                      {domainLockValidation.error}
                    </span>
                  )}
                  <span className="field-hint">
                    Hỗ trợ wildcard subdomain dạng <code className="mono">*.tenmien.com</code> (khớp mọi tên miền con cấp 1 trở xuống). Lưu ý: Nếu Telegram Webhook hoặc MacroDroid / iPhone Shortcut đang trỏ về link <code className="mono">*.workers.dev</code>, hãy cập nhật sang tên miền mới trước khi bật khoá. Nếu tên miền gặp sự cố DNS sau này, chạy <code className="mono">DELETE FROM settings WHERE key = &apos;domain_lock_enabled&apos;;</code> trong Cloudflare D1 Console để mở khoá khẩn cấp.
                  </span>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Khoá bảo mật kết nối điện thoại</h2>
                  <p className="panel-sub">
                    Nếu nghi ngờ bị lộ mã kết nối, bạn có thể bấm nút tạo mã mới bất kỳ lúc nào.
                  </p>
                </div>
              </div>

              <div className="panel-body">
                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">Mã kết nối điện thoại (dùng cho iPhone / Android)</span>
                    <div className="copy-row">
                      <div className="input-with-action" style={{ flex: 1 }}>
                        <input
                          readOnly
                          className="input mono"
                          style={{ paddingRight: 34 }}
                          value={displayApiKey}
                          aria-label="Mã kết nối điện thoại"
                        />
                        <button
                          type="button"
                          className="input-trailing-btn"
                          onClick={() => setShowApiKey((v) => !v)}
                          aria-label={showApiKey ? 'Ẩn mã kết nối' : 'Hiện mã kết nối'}
                        >
                          {showApiKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        </button>
                      </div>
                      <CopyButton value={settings?.ingest_api_key || ''} label="mã kết nối điện thoại" text="Chép" />
                      {confirmRotate !== 'api_key' ? (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setConfirmRotate('api_key')}
                          title="Đổi mã kết nối mới"
                        >
                          <RotateCw size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={rotating}
                            onClick={() => void handleRotate('api_key')}
                          >
                            Đổi mã mới?
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setConfirmRotate(null)}
                          >
                            Huỷ
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="field">
                    <span className="field-label">Mã chữ ký bảo mật (dành cho phần mềm riêng)</span>
                    <div className="copy-row">
                      <div className="input-with-action" style={{ flex: 1 }}>
                        <input
                          readOnly
                          className="input mono"
                          style={{ paddingRight: 34 }}
                          value={displayHmac}
                          aria-label="Mã chữ ký bảo mật"
                        />
                        <button
                          type="button"
                          className="input-trailing-btn"
                          onClick={() => setShowHmac((v) => !v)}
                          aria-label={showHmac ? 'Ẩn mã chữ ký bảo mật' : 'Hiện mã chữ ký bảo mật'}
                        >
                          {showHmac ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        </button>
                      </div>
                      <CopyButton value={settings?.ingest_hmac_secret || ''} label="mã chữ ký bảo mật" text="Chép" />
                      {confirmRotate !== 'hmac' ? (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setConfirmRotate('hmac')}
                          title="Đổi sang mã bảo mật mới"
                        >
                          <RotateCw size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={rotating}
                            onClick={() => void handleRotate('hmac')}
                          >
                            Đổi mã mới?
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setConfirmRotate(null)}
                          >
                            Huỷ
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

          </>
        )}

        {subTab === 'status' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Trạng thái bảo vệ &amp; Hoạt động</h2>
                  <p className="panel-sub">
                    Theo dõi tốc độ xử lý, nhận thông báo trực tiếp và lớp bảo vệ tài khoản của bạn.
                  </p>
                </div>
                <span className="badge badge-brand">
                  <Shield size={12} aria-hidden="true" />
                  <span>Đang bảo vệ</span>
                </span>
              </div>
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="flat-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Bot size={18} aria-hidden="true" />
                    <div>
                      <strong style={{ fontSize: '13.5px' }}>Trợ lý AI quản lý cửa hàng</strong>
                      <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                        Quản lý mã kết nối, phân quyền xem/tạo đơn và dùng thử các lệnh AI cho Claude, Cursor, Antigravity.
                      </div>
                    </div>
                  </div>
                  {onNavigate && (
                    <button type="button" className="btn btn-sm" onClick={() => onNavigate('mcp')}>
                      <Bot size={13} aria-hidden="true" />
                      <span>Mở Trợ lý AI quản lý →</span>
                    </button>
                  )}
                </div>

                <div className="ledger-table">
                  <div className="ledger-cell">
                    <span className="ledger-label">Cloudflare Cache API — Tối ưu tốc độ phản hồi</span>
                    <div className="ledger-val" style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                      <span className="badge badge-success">Đã bật mặc định</span>
                      <span style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                        Lưu đệm phản hồi tại Edge của Cloudflare. Tự động hoạt động trên mọi tên miền Cloudflare.
                      </span>
                    </div>
                  </div>
                  <div className="ledger-cell">
                    <span className="ledger-label">Cloudflare Durable Objects (RealtimeHub) — Thông báo tức thì</span>
                    <div className="ledger-val" style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                      <span className={edgeCapabilities?.realtime_bound ? 'badge badge-success' : 'badge badge-neutral'}>
                        {edgeCapabilities?.realtime_bound ? 'Đang hoạt động' : 'Chưa gắn binding'}
                      </span>
                      <span style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                        Đẩy giao dịch mới qua WebSocket theo thời gian thực. Cấu hình binding <code className="mono">REALTIME_HUB</code> trong <code className="mono">wrangler.toml</code>.
                      </span>
                    </div>
                  </div>
                  <div className="ledger-cell">
                    <span className="ledger-label">Cloudflare Turnstile — Chống dò mật khẩu tự động</span>
                    <div className="ledger-val" style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                      <span className={edgeCapabilities?.turnstile_configured ? 'badge badge-success' : 'badge badge-neutral'}>
                        {edgeCapabilities?.turnstile_configured
                          ? 'Đang bật ô xác minh'
                          : 'Chưa bật xác minh bổ sung'}
                      </span>
                      <span style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                        Chống bot thử mật khẩu tại màn hình đăng nhập. Bật bằng <code className="mono">TURNSTILE_SITE_KEY</code> &amp; <code className="mono">TURNSTILE_SECRET_KEY</code> trên Worker.
                      </span>
                    </div>
                  </div>
                  <div className="ledger-cell">
                    <span className="ledger-label">Cloudflare Zero Trust Access &amp; TOTP MFA — Bảo vệ 2 lớp</span>
                    <div className="ledger-val" style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                      <span className={edgeCapabilities?.access_configured || settings?.mfa_totp_enabled ? 'badge badge-success' : 'badge badge-neutral'}>
                        {edgeCapabilities?.access_configured
                          ? accessEmail
                            ? `Zero Trust (${accessEmail})`
                            : 'Đang bật Zero Trust'
                          : settings?.mfa_totp_enabled
                            ? 'Đang bật TOTP 6 số'
                            : 'Chưa bật 2FA (chỉ dùng mật khẩu)'}
                      </span>
                      <span style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                        Bật trực tiếp <strong>TOTP 6 số (QR)</strong> trong tab <strong>Bảo mật → Đăng nhập quản trị</strong>, hoặc gắn <code className="mono">ACCESS_AUD</code> &amp; <code className="mono">ACCESS_TEAM_DOMAIN</code> để dùng Cloudflare Zero Trust.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

          </>
        )}

        {subTab === 'audit' && (
          <AuditLogsPanel />
        )}

        {subTab === 'backup' && (
          <BackupSettingsSection
            edgeCapabilities={edgeCapabilities}
            backupIncludeSecrets={backupIncludeSecrets}
            setBackupIncludeSecrets={setBackupIncludeSecrets}
            backupPassword={backupPassword}
            setBackupPassword={setBackupPassword}
            showBackupPassword={showBackupPassword}
            setShowBackupPassword={setShowBackupPassword}
            restorePassword={restorePassword}
            setRestorePassword={setRestorePassword}
            backupBusy={backupBusy}
            restorePreview={restorePreview}
            setRestorePreview={setRestorePreview}
            restoring={restoring}
            restoreValidation={restoreValidation}
            setRestoreValidation={setRestoreValidation}
            validatingRestore={validatingRestore}
            restoreFileInputRef={restoreFileInputRef}
            s3Endpoint={s3Endpoint}
            setS3Endpoint={setS3Endpoint}
            s3Region={s3Region}
            setS3Region={setS3Region}
            s3Bucket={s3Bucket}
            setS3Bucket={setS3Bucket}
            s3Prefix={s3Prefix}
            setS3Prefix={setS3Prefix}
            s3AccessKey={s3AccessKey}
            setS3AccessKey={setS3AccessKey}
            s3SecretKey={s3SecretKey}
            setS3SecretKey={setS3SecretKey}
            s3HasSecret={s3HasSecret}
            showS3Secret={showS3Secret}
            setShowS3Secret={setShowS3Secret}
            s3Saving={s3Saving}
            s3Uploading={s3Uploading}
            s3LoadingList={s3LoadingList}
            s3Items={s3Items}
            s3RestoringKey={s3RestoringKey}
            r2ApiToken={r2ApiToken}
            setR2ApiToken={setR2ApiToken}
            r2AutoBucket={r2AutoBucket}
            setR2AutoBucket={setR2AutoBucket}
            r2AutoBusy={r2AutoBusy}
            r2Uploading={r2Uploading}
            r2LoadingList={r2LoadingList}
            r2Items={r2Items}
            r2RestoringKey={r2RestoringKey}
            autoBackupEnabled={autoBackupEnabled}
            setAutoBackupEnabled={setAutoBackupEnabled}
            autoBackupTarget={autoBackupTarget}
            setAutoBackupTarget={setAutoBackupTarget}
            autoBackupMode={autoBackupMode}
            setAutoBackupMode={setAutoBackupMode}
            autoBackupInterval={autoBackupInterval}
            setAutoBackupInterval={setAutoBackupInterval}
            autoBackupTime={autoBackupTime}
            setAutoBackupTime={setAutoBackupTime}
            autoBackupDow={autoBackupDow}
            setAutoBackupDow={setAutoBackupDow}
            autoBackupDom={autoBackupDom}
            setAutoBackupDom={setAutoBackupDom}
            autoBackupCron={autoBackupCron}
            setAutoBackupCron={setAutoBackupCron}
            autoBackupIncludeSecrets={autoBackupIncludeSecrets}
            setAutoBackupIncludeSecrets={setAutoBackupIncludeSecrets}
            autoBackupFormat={autoBackupFormat}
            setAutoBackupFormat={setAutoBackupFormat}
            autoBackupCompress={autoBackupCompress}
            setAutoBackupCompress={setAutoBackupCompress}
            autoBackupLastRunAt={autoBackupLastRunAt}
            autoBackupLastStatus={autoBackupLastStatus}
            autoBackupSaving={autoBackupSaving}
            setAutoBackupSaving={setAutoBackupSaving}
            retentionCount={retentionCount}
            setRetentionCount={setRetentionCount}
            retentionDays={retentionDays}
            setRetentionDays={setRetentionDays}
            autoBackupPassword={autoBackupPassword}
            setAutoBackupPassword={setAutoBackupPassword}
            autoBackupHasPassword={autoBackupHasPassword}
            showAutoBackupPassword={showAutoBackupPassword}
            setShowAutoBackupPassword={setShowAutoBackupPassword}
            handleDownloadBackup={handleDownloadBackup}
            handleDownloadSqlBackup={handleDownloadSqlBackup}
            handleSelectRestoreFile={handleSelectRestoreFile}
            handleConfirmRestore={handleConfirmRestore}
            handleSaveAutoBackup={handleSaveAutoBackup}
            handleSaveS3Config={handleSaveS3Config}
            handleAutoSetupR2={handleAutoSetupR2}
            handleLoadS3List={handleLoadS3List}
            handleUploadS3Backup={handleUploadS3Backup}
            handleRestoreFromS3={handleRestoreFromS3}
            handleLoadR2List={handleLoadR2List}
            handleUploadR2Backup={handleUploadR2Backup}
            handleRestoreFromR2={handleRestoreFromR2}
            applyLoaded={applyLoaded}
            notify={notify}
          />
        )}

        {subTab === 'reset' && (
          <ResetDataPanel
            onResetSuccess={async () => {
              await load();
              onSettingsSaved?.();
            }}
          />
        )}

        {/* Save Bar (Sticky when dirty; hide idle duplicate bar on tabs with dedicated Save or auto-save panels) */}
        {subTab !== 'reset' &&
          subTab !== 'voice' &&
          subTab !== 'categories' &&
          subTab !== 'audit' &&
          subTab !== 'status' &&
          (isDirty || (subTab !== 'telegram' && subTab !== 'ai' && subTab !== 'backup')) && (
        <div
          className={isDirty ? 'sticky-save-bar' : 'panel'}
          style={
            isDirty
              ? undefined
              : {
                  padding: '13px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }
          }
        >
          <span
            style={{
              fontSize: '13px',
              color: isDirty ? 'var(--brand-ink)' : 'var(--ink-muted)',
              fontWeight: isDirty ? 600 : 500,
            }}
          >
            {isDirty
              ? 'Bạn có thay đổi chưa lưu — bấm Lưu cài đặt để đồng bộ ngay.'
              : 'Tất cả cài đặt hệ thống đã được lưu đồng bộ.'}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {isDirty && settings && (
              <button
                type="button"
                className="btn"
                onClick={() => applyLoaded(settings)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Hoàn tác</span>
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} aria-hidden="true" />
              <span>{saving ? 'Đang lưu...' : 'Lưu cài đặt'}</span>
            </button>
          </div>
        </div>
        )}
      </form>

    </div>
  );
}
