import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InboundFilterRulesPanel } from '../components/InboundFilterRulesPanel';
import { buildMacroDroidExcludeRegex, parseInboundFilterConfig } from '../../shared/inbound-filter';
import {
  MACRODROID_VIETNAM_BANK_APPS,
  buildMacroDroidFilename,
  buildMacroDroidMacroJson,
} from '../../shared/macrodroid-export';
import {
  Play,
  Send,
  Upload,
  RefreshCw,
  MailCheck,
  ExternalLink,
  Check,
  Eye,
  EyeOff,
  Inbox,
  Mail,
  FileCode2,
  Smartphone,
  Terminal,
  ArrowRight,
  Wand2,
  Globe,
  CheckCircle2,
  Save,
  ZoomIn,
  X,
  Download,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AppSettings,
  InboundEventRecord,
  ParsedTransactionResult,
  TransactionRecord,
} from '../../shared/types';
import { DEFAULT_AUTHORIZED_EMAIL_SENDERS } from '../../shared/banks';
import { formatVND } from '../../shared/vietqr';
import { api } from '../api';
import { ReceiptVisionChecker } from '../components/ReceiptVisionChecker';
import { CopyButton, CopyChip, useToast } from '../components/Toast';
import { BankBadge, formatShortDateTime, isTrustedGoogleConfirmUrl, StatusBadge } from './DashboardView';

interface SimulateResultPayload {
  status: string;
  message?: string;
  parsed?: ParsedTransactionResult;
  transaction?: TransactionRecord;
  batch_count?: number;
  processed_count?: number;
  duplicate_count?: number;
  batch_parsed?: ParsedTransactionResult[];
  results?: Array<{
    status: string;
    parsed?: ParsedTransactionResult;
    transaction?: TransactionRecord | null;
  }>;
}

const TEXT_SAMPLES = {
  iphoneBatch: {
    label: 'Mẫu iPhone (Agribank + TPBank)',
    text: 'Agribank: 21:00 26/11/2026 Tài khoản 1900123456789: -20,000VND. Nội dung giao dịch: 777186-TPB;1234567890;NGUYEN VAN A chuyen tien. Số dư cuối: 56,056VND\n(TPBank): 26/11/26;21:00TK: xxxx4567890PS:+20.000VNDSD: 83.049VNDSD KHA DUNG: 83.049VNDND: DH1024 NGUYEN VAN A chuyen tienSO GD: 667ITC1260000011',
  },
  smsMb: {
    label: 'SMS MBBank',
    text: 'TK 0123456789|GD: +350,000VND 26/11/26 17:15|SD: 8,350,000VND|ND: ORD7788 thanh toan don hang',
  },
  acbText: {
    label: 'Thông báo ACB',
    text: 'ACB trân trọng thông báo tài khoản 10203040 của Quý khách đã thay đổi số dư: Số dư mới là: 15,250,000.00 VND. Giao dịch mới nhất:Ghi có +250,000.00 VND. Nội dung giao dịch: NGUYEN VAN A CHUYEN TIEN DH202688 GD 6259TESTREF00001 261126-14:20:10.',
  },
  timoText: {
    label: 'Thông báo Timo',
    text: 'Tài khoản Spend Account vừa tăng 99.000 VND vào 26/11/2026 16:45. Số dư hiện tại: 2.099.000 VND. Mô tả: PAY7711 FT263309001122.',
  },
} as const;

const SEPAY_SAMPLE = {
  id: 881024,
  gateway: 'Vietcombank',
  transactionDate: '2026-11-26 17:10:00',
  accountNumber: '0071001234567',
  code: 'DH5501',
  content: 'DH5501 thanh toan hoa don',
  transferType: 'in',
  transferAmount: 450000,
  accumulated: 12500000,
  referenceCode: 'FT26330555666',
};

interface IphoneShortcutScreenshot {
  src: string;
  alt: string;
  title: string;
  caption: string;
}

const IPHONE_SHORTCUT_SCREENSHOTS: IphoneShortcutScreenshot[] = [
  {
    src: '/anh-thong-bao-iphone.webp',
    alt: 'Ảnh cấu hình Phím tắt iPhone mẫu nhận thông báo từ ứng dụng ngân hàng TPBank Mobile',
    title: 'Mẫu 1: Thông báo App Ngân hàng (TPBank Mobile)',
    caption:
      'Kích hoạt khi nhận thông báo từ TPBank Mobile (bật Tự động hóa, tắt Thông báo), gửi POST dạng Biểu mẫu gồm title = Iphone và message = biến Thông báo.',
  },
  {
    src: '/hd-cau-hinh-nhan-thong-bao-iphone.webp',
    alt: 'Ảnh cấu hình Phím tắt iPhone mẫu nhận thông báo từ ví điện tử MoMo',
    title: 'Mẫu 2: Thông báo Ví điện tử (MoMo)',
    caption:
      'Áp dụng tương tự cho MoMo hoặc các ngân hàng khác — mỗi ứng dụng cần báo tiền tạo một tự động hóa riêng với cùng đường dẫn và X-Api-Key.',
  },
];

function friendlyEventExplanation(ev: InboundEventRecord): string {
  if (ev.transaction_id) return '';
  if (!ev.preview?.trim() && ev.status === 'skipped') {
    return 'Tin rỗng (không có văn bản thông báo)';
  }
  return ev.error_message || '—';
}

export function InboundView({
  onTransactionCreated,
  onNavigate,
  onOpenMail,
  refreshTrigger = 0,
}: {
  onTransactionCreated: () => void;
  onNavigate?: (tab: string) => void;
  onOpenMail?: (id?: number) => void;
  refreshTrigger?: number;
}) {
  const [subTab, setSubTab] = useState<'guide' | 'sandbox' | 'events' | 'filter_rules'>(() => {
    try {
      const pending = window.sessionStorage.getItem('pp_inbound_subtab');
      if (pending === 'filter_rules' || pending === 'events' || pending === 'sandbox' || pending === 'guide') {
        window.sessionStorage.removeItem('pp_inbound_subtab');
        return pending;
      }
    } catch {
      // ignore
    }
    return 'guide';
  });
  const [filterPrefill, setFilterPrefill] = useState<{ sender: string; subject: string; body: string; channel: string } | null>(null);

  useEffect(() => {
    const onOpenSubTab = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === 'filter_rules' || detail === 'events' || detail === 'sandbox' || detail === 'guide') {
        setSubTab(detail);
        try {
          window.sessionStorage.removeItem('pp_inbound_subtab');
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('pp:open-inbound-subtab', onOpenSubTab);
    return () => window.removeEventListener('pp:open-inbound-subtab', onOpenSubTab);
  }, []);
  const [guideClient, setGuideClient] = useState<'iphone' | 'gmail' | 'macrodroid' | 'json'>('iphone');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [pendingConfirms, setPendingConfirms] = useState<InboundEventRecord[]>([]);
  const [events, setEvents] = useState<InboundEventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsLoadingMore, setEventsLoadingMore] = useState(false);
  const [eventsHasMore, setEventsHasMore] = useState(false);
  const [eventChannelFilter, setEventChannelFilter] = useState('');
  const [eventStatusFilter, setEventStatusFilter] = useState('');
  const [eventSearch, setEventSearch] = useState('');
  const [showEventFilters, setShowEventFilters] = useState(false);
  const [debouncedEventSearch, setDebouncedEventSearch] = useState('');
  const [eventDateFrom, setEventDateFrom] = useState('');
  const [eventDateTo, setEventDateTo] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedEventSearch(eventSearch.trim()), 250);
    return () => window.clearTimeout(t);
  }, [eventSearch]);

  const [showApiKey, setShowApiKey] = useState(false);
  const [showHmac, setShowHmac] = useState(false);
  const [activeIphoneShotIdx, setActiveIphoneShotIdx] = useState<number | null>(null);

  // Email Routing Auto-Bind fixed domain state
  const [emailDomain, setEmailDomain] = useState('');
  const [emailLocalPart, setEmailLocalPart] = useState('pay');
  const [emailCatchAll, setEmailCatchAll] = useState(false);
  const [emailWorkerName, setEmailWorkerName] = useState('finmark');
  const [cfApiToken, setCfApiToken] = useState('');
  const [showCfToken, setShowCfToken] = useState(false);
  const [backupForwardTo, setBackupForwardTo] = useState('');
  const [manualInboundEmail, setManualInboundEmail] = useState('');
  const [autoBindingEmail, setAutoBindingEmail] = useState(false);
  const [savingEmailPref, setSavingEmailPref] = useState(false);
  const [bindOutcomeMsg, setBindOutcomeMsg] = useState('');

  // Friendly Sandbox state: plain notification text first!
  const [simMode, setSimMode] = useState<'text' | 'email' | 'json'>('text');
  const [activeSample, setActiveSample] = useState<string>('iphoneBatch');
  const [simPlainText, setSimPlainText] = useState<string>(TEXT_SAMPLES.iphoneBatch.text);
  const [simFrom, setSimFrom] = useState('no-reply@cake.vn');
  const [simSubject, setSimSubject] = useState('[CAKE] Thông báo giao dịch thành công');
  const [simEmailBody, setSimEmailBody] = useState(
    `<table>\n  <tr><td>Tài khoản nhận</td><td>0901234567 - Tài khoản thanh toán</td></tr>\n  <tr><td>Tên người chuyển</td><td>NGUYEN VAN A</td></tr>\n  <tr><td>Mã giao dịch</td><td>499881122</td></tr>\n  <tr><td>Số tiền</td><td>+180.000 đ</td></tr>\n  <tr><td>Nội dung giao dịch</td><td>DH9012 thanh toan don hang</td></tr>\n</table>`,
  );
  const [simWebhookJson, setSimWebhookJson] = useState(JSON.stringify(SEPAY_SAMPLE, null, 2));
  const [simResult, setSimResult] = useState<SimulateResultPayload | null>(null);
  const [simRunning, setSimRunning] = useState(false);

  const { notify } = useToast();
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-worker.workers.dev';

  const loadMeta = useCallback(async () => {
    try {
      const [settingsRes, confirmRes] = await Promise.all([
        api.getSettings(),
        api.listInboundEvents({ status: 'forward_confirmation', limit: 10 }),
      ]);
      setSettings(settingsRes.data);
      setPendingConfirms(confirmRes.data);
      setManualInboundEmail(settingsRes.data.inbound_email_address || '');
      setBackupForwardTo(settingsRes.data.email_backup_forward_to || '');
      if (!emailDomain && settingsRes.data.inbound_email_address?.includes('@')) {
        const [lp, dom] = settingsRes.data.inbound_email_address.split('@');
        if (dom) setEmailDomain(dom);
        if (lp === '*') setEmailCatchAll(true);
        else if (lp) setEmailLocalPart(lp);
      }
    } catch {
      // non-fatal
    }
  }, [emailDomain]);

  const EVENTS_PAGE_SIZE = 50;

  const loadEvents = useCallback(
    async (appendOffset?: number) => {
      const isAppend = typeof appendOffset === 'number' && appendOffset > 0;
      if (isAppend) setEventsLoadingMore(true);
      else setEventsLoading(true);
      try {
        const res = await api.listInboundEvents({
          channel: eventChannelFilter || undefined,
          status: eventStatusFilter || undefined,
          q: debouncedEventSearch || undefined,
          limit: EVENTS_PAGE_SIZE,
          offset: isAppend ? appendOffset : 0,
        });
        const rows = res.data || [];
        setEventsHasMore(rows.length === EVENTS_PAGE_SIZE);
        setEvents((prev) => (isAppend ? [...prev, ...rows] : rows));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Lỗi tải lịch sử tin nhận', 'error');
      } finally {
        if (isAppend) setEventsLoadingMore(false);
        else setEventsLoading(false);
      }
    },
    [eventChannelFilter, eventStatusFilter, debouncedEventSearch, notify],
  );

  const visibleEvents = useMemo(() => {
    if (!eventDateFrom && !eventDateTo) return events;
    return events.filter((ev) => {
      const ms = Date.parse(ev.received_at || '');
      if (Number.isNaN(ms)) return true;
      const vnDate = new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10);
      if (eventDateFrom && vnDate < eventDateFrom) return false;
      if (eventDateTo && vnDate > eventDateTo) return false;
      return true;
    });
  }, [events, eventDateFrom, eventDateTo]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta, refreshTrigger]);

  useEffect(() => {
    if (subTab === 'events') void loadEvents();
  }, [subTab, loadEvents, refreshTrigger]);

  useEffect(() => {
    if (activeIphoneShotIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveIphoneShotIdx(null);
      } else if (e.key === 'ArrowRight') {
        setActiveIphoneShotIdx((prev) =>
          prev === null ? null : (prev + 1) % IPHONE_SHORTCUT_SCREENSHOTS.length,
        );
      } else if (e.key === 'ArrowLeft') {
        setActiveIphoneShotIdx((prev) =>
          prev === null
            ? null
            : (prev - 1 + IPHONE_SHORTCUT_SCREENSHOTS.length) % IPHONE_SHORTCUT_SCREENSHOTS.length,
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIphoneShotIdx]);

  const handleDismissConfirm = async (id: number) => {
    try {
      await api.dismissInboundEvent(id);
      notify('Đã ẩn thông báo xác nhận Gmail');
      void loadMeta();
      if (subTab === 'events') void loadEvents();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái', 'error');
    }
  };

  const runSimulate = async (commit: boolean) => {
    setSimRunning(true);
    setSimResult(null);
    try {
      if (simMode === 'text') {
        const trimmed = simPlainText.trim();
        let webhookPayload: Record<string, unknown> = {
          title: 'Kiểm tra trực tiếp',
          message: simPlainText,
        };
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const parsed = JSON.parse(trimmed) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              webhookPayload = parsed as Record<string, unknown>;
            }
          } catch {
            // Treat as plain text when pasted brace snippet is not valid JSON
          }
        }
        const res = await api.simulateJson({
          mode: 'webhook',
          commit,
          webhook_payload: webhookPayload,
        });
        setSimResult(res.data as SimulateResultPayload);
      } else if (simMode === 'json') {
        const parsedJson = JSON.parse(simWebhookJson) as Record<string, unknown>;
        const res = await api.simulateJson({
          mode: 'webhook',
          commit,
          webhook_payload: parsedJson,
        });
        setSimResult(res.data as SimulateResultPayload);
      } else {
        const isHtml = /<[a-z][\s\S]*>/i.test(simEmailBody);
        const res = await api.simulateJson({
          mode: 'email',
          commit,
          from: simFrom,
          subject: simSubject,
          text: isHtml ? undefined : simEmailBody,
          html: isHtml ? simEmailBody : undefined,
        });
        setSimResult(res.data as SimulateResultPayload);
      }

      if (commit) {
        notify('Đã lưu giao dịch vào sổ & kích hoạt bắn đơn tự động');
        onTransactionCreated();
      } else {
        notify('Đã tách thử nội dung thành công');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không đọc được nội dung vừa nhập, vui lòng kiểm tra lại', 'error');
    } finally {
      setSimRunning(false);
    }
  };

  const handleEmlUpload = async (e: React.ChangeEvent<HTMLInputElement>, commit: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSimRunning(true);
    try {
      const buf = await file.arrayBuffer();
      const res = await api.simulateRawEml(buf, commit);
      setSimResult(res.data as SimulateResultPayload);
      notify(commit ? `Đã lưu giao dịch từ file ${file.name}` : `Đã tách thử file ${file.name}`);
      if (commit) onTransactionCreated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi đọc file .eml', 'error');
    } finally {
      setSimRunning(false);
      e.target.value = '';
    }
  };

  const webhookEndpoint = `${origin}/api/ingest/webhook`;
  const emailHttpEndpoint = `${origin}/api/ingest/email`;
  const apiKey = settings?.ingest_api_key || '<INGEST_API_KEY>';
  const hmacSecret = settings?.ingest_hmac_secret || '';

  const maskedKey = settings?.ingest_api_key
    ? showApiKey
      ? settings.ingest_api_key
      : `${settings.ingest_api_key.slice(0, 8)}••••••••••••••••`
    : 'Đang tải...';

  const maskedHmac = hmacSecret
    ? showHmac
      ? hmacSecret
      : `${hmacSecret.slice(0, 8)}••••••••••••••••`
    : 'Đang tải...';

  const buildCurlSms = (keyVal: string) => `curl -X POST "${webhookEndpoint}" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: ${keyVal}" \\
  -d '{"title":"iPhone","message":"Agribank: 20:59 26/11/2026 Tài khoản 1900123456789: +20,000VND. Nội dung giao dịch: DH1024 chuyen tien. Số dư cuối: 76,056VND"}'`;

  const buildCurlIphonePlain = (keyVal: string) => `curl -X POST "${webhookEndpoint}" \\
  -H "Content-Type: text/plain; charset=utf-8" \\
  -H "X-Api-Key: ${keyVal}" \\
  --data-raw "(TPBank): 26/11/26;21:00TK: xxxx4567890PS:+20.000VNDSD: 83.049VNDND: DH1024 chuyen tienSO GD: 667ITC1260000011"`;

  const curlSmsExample = buildCurlSms(apiKey);
  const curlIphoneExample = buildCurlIphonePlain(apiKey);
  const curlIphoneDisplay = buildCurlIphonePlain(settings?.ingest_api_key ? maskedKey : apiKey);

  const jsonBodyExample = JSON.stringify(
    {
      title: 'iPhone',
      message:
        'Agribank: 20:59 26/11/2026 Tài khoản 1900123456789: +20,000VND. Nội dung giao dịch: DH1024 chuyen tien. Số dư cuối: 76,056VND',
    },
    null,
    2,
  );

  const jsonResponseExample = JSON.stringify(
    {
      success: true,
      status: 'processed',
      message: 'Đã xử lý cụm 2 thông báo (2 mới, 0 trùng lặp)',
      duplicate: false,
      batch_count: 2,
      processed_count: 2,
      duplicate_count: 0,
    },
    null,
    2,
  );

  const macroNotifBody = 'APP: [not_app_name]\nTITLE: [not_title]\nBIG: [not_text_big]\nTEXT: [notification]';
  const macroSmsBody = 'SMS_FROM: [sms_number]\nSMS_BODY: [sms_message]';
  const macroExcludeRegex = useMemo(
    () => buildMacroDroidExcludeRegex(parseInboundFilterConfig(settings?.inbound_filter_rules_json)),
    [settings?.inbound_filter_rules_json],
  );
  const [macroIncludeRetry, setMacroIncludeRetry] = useState(true);
  const [macroIncludeBotVerify, setMacroIncludeBotVerify] = useState(false);

  const handleDownloadMacroDroid = () => {
    const rawKey = (settings?.ingest_api_key || '').trim();
    if (!rawKey) {
      notify('Vui lòng cấu hình mã X-Api-Key (Ingest API Key) trước khi xuất file .macro', 'error');
      return;
    }
    const macroName = `Finmark • ${window.location.hostname}`;
    const payload = buildMacroDroidMacroJson({
      webhookUrl: webhookEndpoint,
      apiKey: rawKey,
      macroName,
      category: 'Tài chính',
      excludeRegex: macroExcludeRegex,
      apps: MACRODROID_VIETNAM_BANK_APPS,
      includeRetry: macroIncludeRetry,
      includeBotVerifyHeader: macroIncludeBotVerify,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildMacroDroidFilename(macroName);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify(
      `Đã tải ${buildMacroDroidFilename(macroName)} (${MACRODROID_VIETNAM_BANK_APPS.length} app ngân hàng & ví${macroIncludeRetry ? ' · retry 3 lần' : ''})`,
    );
  };

  const emlDryInputRef = useRef<HTMLInputElement>(null);
  const emlPersistInputRef = useRef<HTMLInputElement>(null);

  const parsedItemsList: ParsedTransactionResult[] = (() => {
    if (!simResult) return [];
    if (simResult.batch_parsed && simResult.batch_parsed.length > 0) return simResult.batch_parsed;
    if (simResult.results && simResult.results.length > 0) {
      return simResult.results.map((r) => r.parsed).filter((p): p is ParsedTransactionResult => Boolean(p));
    }
    return simResult.parsed ? [simResult.parsed] : [];
  })();

  const activeAllowedSenders =
    settings?.allowed_email_senders && settings.allowed_email_senders.length > 0
      ? settings.allowed_email_senders
      : [...DEFAULT_AUTHORIZED_EMAIL_SENDERS];
  const gmailFilterQuery = `from:(${activeAllowedSenders.join(' OR ')})`;

  const normalizedDomainPreview = emailDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  const previewFixedAddress = normalizedDomainPreview
    ? emailCatchAll
      ? `*@${normalizedDomainPreview}`
      : `${(emailLocalPart || 'pay').trim().toLowerCase().replace(/@.*$/, '')}@${normalizedDomainPreview}`
    : '';
  const cliSetupCommand = normalizedDomainPreview
    ? emailCatchAll
      ? `pnpm run email:setup -- --domain ${normalizedDomainPreview} --catch-all --worker ${emailWorkerName.trim() || 'finmark'}`
      : `pnpm run email:setup -- --domain ${normalizedDomainPreview} --address ${previewFixedAddress} --worker ${emailWorkerName.trim() || 'finmark'}`
    : 'pnpm run email:setup -- --domain notify.tenmien-cuaban.com --address pay@notify.tenmien-cuaban.com';

  const handleAutoBindEmailDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailDomain.trim()) {
      notify('Vui lòng nhập tên miền Cloudflare của bạn', 'error');
      return;
    }
    setAutoBindingEmail(true);
    setBindOutcomeMsg('');
    try {
      const res = await api.autoBindEmailDomain({
        domain: emailDomain.trim(),
        local_part: emailLocalPart.trim() || 'pay',
        catch_all: emailCatchAll,
        worker_name: emailWorkerName.trim() || 'finmark',
        api_token: cfApiToken.trim() || undefined,
        backup_forward_to: backupForwardTo.trim(),
      });
      setSettings(res.data.settings);
      setManualInboundEmail(res.data.email_address);
      setCfApiToken('');
      setBindOutcomeMsg(
        `Đã gắn thành công ${res.data.email_address} (Zone: ${res.data.zone_name}, DNS: ${res.data.dns_status}) → Worker "${res.data.worker_name}".`,
      );
      notify(`Đã tự động gắn ${res.data.email_address} vào Worker!`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tự động gắn domain thất bại', 'error');
    } finally {
      setAutoBindingEmail(false);
    }
  };

  const handleSaveManualEmailConfig = async () => {
    setSavingEmailPref(true);
    try {
      const res = await api.updateSettings({
        inbound_email_address: manualInboundEmail.trim().toLowerCase(),
        email_backup_forward_to: backupForwardTo.trim().toLowerCase(),
      });
      setSettings(res.data);
      notify('Đã lưu địa chỉ Email cố định & tuỳ chọn chuyển tiếp bản sao');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cài đặt Email thất bại', 'error');
    } finally {
      setSavingEmailPref(false);
    }
  };

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>Kết nối nhận tin báo tiền</h1>
          <p>
            Kết nối thông báo chuyển khoản từ iPhone, Android hoặc Email ngân hàng vào sổ thu chi tự động của bạn.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onNavigate?.('parser')}
          >
            <Wand2 size={14} aria-hidden="true" />
            <span>Universal Parser (Tạo Regex / Template)</span>
          </button>
          <div className="segmented" role="tablist" aria-label="Các mục kết nối">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'guide'}
            className={subTab === 'guide' ? 'is-active' : ''}
            onClick={() => setSubTab('guide')}
          >
            Hướng dẫn kết nối
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'sandbox'}
            className={subTab === 'sandbox' ? 'is-active' : ''}
            onClick={() => setSubTab('sandbox')}
          >
            Dán thử tin nhắn
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'events'}
            className={subTab === 'events' ? 'is-active' : ''}
            onClick={() => setSubTab('events')}
          >
            Nhật ký tin nhận
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'filter_rules'}
            className={subTab === 'filter_rules' ? 'is-active' : ''}
            onClick={() => setSubTab('filter_rules')}
          >
            Quy tắc lọc
          </button>
          </div>
        </div>
      </header>

      {/* Active Gmail Forwarding Verification Banner */}
      {pendingConfirms.map((ev) => {
        let meta: { confirmationCode?: string; confirmationLink?: string; requestedBy?: string } = {};
        try {
          meta = JSON.parse(ev.payload_json || '{}');
        } catch {
          // ignore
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
                <div
                  style={{
                    fontSize: '13px',
                    marginTop: 5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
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
                      <span>Mở liên kết xác nhận Google</span>
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => void handleDismissConfirm(ev.id)}>
              <Check size={14} aria-hidden="true" />
              <span>Đã xác nhận</span>
            </button>
          </div>
        );
      })}

      {subTab === 'guide' && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Chọn cách nhận thông báo phù hợp với bạn</h2>
              <p className="panel-sub">
                Bấm chọn thiết bị bạn đang dùng để xem đúng từng ô cần điền (URL, Khóa bảo mật và Nội dung).
              </p>
            </div>
            <div className="segmented" role="tablist" aria-label="Chọn thiết bị kết nối">
              <button
                type="button"
                role="tab"
                aria-selected={guideClient === 'iphone'}
                className={guideClient === 'iphone' ? 'is-active' : ''}
                onClick={() => setGuideClient('iphone')}
              >
                iPhone (Phím tắt)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={guideClient === 'gmail'}
                className={guideClient === 'gmail' ? 'is-active' : ''}
                onClick={() => setGuideClient('gmail')}
              >
                Email ngân hàng &amp; Gmail
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={guideClient === 'macrodroid'}
                className={guideClient === 'macrodroid' ? 'is-active' : ''}
                onClick={() => setGuideClient('macrodroid')}
              >
                Android (MacroDroid)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={guideClient === 'json'}
                className={guideClient === 'json' ? 'is-active' : ''}
                onClick={() => setGuideClient('json')}
              >
                Phần mềm khác
              </button>
            </div>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Shared URL & Key Box for Webhook Clients */}
            {guideClient !== 'gmail' && (
              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '14px', color: 'var(--ink-primary)' }}>
                      Địa chỉ nhận tin &amp; Mã kết nối của riêng bạn (bấm Chép để dán)
                    </strong>
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">1. Đường dẫn nhận thông báo</span>
                    <div className="copy-row">
                      <input readOnly className="input mono" value={webhookEndpoint} aria-label="Đường dẫn nhận thông báo" />
                      <CopyButton value={webhookEndpoint} label="đường dẫn nhận thông báo" text="Chép link" />
                    </div>
                  </div>

                  <div className="field">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span className="field-label">2. Mã kết nối bảo mật</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '12px', color: 'var(--ink-muted)' }}>
                        <span>Tên ô khóa:</span>
                        <CopyChip value="X-Api-Key" label="tên ô khóa X-Api-Key" />
                      </span>
                    </div>
                    <div className="copy-row">
                      <div className="input-with-action" style={{ flex: 1 }}>
                        <input
                          readOnly
                          className="input mono"
                          style={{ paddingRight: 34 }}
                          value={maskedKey}
                          aria-label="Mã X-Api-Key"
                        />
                        <button
                          type="button"
                          className="input-trailing-btn"
                          onClick={() => setShowApiKey((v) => !v)}
                          aria-label={showApiKey ? 'Ẩn mã khóa' : 'Hiện mã khóa'}
                        >
                          {showApiKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        </button>
                      </div>
                      <CopyButton value={settings?.ingest_api_key || ''} label="mã X-Api-Key" text="Chép mã" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 1: iPhone Shortcuts */}
            {guideClient === 'iphone' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Smartphone size={17} style={{ color: 'var(--brand-ink)', flexShrink: 0 }} aria-hidden="true" />
                    <strong style={{ fontSize: '14.5px', color: 'var(--ink-primary)' }}>
                      Cài đặt ứng dụng Phím tắt (Shortcuts) trên iPhone
                    </strong>
                  </div>
                  <span className="badge badge-success">Tự tách gộp nhiều thông báo &amp; chống trùng</span>
                </div>

                <div
                  className="flat-well"
                  style={{
                    background: 'var(--brand-soft)',
                    border: '1px solid var(--brand-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <strong style={{ fontSize: '14px', color: 'var(--brand-ink)', display: 'block' }}>
                        Cài nhanh Phím tắt iPhone (Shortcuts)
                      </strong>
                      <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                        Trên iOS 15+, Apple bắt buộc file <code className="mono">.shortcut</code> phải được ký bằng macOS nên web không thể xuất file tự cài trực tiếp. Bạn bấm nút bên dưới để mở thẳng ứng dụng Phím tắt hoặc tải file cấu hình JSON điền sẵn toàn bộ tham số.
                      </p>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: '1 1 210px', maxWidth: 260 }}>
                      <a
                        href="shortcuts://create-shortcut"
                        className="btn btn-primary"
                        style={{ justifyContent: 'center', textDecoration: 'none' }}
                      >
                        <Smartphone size={15} aria-hidden="true" />
                        <span>Mở Phím tắt trên iPhone</span>
                      </a>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ justifyContent: 'center' }}
                        onClick={() => {
                          const configPayload = {
                            name: `Finmark • ${window.location.hostname}`,
                            method: 'POST',
                            url: webhookEndpoint,
                            headers: {
                              'X-Api-Key': settings?.ingest_api_key || '<INGEST_API_KEY>',
                            },
                            body_type: 'form',
                            form_fields: {
                              title: 'iPhone',
                              message: '<Biến Thông báo>',
                            },
                            recommended_apps: MACRODROID_VIETNAM_BANK_APPS.map((a) => a.name),
                          };
                          const blob = new Blob([JSON.stringify(configPayload, null, 2)], {
                            type: 'application/json;charset=utf-8',
                          });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `finmark-iphone-shortcut-config.json`;
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                          URL.revokeObjectURL(url);
                          notify('Đã tải file cấu hình Phím tắt iPhone (.json)');
                        }}
                      >
                        <Download size={14} aria-hidden="true" />
                        <span>Tải cấu hình JSON điền sẵn</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flat-well iphone-guide-steps">
                  <strong style={{ fontSize: '13.5px', color: 'var(--ink-primary)' }}>
                    3 bước tạo tự động hóa nhận báo tiền trực tiếp trên iPhone
                  </strong>
                  <ol className="iphone-step-list">
                    <li>
                      <strong>Chọn ứng dụng báo tiền:</strong> Mở ứng dụng <strong>Phím tắt</strong> → chuyển sang tab{' '}
                      <strong>Tự động hóa</strong> → bấm dấu <strong>+</strong> → chọn điều kiện{' '}
                      <strong>Thông báo</strong> (<em>Khi tôi nhận được thông báo từ…</em>) → chọn ngân hàng hoặc ví (ví dụ{' '}
                      <strong>TPBank Mobile</strong>, <strong>MoMo</strong>, <strong>Vietcombank</strong>…) → bật xanh{' '}
                      <strong>Tự động hóa</strong> (chạy ngay lập tức) và tắt <strong>Thông báo</strong>.
                    </li>
                    <li>
                      <strong>Thêm lệnh gửi thông báo:</strong> Chọn tạo tự động hóa mới trống → tìm và thêm tác vụ{' '}
                      <strong>Lấy nội dung của URL</strong> → dán <strong>Đường dẫn nhận thông báo</strong> (ô số 1 phía trên)
                      và đổi <strong>Phương thức</strong> thành <strong>POST</strong>.
                    </li>
                    <li>
                      <strong>Điền khóa bảo mật &amp; nội dung biểu mẫu:</strong> Mở mục <strong>Tiêu đề</strong>, thêm dòng{' '}
                      <code className="mono">X-Api-Key</code> rồi dán mã ở ô số 2 phía trên. Ở mục{' '}
                      <strong>Yêu cầu nội dung</strong>, chọn <strong>Biểu mẫu</strong> và thêm 2 trường văn bản:{' '}
                      <code className="mono">title</code> điền <code className="mono">Iphone</code> và{' '}
                      <code className="mono">message</code> chọn biến <strong>Thông báo</strong>.
                    </li>
                  </ol>
                </div>

                <div className="table-wrap table-mobile-cards" style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Mục trên Phím tắt iPhone</th>
                        <th>Kiểu mục</th>
                        <th>Khóa (Key) nhập vào</th>
                        <th>Giá trị (Value) điền vào</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td data-label="Mục trên Phím tắt iPhone"><strong>Lấy nội dung của URL</strong></td>
                        <td data-label="Kiểu mục">Đường dẫn</td>
                        <td data-label="Khóa (Key)"><span style={{ color: 'var(--ink-muted)' }}>—</span></td>
                        <td data-label="Giá trị (Value)"><CopyChip value={webhookEndpoint} label="URL nhận thông báo" /></td>
                      </tr>
                      <tr>
                        <td data-label="Mục trên Phím tắt iPhone"><strong>Phương thức</strong></td>
                        <td data-label="Kiểu mục">Chọn sẵn</td>
                        <td data-label="Khóa (Key)"><span style={{ color: 'var(--ink-muted)' }}>—</span></td>
                        <td data-label="Giá trị (Value)"><span className="badge badge-brand mono">POST</span></td>
                      </tr>
                      <tr>
                        <td data-label="Mục trên Phím tắt iPhone"><strong>Tiêu đề</strong></td>
                        <td data-label="Kiểu mục">Văn bản</td>
                        <td data-label="Khóa (Key)"><CopyChip value="X-Api-Key" label="tên X-Api-Key" /></td>
                        <td data-label="Giá trị (Value)">Dán <strong>mã X-Api-Key</strong> đã chép ở ô số 2 phía trên</td>
                      </tr>
                      <tr>
                        <td data-label="Mục trên Phím tắt iPhone"><strong>Yêu cầu nội dung → Biểu mẫu</strong></td>
                        <td data-label="Kiểu mục">Văn bản</td>
                        <td data-label="Khóa (Key)"><CopyChip value="title" label="khóa title" /></td>
                        <td data-label="Giá trị (Value)">
                          Gõ <code className="mono">Iphone</code>{' '}
                          <span style={{ color: 'var(--ink-muted)' }}>(hoặc tên máy như iPhone Quầy 1; bỏ trống vẫn tự nhận)</span>
                        </td>
                      </tr>
                      <tr>
                        <td data-label="Mục trên Phím tắt iPhone"><strong>Yêu cầu nội dung → Biểu mẫu</strong></td>
                        <td data-label="Kiểu mục">Văn bản</td>
                        <td data-label="Khóa (Key)"><CopyChip value="message" label="khóa message" /></td>
                        <td data-label="Giá trị (Value)">
                          Chọn biến phép thuật <strong>Thông báo</strong>{' '}
                          <span style={{ color: 'var(--ink-muted)' }}>(cũng chấp nhận tên khóa <code className="mono">body</code>)</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: '14px', color: 'var(--ink-primary)' }}>
                        Ảnh chụp màn hình cấu hình thực tế trên iPhone
                      </strong>
                      <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                        Đối chiếu đúng từng dòng như hình bên dưới. Bấm vào ảnh để phóng to xem rõ từng ô cài đặt.
                      </p>
                    </div>
                  </div>

                  <div className="iphone-guide-gallery">
                    {IPHONE_SHORTCUT_SCREENSHOTS.map((shot, idx) => (
                      <figure key={shot.src} className="iphone-shot-card">
                        <button
                          type="button"
                          className="iphone-shot-trigger"
                          onClick={() => setActiveIphoneShotIdx(idx)}
                          aria-label={`Phóng to ${shot.title}`}
                        >
                          <img
                            src={shot.src}
                            alt={shot.alt}
                            className="iphone-shot-img"
                            loading="lazy"
                          />
                          <span className="iphone-shot-zoom-badge">
                            <ZoomIn size={14} aria-hidden="true" />
                            <span>Phóng to</span>
                          </span>
                        </button>
                        <figcaption className="iphone-shot-caption">
                          <strong>{shot.title}</strong>
                          <span>{shot.caption}</span>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </div>

                <div className="notice notice-info" style={{ marginBottom: 0 }}>
                  <div style={{ fontSize: '13px', lineHeight: 1.55 }}>
                    <strong>Mẹo chạy ổn định lâu dài:</strong> Trước bước <em>Lấy nội dung của URL</em>, bạn có thể bọc thêm điều kiện{' '}
                    <em>&ldquo;Nếu [Thông báo] có bất kỳ giá trị nào&rdquo;</em> để điện thoại không gửi gói tin trống. Nếu dùng nhiều app ngân hàng (như TPBank và MoMo), chỉ cần tạo 2 tự động hóa riêng cùng trỏ về link và mã khóa này.
                  </div>
                </div>

                <details className="raw-details">
                  <summary>
                    <span>Cách thay thế: Gửi văn bản thô trực tiếp (Content-Type: text/plain)</span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                      Nếu trong Phím tắt bạn chọn Yêu cầu nội dung là <strong>Tệp (File)</strong> thay vì Biểu mẫu, chỉ cần thêm tiêu đề <code className="mono">Content-Type: text/plain; charset=utf-8</code> và truyền thẳng biến Thông báo vào:
                    </span>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <CopyButton value={curlIphoneExample} label="cURL text/plain" text="Chép cURL mẫu" size="sm" />
                    </div>
                    <pre className="code-block">{curlIphoneDisplay}</pre>
                  </div>
                </details>

                {activeIphoneShotIdx !== null && IPHONE_SHORTCUT_SCREENSHOTS[activeIphoneShotIdx] && (
                  <div
                    className="iphone-lightbox-backdrop"
                    role="dialog"
                    aria-modal="true"
                    aria-label={IPHONE_SHORTCUT_SCREENSHOTS[activeIphoneShotIdx].title}
                    onClick={() => setActiveIphoneShotIdx(null)}
                  >
                    <div className="iphone-lightbox-card" onClick={(e) => e.stopPropagation()}>
                      <div className="iphone-lightbox-head">
                        <div>
                          <strong style={{ fontSize: '15px', color: 'var(--ink-primary)' }}>
                            {IPHONE_SHORTCUT_SCREENSHOTS[activeIphoneShotIdx].title}
                          </strong>
                          <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                            {IPHONE_SHORTCUT_SCREENSHOTS[activeIphoneShotIdx].caption}
                          </p>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <a
                            href={IPHONE_SHORTCUT_SCREENSHOTS[activeIphoneShotIdx].src}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm"
                          >
                            <ExternalLink size={14} aria-hidden="true" />
                            <span>Mở tab mới</span>
                          </a>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setActiveIphoneShotIdx(null)}
                            aria-label="Đóng xem ảnh"
                          >
                            <X size={15} aria-hidden="true" />
                            <span>Đóng</span>
                          </button>
                        </div>
                      </div>

                      <div className="iphone-lightbox-switcher">
                        {IPHONE_SHORTCUT_SCREENSHOTS.map((shot, idx) => (
                          <button
                            key={shot.src}
                            type="button"
                            className={`filter-chip ${activeIphoneShotIdx === idx ? 'is-active' : ''}`}
                            onClick={() => setActiveIphoneShotIdx(idx)}
                          >
                            {shot.title}
                          </button>
                        ))}
                      </div>

                      <div className="iphone-lightbox-img-wrap">
                        <img
                          src={IPHONE_SHORTCUT_SCREENSHOTS[activeIphoneShotIdx].src}
                          alt={IPHONE_SHORTCUT_SCREENSHOTS[activeIphoneShotIdx].alt}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Cloudflare Email Routing Fixed Domain + Auto-Bind + Gmail Auto-Forwarding */}
            {guideClient === 'gmail' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {settings?.inbound_email_address && (
                  <div className="notice notice-success" style={{ marginBottom: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 9, alignItems: 'center', flexWrap: 'wrap' }}>
                      <CheckCircle2 size={18} aria-hidden="true" />
                      <span style={{ fontSize: '13.5px' }}>
                        <strong>Địa chỉ Email nhận tiền cố định đang cấu hình:</strong>
                      </span>
                      <CopyChip value={settings.inbound_email_address} label="địa chỉ email nhận tiền" />
                    </div>
                    {settings.email_backup_forward_to && (
                      <span className="badge badge-neutral mono">
                        Bản sao dự phòng → {settings.email_backup_forward_to}
                      </span>
                    )}
                  </div>
                )}

                <div className="notice notice-info" style={{ marginBottom: 0 }}>
                  <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
                    <MailCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                    <div style={{ fontSize: '13px', lineHeight: 1.55 }}>
                      <strong>Nhận thư ngân hàng qua địa chỉ email riêng:</strong> Khi ngân hàng gửi email báo biến động, hệ thống tự kiểm tra thư thật từ ngân hàng (chặn thư lạ), chống ghi trùng, lưu số tiền vào sổ, phát loa báo tại quầy và có thể gửi kèm 1 bản sao về Gmail cá nhân của bạn. Thư nhận vào có thể đọc lại bất cứ lúc nào trong mục <strong>Hộp thư đến</strong>.
                    </div>
                  </div>
                </div>

                {/* Panel 1: 1-Click Automatic Binding to Cloudflare Domain */}
                <form
                  onSubmit={handleAutoBindEmailDomain}
                  className="flat-well"
                  style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Globe size={17} style={{ color: 'var(--brand-ink)' }} aria-hidden="true" />
                      <strong style={{ fontSize: '14.5px', color: 'var(--ink-primary)' }}>
                        Tự động tạo địa chỉ Email nhận thông báo trên tên miền riêng
                      </strong>
                    </div>
                    <span className="badge badge-brand">Bật nhận thư tự động</span>
                  </div>

                  <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    Mẹo hay: Nếu tên miền chính (<code className="mono">tenmien.com</code>) đang dùng cho email công việc, hãy nhập một tên miền phụ riêng như <code className="mono">notify.tenmien.com</code> để không ảnh hưởng hộp thư hiện tại.
                  </p>

                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Tên miền dùng nhận thư ngân hàng</span>
                      <input
                        className="input mono"
                        placeholder="VD: notify.shopcuaban.vn hoặc shopcuaban.vn"
                        value={emailDomain}
                        onChange={(e) => setEmailDomain(e.target.value)}
                      />
                    </label>

                    <div className="field">
                      <span className="field-label">Tên hộp thư (phần trước dấu @)</span>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input
                          className="input mono"
                          placeholder="pay"
                          disabled={emailCatchAll}
                          value={emailCatchAll ? '*' : emailLocalPart}
                          onChange={(e) => setEmailLocalPart(e.target.value)}
                        />
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12.5px', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={emailCatchAll}
                            onChange={(e) => setEmailCatchAll(e.target.checked)}
                          />
                          <span>Nhận mọi tên (*@)</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <label className="field">
                    <span className="field-label">Gửi thêm bản sao dự phòng tới Gmail cá nhân (tuỳ chọn)</span>
                    <input
                      className="input mono"
                      placeholder="VD: canhan@gmail.com (đã xác minh nhận thư trên Cloudflare)"
                      value={backupForwardTo}
                      onChange={(e) => setBackupForwardTo(e.target.value)}
                    />
                  </label>

                  <div className="field">
                    <label htmlFor="cf-email-api-token" className="field-label">
                      Mã kết nối Cloudflare (chỉ dùng 1 lần để tạo địa chỉ email, không lưu lại)
                    </label>
                    <div className="input-with-action">
                      <input
                        id="cf-email-api-token"
                        type={showCfToken ? 'text' : 'password'}
                        className="input mono"
                        style={{ paddingRight: 36 }}
                        placeholder="Dán mã kết nối Cloudflare của bạn..."
                        value={cfApiToken}
                        onChange={(e) => setCfApiToken(e.target.value)}
                      />
                      <button
                        type="button"
                        className="input-trailing-btn"
                        onClick={() => setShowCfToken((v) => !v)}
                        aria-label={showCfToken ? 'Ẩn mã kết nối' : 'Hiện mã kết nối'}
                      >
                        {showCfToken ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      </button>
                    </div>
                  </div>

                  {previewFixedAddress && (
                    <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                      Địa chỉ email sẽ kích hoạt: <strong className="mono">{previewFixedAddress}</strong>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button type="submit" className="btn btn-primary" disabled={autoBindingEmail}>
                      <Wand2 size={14} aria-hidden="true" />
                      <span>{autoBindingEmail ? 'Đang kích hoạt...' : 'Kích hoạt địa chỉ Email này'}</span>
                    </button>
                  </div>

                  {bindOutcomeMsg && (
                    <div className="notice notice-success" style={{ marginBottom: 0, fontSize: '13px' }}>
                      {bindOutcomeMsg}
                    </div>
                  )}

                  <details className="raw-details">
                    <summary>
                      <span>Tuỳ chọn nâng cao (dành cho người cài đặt kỹ thuật)</span>
                    </summary>
                    <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <label className="field">
                        <span className="field-label">Tên ứng dụng đích trên Cloudflare (khớp trường &ldquo;name&rdquo; trong wrangler.jsonc)</span>
                        <input
                          className="input mono"
                          value={emailWorkerName}
                          onChange={(e) => setEmailWorkerName(e.target.value)}
                        />
                      </label>

                      <div className="field">
                        <span className="field-label">
                          Hoặc chạy lệnh cài nhanh qua dòng lệnh (nếu đã đăng nhập Wrangler trên máy)
                        </span>
                        <div className="copy-row">
                          <input readOnly className="input mono" value={cliSetupCommand} aria-label="Lệnh cài đặt email tự động" />
                          <CopyButton value={cliSetupCommand} label="lệnh cài đặt email" text="Chép lệnh" />
                        </div>
                      </div>
                    </div>
                  </details>

                  <div className="form-grid" style={{ alignItems: 'end' }}>
                    <label className="field">
                      <span className="field-label">Địa chỉ Email nhận tiền đã tạo sẵn</span>
                      <input
                        className="input mono"
                        placeholder="VD: pay@tenmien-cuaban.com"
                        value={manualInboundEmail}
                        onChange={(e) => setManualInboundEmail(e.target.value)}
                      />
                    </label>
                    <div>
                      <button
                        type="button"
                        className="btn"
                        disabled={savingEmailPref}
                        onClick={() => void handleSaveManualEmailConfig()}
                      >
                        <Save size={14} aria-hidden="true" />
                        <span>{savingEmailPref ? 'Đang lưu...' : 'Lưu địa chỉ & email dự phòng'}</span>
                      </button>
                    </div>
                  </div>
                </form>

                {/* Panel 2: Step-by-step Architecture & 2 Usage Scenarios */}
                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong style={{ fontSize: '14px', color: 'var(--ink-primary)' }}>
                    Hướng dẫn chi tiết 2 cách nhận tin ngân hàng vào địa chỉ email cố định
                  </strong>
                  <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
                    <strong>Cách 1 — Đổi thẳng Email nhận thông báo trên App Ngân hàng (Khuyên dùng, nhanh nhất):</strong>
                    <ol style={{ margin: '4px 0 8px', paddingLeft: 20 }}>
                      <li>Tạo địa chỉ cố định ở khung trên (ví dụ <code className="mono">pay@notify.tenmien.com</code>).</li>
                      <li>Nếu vẫn muốn giữ 1 bản sao thư trong Gmail cá nhân, điền Gmail cá nhân vào ô <em>Gửi thêm bản sao dự phòng</em> (nhớ bấm xác minh địa chỉ đó trên Cloudflare).</li>
                      <li>Đổi email nhận biến động trên app Cake / ACB / Timo / VCB sang <code className="mono">pay@notify.tenmien.com</code> — ngân hàng gửi thư là sổ sẽ tự cập nhật sau 1–2 giây.</li>
                    </ol>

                    <strong>Cách 2 — Giữ nguyên Gmail cá nhân &amp; tự động chuyển tiếp thư ngân hàng:</strong>
                    <ol style={{ margin: '4px 0 0', paddingLeft: 20 }}>
                      <li>
                        Mở <strong>Gmail</strong> → <em>Cài đặt → Chuyển tiếp và POP/IMAP</em> → bấm{' '}
                        <strong>Thêm địa chỉ chuyển tiếp</strong> → nhập{' '}
                        <code className="mono">{settings?.inbound_email_address || previewFixedAddress || 'pay@tenmien-cua-ban.com'}</code>. Mã xác nhận Google sẽ tự hiện ngay trên đầu trang này để bạn bấm duyệt.
                      </li>
                      <li>
                        <strong>Không bật chuyển tiếp toàn bộ hộp thư</strong> (giữ tắt mục chuyển tiếp chung để tránh gửi nhầm thư cá nhân).
                      </li>
                      <li>
                        Vào <em>Cài đặt Gmail → Bộ lọc và địa chỉ bị chặn → Tạo bộ lọc mới</em>, dán chuỗi sau vào ô <strong>Từ (From)</strong> rồi chọn <strong>Chuyển tiếp đến</strong> địa chỉ cố định ở bước 1:{' '}
                        <CopyChip
                          value={gmailFilterQuery}
                          displayValue={`from:(${activeAllowedSenders.slice(0, 3).join(' OR ')}${activeAllowedSenders.length > 3 ? ` ... +${activeAllowedSenders.length - 3}` : ''})`}
                          label="bộ lọc Gmail theo danh sách ngân hàng"
                          className="code-chip-neutral"
                        />
                      </li>
                    </ol>
                  </div>
                </div>

                <details className="raw-details">
                  <summary>
                    <span>
                      Danh sách Email ngân hàng đang cho phép ({activeAllowedSenders.length}) &amp; Cổng Google Apps Script
                    </span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span className={settings?.strict_email_whitelist === false ? 'badge badge-warning' : 'badge badge-success'}>
                        {settings?.strict_email_whitelist === false ? 'Đang tắt lọc chặt' : 'Đang bật lọc chặt'}
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onNavigate('settings')}
                        >
                          <span>Thêm / sửa danh sách Email</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {activeAllowedSenders.map((addr) => (
                        <span key={addr} className="badge badge-neutral mono">
                          {addr}
                        </span>
                      ))}
                    </div>
                    <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                      Thư gửi từ địa chỉ ngoài danh sách trên hoặc thư có dấu hiệu giả mạo sẽ tự động bị chặn.
                    </span>
                    <div className="field">
                      <span className="field-label">
                        Đường dẫn gửi Email qua Google Apps Script (dùng cùng mã kết nối điện thoại)
                      </span>
                      <div className="copy-row">
                        <input readOnly className="input mono" value={emailHttpEndpoint} aria-label="Email HTTP Endpoint" />
                        <CopyButton value={emailHttpEndpoint} label="URL nhận Email HTTP" text="Chép URL" />
                      </div>
                    </div>
                  </div>
                </details>
              </div>
            )}

            {/* Tab 3: Android MacroDroid */}
            {guideClient === 'macrodroid' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: '14.5px', color: 'var(--ink-primary)' }}>
                      Hướng dẫn cấu hình MacroDroid trên Android (Chống cắt cụt VCB &amp; không mất dấu +)
                    </strong>
                    <p className="panel-sub" style={{ margin: '3px 0 0' }}>
                      Dùng chế độ <code className="mono">text/plain</code> kết hợp cả <code className="mono">[not_text_big]</code> và <code className="mono">[notification]</code> để nhận trọn vẹn thông báo dài (Vietcombank Ref) lẫn thông báo ngắn.
                    </p>
                  </div>
                  <span className="badge badge-success">Khuyên dùng dấu ngoặc vuông [...]</span>
                </div>

                <div
                  className="flat-well"
                  style={{
                    background: 'var(--brand-soft)',
                    border: '1px solid var(--brand-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <strong style={{ fontSize: '14px', color: 'var(--brand-ink)', display: 'block' }}>
                        Tạo &amp; tải file cấu hình MacroDroid tự động (.macro)
                      </strong>
                      <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                        Tự điền sẵn URL, <code className="mono">X-Api-Key</code>, mẫu 4 dòng chống cắt cụt VCB, <strong>{MACRODROID_VIETNAM_BANK_APPS.length} app ngân hàng &amp; ví Việt Nam</strong> và Regex lọc spam đang cấu hình. Trên Android chỉ cần tải về → bấm mở file để MacroDroid tự Import.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleDownloadMacroDroid}
                      disabled={!settings?.ingest_api_key}
                      style={{ flex: '1 1 auto', maxWidth: 260, justifyContent: 'center' }}
                    >
                      <Download size={15} aria-hidden="true" />
                      <span>Tải file .macro (tự import)</span>
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '12.5px' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', lineHeight: 1.45 }}>
                      <input
                        type="checkbox"
                        checked={macroIncludeRetry}
                        onChange={(e) => setMacroIncludeRetry(e.target.checked)}
                        style={{ marginTop: 2, flexShrink: 0 }}
                      />
                      <span>Retry thông minh khi lỗi mạng: chỉ gửi lại nếu <code className="mono">http_code ≠ 200</code> (tối đa 3 lần: ngay → 10s → 30s; thành công <strong>200 OK</strong> là dừng ngay).</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', lineHeight: 1.45 }}>
                      <input
                        type="checkbox"
                        checked={macroIncludeBotVerify}
                        onChange={(e) => setMacroIncludeBotVerify(e.target.checked)}
                        style={{ marginTop: 2, flexShrink: 0 }}
                      />
                      <span>Kèm header <code className="mono">bot-verify: skiped</code> (cho rule Cloudflare WAF)</span>
                    </label>
                  </div>
                  {!settings?.ingest_api_key && (
                    <div style={{ fontSize: '12px', color: 'var(--danger)' }}>
                      Chưa có mã X-Api-Key trong cấu hình — vui lòng tạo ở mục Cài đặt trước khi tải file .macro.
                    </div>
                  )}
                </div>

                <div className="flat-well iphone-guide-steps">
                  <strong style={{ fontSize: '13.5px', color: 'var(--ink-primary)' }}>
                    3 bước cài chuẩn để MacroDroid chạy nền 24/7 không bị trễ tin
                  </strong>
                  <ol className="iphone-step-list">
                    <li>
                      <strong>Mở đủ quyền trên Android 13–15:</strong> Mở MacroDroid → bấm <strong>Settings (Cài đặt)</strong> → bật{' '}
                      <strong>Notification Access (Quyền truy cập thông báo)</strong> cho MacroDroid. Trên Android 13/14/15 nếu nút gạt bị xám: vào{' '}
                      <em>Cài đặt máy → Ứng dụng → MacroDroid → menu ⋮ góc phải → Cho phép cài đặt bị hạn chế (Allow restricted settings)</em>, rồi cấp{' '}
                      <strong>Pin không hạn chế (Unrestricted)</strong> và khóa ứng dụng trong màn đa nhiệm.
                    </li>
                    <li>
                      <strong>Tạo Trigger (Khi có thông báo ngân hàng):</strong> Bấm <strong>Add Macro</strong> → dấu <strong>+</strong> ở{' '}
                      <strong>Triggers</strong> → <em>Device Events → Notification → Notification Received → Select Application(s)</em> → chọn các app ngân hàng/ví (
                      <strong>VCB Digibank, VietinBank iPay, MB Bank, TPBank Mobile, ACB ONE, BIDV, Techcombank, Cake, Timo, MoMo…</strong>), nội dung để{' '}
                      <em>Any Content</em> và tích <strong>Ignore Ongoing Notifications</strong>.
                    </li>
                    <li>
                      <strong>Tạo Action (Gửi HTTP POST):</strong> Dấu <strong>+</strong> ở <strong>Actions</strong> →{' '}
                      <em>Web Interactions → HTTP Request</em> → chọn <strong>POST</strong>, dán URL bên dưới, thêm <code className="mono">X-Api-Key</code> ở tab{' '}
                      <strong>Header Params</strong>, chọn <code className="mono">text/plain</code> ở tab <strong>Content Body</strong> rồi dán nguyên mẫu 4 dòng bên dưới (bấm icon <strong>...</strong> trong MacroDroid để kiểm tra đúng Magic Text nếu gõ tay). Bật <strong>Block next actions until complete</strong> để tránh hụt đơn khi mạng chập chờn.
                    </li>
                  </ol>
                </div>

                <div className="table-wrap table-mobile-cards" style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Tab trong HTTP Request</th>
                        <th>Mục cấu hình</th>
                        <th>Giá trị điền vào</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td data-label="Tab trong HTTP Request"><strong>Request Settings</strong></td>
                        <td data-label="Mục cấu hình">Request Method &amp; URL</td>
                        <td data-label="Giá trị điền vào">
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                            <span className="badge badge-brand mono">POST</span>
                            <CopyChip value={webhookEndpoint} label="URL MacroDroid" />
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <td data-label="Tab trong HTTP Request"><strong>Header Params</strong></td>
                        <td data-label="Mục cấu hình">Thêm 1 dòng Header</td>
                        <td data-label="Giá trị điền vào">
                          Header Name: <CopyChip value="X-Api-Key" label="Header X-Api-Key" /> · Value: dán mã <strong>X-Api-Key</strong> ở ô số 2 (không bỏ dấu tiếng Việt vào Header)
                        </td>
                      </tr>
                      <tr>
                        <td data-label="Tab trong HTTP Request"><strong>Content Body</strong></td>
                        <td data-label="Mục cấu hình">Content Type</td>
                        <td data-label="Giá trị điền vào">
                          <CopyChip value="text/plain" label="Content-Type text/plain" />{' '}
                          <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>(tránh lỗi mất dấu + và dấu &amp; của form-urlencoded)</span>
                        </td>
                      </tr>
                      <tr>
                        <td data-label="Tab trong HTTP Request"><strong>Content Body (App Ngân hàng)</strong></td>
                        <td data-label="Mục cấu hình">Text Body (4 dòng)</td>
                        <td data-label="Giá trị điền vào">
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>Đọc được cả thông báo dài Vietcombank (BIG) &amp; tin ngắn (TEXT):</span>
                              <CopyButton value={macroNotifBody} label="mẫu body MacroDroid App" text="Chép 4 dòng" size="sm" />
                            </div>
                            <pre className="code-block" style={{ margin: 0, padding: '8px 10px', fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{macroNotifBody}</pre>
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <td data-label="Tab trong HTTP Request"><strong>Content Body (Tin nhắn SMS)</strong></td>
                        <td data-label="Mục cấu hình">Text Body (nếu nhận SMS)</td>
                        <td data-label="Giá trị điền vào">
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>Dùng với Trigger <em>SMS Received</em>:</span>
                              <CopyButton value={macroSmsBody} label="mẫu body MacroDroid SMS" text="Chép 2 dòng" size="sm" />
                            </div>
                            <pre className="code-block" style={{ margin: 0, padding: '8px 10px', fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{macroSmsBody}</pre>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '13.5px', color: 'var(--ink-primary)' }}>
                      Bộ lọc chặn tin rác / OTP / quảng cáo ngay trên MacroDroid (Khuyên dùng)
                    </strong>
                    <CopyButton value={macroExcludeRegex} label="Regex lọc spam MacroDroid" text="Chép Regex lọc spam" size="sm" />
                  </div>
                  <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                    Trong Trigger <em>Notification Received</em> → mục <strong>Tiêu đề</strong> và <strong>Nội dung tin nhắn</strong>, chọn{' '}
                    <strong>Không bao gồm (Excludes)</strong>, tích chọn <strong>Enable Regex</strong> và dán nguyên chuỗi bên dưới.{' '}
                    <strong>Quan trọng:</strong> MacroDroid so khớp toàn bộ chuỗi, nên bắt buộc phải có <code className="mono">(?is).*(</code> ở đầu và{' '}
                    <code className="mono">).*</code> ở cuối — nếu chỉ dùng <code className="mono">(?i)(...)</code> thì các tin quảng cáo có chữ xung quanh (như Starpoint, Flash sale) vẫn lọt qua.
                  </p>
                  <pre className="code-block" style={{ margin: 0, padding: '8px 10px', fontSize: '11.5px', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                    {macroExcludeRegex}
                  </pre>
                </div>

                <div className="notice notice-info" style={{ marginBottom: 0 }}>
                  <div style={{ fontSize: '13px', lineHeight: 1.55 }}>
                    <strong>Lưu ý cho máy Samsung / Xiaomi / OPPO:</strong> Tắt mục <em>Làm mờ / Ẩn nội dung thông báo ngoài màn hình khóa</em> (Show sensitive content) để <code className="mono">[not_text_big]</code> đọc đủ nội dung chuyển khoản &amp; mã <code className="mono">Ref</code>. Với VCB Digibank trên một số máy, hãy thử bằng chuyển 1.000đ rồi kiểm tra ngay tab <strong>Nhật ký tin nhận</strong>.
                  </div>
                </div>
              </div>
            )}

            {/* Tab 4: JSON / Custom API / SePay */}
            {guideClient === 'json' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Terminal size={17} style={{ color: 'var(--brand-ink)', flexShrink: 0 }} aria-hidden="true" />
                    <strong style={{ fontSize: '14.5px', color: 'var(--ink-primary)' }}>
                      Kết nối phần mềm kế toán, bán hàng hoặc tự động hoá riêng
                    </strong>
                  </div>
                </div>

                <details className="raw-details">
                  <summary>
                    <span>Bảng trường dữ liệu hỗ trợ (message, sender, event_id)</span>
                  </summary>
                  <div className="raw-details-body">
                    <div className="table-wrap table-mobile-cards" style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Tên trường</th>
                            <th>Tên thay thế được hỗ trợ</th>
                            <th>Bắt buộc</th>
                            <th>Ý nghĩa</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td data-label="Tên trường"><CopyChip value="message" label="trường message" /></td>
                            <td data-label="Tên thay thế được hỗ trợ" className="mono" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>body, text, content, description</td>
                            <td data-label="Bắt buộc"><span className="badge badge-success">Bắt buộc</span></td>
                            <td data-label="Ý nghĩa">Nội dung thông báo ngân hàng / SMS (1 tin lẻ hoặc nhiều tin gộp chung).</td>
                          </tr>
                          <tr>
                            <td data-label="Tên trường"><CopyChip value="sender" label="trường sender" /></td>
                            <td data-label="Tên thay thế được hỗ trợ" className="mono" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>title, appName, bank, from</td>
                            <td data-label="Bắt buộc"><span className="badge badge-neutral">Tuỳ chọn</span></td>
                            <td data-label="Ý nghĩa">Tên ngân hàng hoặc thiết bị gửi.</td>
                          </tr>
                          <tr>
                            <td data-label="Tên trường"><CopyChip value="event_id" label="trường event_id" /></td>
                            <td data-label="Tên thay thế được hỗ trợ" className="mono" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>reference_code, transaction_id</td>
                            <td data-label="Bắt buộc"><span className="badge badge-neutral">Tuỳ chọn</span></td>
                            <td data-label="Ý nghĩa">Mã định danh chống trùng riêng (nếu bỏ trống hệ thống tự sinh).</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>

                <details className="raw-details">
                  <summary>
                    <span>Mẫu JSON gửi lên, phản hồi trả về &amp; lệnh cURL mẫu (cho lập trình viên)</span>
                  </summary>
                  <div className="raw-details-body form-grid">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span className="field-label">Mẫu dữ liệu gửi lên</span>
                        <CopyButton value={jsonBodyExample} label="mẫu dữ liệu gửi lên" text="Chép mẫu" size="sm" variant="ghost" />
                      </div>
                      <pre className="code-block">{jsonBodyExample}</pre>
                    </div>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span className="field-label">Kết quả trả về khi nhận thành công</span>
                        <CopyButton value={curlSmsExample} label="lệnh gửi thử nhanh" text="Chép lệnh thử" size="sm" variant="ghost" />
                      </div>
                      <pre className="code-block">{jsonResponseExample}</pre>
                    </div>
                  </div>
                </details>

                <details className="raw-details">
                  <summary>
                    <span>Kết nối nâng cao theo chuẩn SePay &amp; Link ảnh QR động (cho phần mềm bán hàng)</span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="field">
                      <span className="field-label">Đường dẫn lấy danh sách giao dịch chuẩn SePay (dùng kèm mã X-Api-Key)</span>
                      <div className="copy-row">
                        <input readOnly className="input mono" value={`${origin}/api/sepay/transactions/list?limit=20`} />
                        <CopyButton value={`${origin}/api/sepay/transactions/list?limit=20`} label="SePay Pull URL" text="Chép" size="sm" />
                      </div>
                    </div>
                    <div className="field">
                      <span className="field-label">Đường dẫn tạo ảnh VietQR tự động (nhúng thẳng vào Email / Hoá đơn)</span>
                      <div className="copy-row">
                        <input readOnly className="input mono" value={`${origin}/api/qr/img?bank=TPB&acc=1234567890&amount=150000&des=DH1024`} />
                        <CopyButton value={`${origin}/api/qr/img?bank=TPB&acc=1234567890&amount=150000&des=DH1024`} label="Link ảnh QR động" text="Chép" size="sm" />
                      </div>
                    </div>
                  </div>
                </details>

                <details className="raw-details">
                  <summary>
                    <span>Xem mã chữ ký bảo mật (X-Webhook-Signature — dành cho phần mềm đối tác)</span>
                  </summary>
                  <div className="raw-details-body">
                    <div className="copy-row" style={{ marginTop: 4 }}>
                      <div className="input-with-action" style={{ flex: 1 }}>
                        <input
                          readOnly
                          className="input mono"
                          style={{ paddingRight: 34 }}
                          value={maskedHmac}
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
                      <CopyButton value={hmacSecret} label="mã chữ ký bảo mật" text="Chép mã" />
                    </div>
                  </div>
                </details>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                Bạn muốn dán thử một tin nhắn ngân hàng trên điện thoại xem máy hiểu chính xác chưa?
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setSimMode('text');
                  setSimResult(null);
                  setSubTab('sandbox');
                }}
              >
                <Play size={13} aria-hidden="true" />
                <span>Dán thử thông báo ngay</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Sub-tab 2: Friendly Plain-Text Notification Tester */}
      {subTab === 'sandbox' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Dán thử thông báo ngân hàng</h2>
              <p className="panel-sub">
                Sao chép bất kỳ thông báo biến động nào từ điện thoại dán vào ô bên dưới để xem kết quả tách số tiền, ngân hàng và mã đơn.
              </p>
            </div>

            <div className="segmented" role="group" aria-label="Loại dữ liệu kiểm tra">
              <button
                type="button"
                aria-pressed={simMode === 'text'}
                className={simMode === 'text' ? 'is-active' : ''}
                onClick={() => {
                  setSimMode('text');
                  setSimResult(null);
                }}
              >
                Dán tin nhắn / thông báo
              </button>
              <button
                type="button"
                aria-pressed={simMode === 'email'}
                className={simMode === 'email' ? 'is-active' : ''}
                onClick={() => {
                  setSimMode('email');
                  setSimResult(null);
                }}
              >
                Thư Email ngân hàng
              </button>
              <button
                type="button"
                aria-pressed={simMode === 'json'}
                className={simMode === 'json' ? 'is-active' : ''}
                onClick={() => {
                  setSimMode('json');
                  setSimResult(null);
                }}
              >
                Dữ liệu nâng cao
              </button>
            </div>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {simMode === 'text' && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span className="field-label">Chọn nhanh mẫu thử hoặc tự dán nội dung của bạn:</span>
                  <div className="chip-group" role="group" aria-label="Mẫu thông báo ngân hàng">
                    {(Object.entries(TEXT_SAMPLES) as Array<[keyof typeof TEXT_SAMPLES, { label: string; text: string }]>).map(
                      ([key, sample]) => (
                        <button
                          key={key}
                          type="button"
                          className={`filter-chip${activeSample === key ? ' is-active' : ''}`}
                          onClick={() => {
                            setActiveSample(key);
                            setSimPlainText(sample.text);
                            setSimResult(null);
                          }}
                        >
                          {sample.label}
                        </button>
                      ),
                    )}
                  </div>
                </div>

                <label className="field">
                  <span className="field-label">Nội dung thông báo (hỗ trợ dán 1 tin lẻ hoặc nhiều thông báo dính liền)</span>
                  <textarea
                    className="textarea mono"
                    rows={5}
                    placeholder="Dán nội dung thông báo Agribank, TPBank, VCB, MBBank, ACB..."
                    value={simPlainText}
                    onChange={(e) => setSimPlainText(e.target.value)}
                  />
                </label>
              </>
            )}

            {simMode === 'email' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="field-label">Nhập nội dung thư hoặc tải file .eml gốc từ máy tính:</span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      ref={emlDryInputRef}
                      type="file"
                      accept=".eml,message/rfc822"
                      className="sr-only"
                      tabIndex={-1}
                      aria-hidden="true"
                      onChange={(e) => void handleEmlUpload(e, false)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={simRunning}
                      onClick={() => emlDryInputRef.current?.click()}
                    >
                      <Upload size={13} aria-hidden="true" />
                      <span>Xem thử file .eml</span>
                    </button>
                    <input
                      ref={emlPersistInputRef}
                      type="file"
                      accept=".eml,message/rfc822"
                      className="sr-only"
                      tabIndex={-1}
                      aria-hidden="true"
                      onChange={(e) => void handleEmlUpload(e, true)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={simRunning}
                      onClick={() => emlPersistInputRef.current?.click()}
                    >
                      <Upload size={13} aria-hidden="true" />
                      <span>Nạp .eml &amp; Lưu sổ</span>
                    </button>
                  </div>
                </div>

                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Địa chỉ người gửi (From)</span>
                    <input
                      className="input mono"
                      value={simFrom}
                      onChange={(e) => setSimFrom(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Tiêu đề Email (Subject)</span>
                    <input
                      className="input"
                      value={simSubject}
                      onChange={(e) => setSimSubject(e.target.value)}
                    />
                  </label>
                </div>
                <label className="field">
                  <span className="field-label">Nội dung Email (văn bản hoặc HTML)</span>
                  <textarea
                    className="textarea mono"
                    rows={6}
                    value={simEmailBody}
                    onChange={(e) => setSimEmailBody(e.target.value)}
                  />
                </label>
              </>
            )}

            {simMode === 'json' && (
              <label className="field">
                <span className="field-label">Mẫu dữ liệu gửi từ ứng dụng điện thoại (theo chuẩn SePay hoặc mẫu riêng)</span>
                <textarea
                  className="textarea mono"
                  rows={8}
                  value={simWebhookJson}
                  onChange={(e) => setSimWebhookJson(e.target.value)}
                />
              </label>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                disabled={simRunning}
                onClick={() => void runSimulate(false)}
              >
                <Play size={14} aria-hidden="true" />
                <span>{simRunning ? 'Đang tách thử...' : 'Xem kết quả tách (Không lưu)'}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={simRunning}
                onClick={() => void runSimulate(true)}
              >
                <Send size={14} aria-hidden="true" />
                <span>Lưu thật vào sổ &amp; Bắn đơn</span>
              </button>
            </div>

            {/* Visual Breakdown of All Parsed Items */}
            {simResult && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {parsedItemsList.map((item, idx) => (
                  <div key={idx} className="parser-result-box">
                    <div className="parser-result-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '13.5px' }}>
                          {parsedItemsList.length > 1
                            ? `Giao dịch tách được #${idx + 1}/${parsedItemsList.length}`
                            : 'Kết quả bóc tách'}
                        </strong>
                        <StatusBadge status={item.is_transaction ? simResult.status : 'skipped'} />
                        {idx === 0 && simResult.transaction && (
                          <span className="badge badge-success mono">Đã lưu GD #{simResult.transaction.id}</span>
                        )}
                      </div>
                      {idx === 0 && simResult.message && (
                        <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>{simResult.message}</span>
                      )}
                    </div>

                    <div className="parser-grid">
                      <div className="parser-cell">
                        <span className="parser-cell-label">Ngân hàng</span>
                        <div className="parser-cell-val">
                          <BankBadge code={item.bank_code} name={item.bank_name} />
                        </div>
                      </div>

                      <div className="parser-cell">
                        <span className="parser-cell-label">Số tiền &amp; Chiều giao dịch</span>
                        <div
                          className={`parser-cell-val ${item.transaction_type === 'debit' ? 'amount-debit' : 'amount-credit'}`}
                          style={{ fontSize: '16px' }}
                        >
                          {item.transaction_type === 'debit' ? '-' : '+'}
                          {formatVND(item.amount)}
                        </div>
                      </div>

                      <div className="parser-cell">
                        <span className="parser-cell-label">Mã đơn hàng</span>
                        <div className="parser-cell-val">
                          {item.order_id ? (
                            <CopyChip value={item.order_id} label="mã đơn" />
                          ) : (
                            <span style={{ color: 'var(--ink-muted)', fontSize: '12.5px' }}>
                              Không có mã đơn
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="parser-cell">
                        <span className="parser-cell-label">Số tài khoản</span>
                        <div className="parser-cell-val mono">{item.account_number || '—'}</div>
                      </div>

                      <div className="parser-cell">
                        <span className="parser-cell-label">Mã giao dịch ngân hàng</span>
                        <div className="parser-cell-val mono">{item.reference_code || '—'}</div>
                      </div>

                      <div className="parser-cell">
                        <span className="parser-cell-label">Số dư cuối</span>
                        <div className="parser-cell-val mono">
                          {item.balance_after !== null && item.balance_after !== undefined
                            ? formatVND(item.balance_after)
                            : item.sender_name || '—'}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        padding: '10px 14px',
                        borderTop: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface)',
                        fontSize: '13px',
                      }}
                    >
                      <span style={{ color: 'var(--ink-muted)', marginRight: 8 }}>Nội dung sạch:</span>
                      <span className="mono">{item.description || '—'}</span>
                    </div>
                  </div>
                ))}

                <details className="raw-details">
                  <summary>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <FileCode2 size={14} aria-hidden="true" />
                      <span>Xem dữ liệu gốc chi tiết</span>
                    </span>
                  </summary>
                  <div className="raw-details-body">
                    <pre className="code-block">{JSON.stringify(simResult, null, 2)}</pre>
                  </div>
                </details>
              </div>
            )}
          </div>
        </section>
        <ReceiptVisionChecker />
        </div>
      )}

      {/* Sub-tab 3: Inbound Audit Log */}
      {subTab === 'events' && (
        <section className="panel">
          {(() => {
            const advEventCount = [eventChannelFilter, eventStatusFilter, eventDateFrom || eventDateTo].filter(Boolean).length;
            const hasAnyEventFilter = Boolean(eventSearch || advEventCount > 0);
            return (
              <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <h2>Nhật ký tin nhận vào</h2>
                    <p className="panel-sub">Mọi thông báo từ điện thoại và Email đi vào cổng nhận đều được ghi lại tại đây để bạn tiện kiểm tra.</p>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {onOpenMail ? (
                      <button type="button" className="btn btn-sm" onClick={() => onOpenMail()}>
                        <Mail size={13} aria-hidden="true" />
                        <span>Mở hộp thư</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void loadEvents()}
                      disabled={eventsLoading}
                    >
                      <RefreshCw size={13} className={eventsLoading ? 'spin-icon' : ''} aria-hidden="true" />
                      <span>Làm mới</span>
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div className="input-with-action" style={{ flex: 1, minWidth: 0 }}>
                    <Search size={14} className="input-leading-icon" aria-hidden="true" />
                    <input
                      type="search"
                      className="input"
                      style={{ paddingLeft: 32, height: 36, fontSize: '13px' }}
                      aria-label="Tìm người gửi, tiêu đề hoặc nội dung tin"
                      placeholder="Tìm người gửi, nội dung tin..."
                      value={eventSearch}
                      onChange={(e) => setEventSearch(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${showEventFilters || advEventCount > 0 ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ height: 36, flexShrink: 0 }}
                    aria-expanded={showEventFilters}
                    onClick={() => setShowEventFilters((v) => !v)}
                  >
                    <SlidersHorizontal size={13} aria-hidden="true" />
                    <span>Lọc{advEventCount > 0 ? ` (${advEventCount})` : ''}</span>
                  </button>
                  {hasAnyEventFilter && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      style={{ height: 36, flexShrink: 0 }}
                      onClick={() => {
                        setEventSearch('');
                        setDebouncedEventSearch('');
                        setEventChannelFilter('');
                        setEventStatusFilter('');
                        setEventDateFrom('');
                        setEventDateTo('');
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                      <span>Xoá</span>
                    </button>
                  )}
                </div>

                {showEventFilters && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
                      gap: 8,
                      paddingTop: 8,
                      borderTop: '1px solid var(--border-subtle)',
                    }}
                  >
                    <select
                      className="select"
                      aria-label="Lọc nguồn tin"
                      value={eventChannelFilter}
                      onChange={(e) => setEventChannelFilter(e.target.value)}
                    >
                      <option value="">Mọi nguồn</option>
                      <option value="webhook">Điện thoại</option>
                      <option value="email">Email ngân hàng</option>
                    </select>

                    <select
                      className="select"
                      aria-label="Lọc trạng thái xử lý"
                      value={eventStatusFilter}
                      onChange={(e) => setEventStatusFilter(e.target.value)}
                    >
                      <option value="">Mọi trạng thái</option>
                      <option value="processed">Đã ghi sổ</option>
                      <option value="duplicate">Trùng lặp</option>
                      <option value="forward_confirmation">Duyệt Gmail</option>
                      <option value="rejected_spoof">Thư lạ bị chặn</option>
                      <option value="skipped">Bỏ qua (tin rỗng / quảng cáo)</option>
                    </select>

                    <input
                      type="date"
                      className="input mono"
                      aria-label="Từ ngày"
                      title="Từ ngày"
                      value={eventDateFrom}
                      onChange={(e) => setEventDateFrom(e.target.value)}
                    />
                    <input
                      type="date"
                      className="input mono"
                      aria-label="Đến ngày"
                      title="Đến ngày"
                      value={eventDateTo}
                      onChange={(e) => setEventDateTo(e.target.value)}
                    />
                  </div>
                )}
              </div>
            );
          })()}

          {eventsLoading && !events.length ? (
            <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="skeleton" style={{ height: 38 }} />
              <div className="skeleton" style={{ height: 38 }} />
              <div className="skeleton" style={{ height: 38 }} />
            </div>
          ) : !visibleEvents.length ? (
            <div className="empty-state">
              <div className="empty-state-icon" aria-hidden="true">
                <Inbox size={20} />
              </div>
              <h3>Chưa có tin nhận nào khớp bộ lọc</h3>
              <p>Khi điện thoại hoặc Gmail đẩy thông báo vào, bản ghi gốc sẽ hiển thị ngay tại đây.</p>
            </div>
          ) : (
            <>
              <div className="mobile-tx-list">
                {visibleEvents.map((ev) => {
                  const dt = formatShortDateTime(ev.received_at);
                  return (
                    <div key={ev.id} className="mobile-tx-item" style={{ cursor: 'default' }}>
                      <div className="mobile-tx-left">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className={ev.channel === 'email' ? 'badge badge-brand' : 'badge badge-neutral'}>
                            {ev.channel === 'email' ? 'Email' : 'Điện thoại'}
                          </span>
                          <strong style={{ fontSize: '13px' }}>{ev.sender || '—'}</strong>
                        </div>
                        <div className="mobile-tx-desc">{ev.preview || friendlyEventExplanation(ev)}</div>
                        <div className="mobile-tx-meta mono">
                          <span>{dt.time} · {dt.date}</span>
                        </div>
                      </div>
                      <div className="mobile-tx-right">
                        <StatusBadge status={ev.status} pendingLabel="Đang xử lý" />
                        {ev.transaction_id && (
                          <span className="badge badge-success mono">GD #{ev.transaction_id}</span>
                        )}
                        {onOpenMail ? (
                          <button type="button" className="btn btn-sm" onClick={() => onOpenMail(ev.id)}>
                            {ev.channel === 'email' ? 'Đọc thư' : 'Xem chi tiết'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="table-wrap desktop-table-only">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Thời gian nhận</th>
                      <th>Nguồn</th>
                      <th>Thiết bị / Người gửi</th>
                      <th>Nội dung thông báo nhận được</th>
                      <th>Trạng thái</th>
                      <th>Kết quả</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEvents.map((ev) => {
                      const dt = formatShortDateTime(ev.received_at);
                      return (
                        <tr key={ev.id}>
                          <td className="mono" style={{ fontSize: '12.5px', whiteSpace: 'nowrap' }}>
                            <div>{dt.date}</div>
                            <div style={{ color: 'var(--ink-muted)' }}>{dt.time}</div>
                          </td>
                          <td>
                            <span className={ev.channel === 'email' ? 'badge badge-brand' : 'badge badge-neutral'}>
                              {ev.channel === 'email' ? 'Email' : 'Điện thoại'}
                            </span>
                          </td>
                          <td className="mono" style={{ fontSize: '12.5px', maxWidth: 180, wordBreak: 'break-word' }}>
                            {ev.sender || '—'}
                          </td>
                          <td style={{ maxWidth: 380, fontSize: '13px', color: 'var(--ink-secondary)' }}>
                            <div
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                maxWidth: 370,
                              }}
                            >
                              {ev.preview || <span style={{ color: 'var(--ink-muted)' }}>(Không có nội dung văn bản)</span>}
                            </div>
                          </td>
                          <td>
                            <StatusBadge status={ev.status} pendingLabel="Đang xử lý" />
                          </td>
                          <td style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                              {ev.transaction_id ? (
                                <span className="badge badge-success mono">Đã tạo GD #{ev.transaction_id}</span>
                              ) : (
                                friendlyEventExplanation(ev)
                              )}
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {onOpenMail ? (
                                  <button type="button" className="btn btn-sm" onClick={() => onOpenMail(ev.id)}>
                                    {ev.channel === 'email' ? 'Đọc thư' : 'Xem chi tiết'}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setFilterPrefill({
                                      sender: ev.sender || '',
                                      subject: ev.subject || '',
                                      body: ev.preview || '',
                                      channel: ev.channel || 'webhook',
                                    });
                                    setSubTab('filter_rules');
                                  }}
                                >
                                  Chặn tương tự
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {eventsHasMore && (
                <div
                  style={{
                    padding: '12px 18px',
                    borderTop: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 10,
                    background: 'var(--bg-subtle)',
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={eventsLoadingMore}
                    onClick={() => void loadEvents(events.length)}
                  >
                    {eventsLoadingMore ? 'Đang tải thêm...' : `Tải thêm (đang hiện ${visibleEvents.length} bản ghi)`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {subTab === 'filter_rules' && (
        <InboundFilterRulesPanel
          settings={settings}
          onSettingsUpdated={(next) => setSettings(next)}
          prefillDraft={filterPrefill}
          onPrefillConsumed={() => setFilterPrefill(null)}
        />
      )}
    </div>
  );
}
