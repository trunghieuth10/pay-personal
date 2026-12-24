import type { AdminAuthMethod } from '../../../shared/types';

export const AI_MODEL_OPTIONS = [
  { value: '@cf/meta/llama-3.1-8b-instruct-fp8', label: 'Tiêu chuẩn — Llama 3.1 8B FP8 (Nhanh, ổn định)' },
  { value: '@cf/meta/llama-4-scout-17b-16e-instruct', label: 'Cân bằng — Llama 4 Scout 17B (Đa ngôn ngữ)' },
  { value: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Độ chính xác cao — Llama 3.3 70B Fast' },
] as const;

export interface OpenAiProviderPreset {
  id: 'gemini' | 'openai' | 'openrouter' | 'groq' | 'deepseek' | 'custom';
  label: string;
  badge?: string;
  baseUrl: string;
  textModel: string;
  visionModel: string;
  models: string[];
  keyHint: string;
}

export const OPENAI_PROVIDER_PRESETS: readonly OpenAiProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    badge: 'Có Free',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    textModel: 'gemini-2.5-flash',
    visionModel: '',
    models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'],
    keyHint: 'Dùng API Key từ Google AI Studio (aistudio.google.com). Lưu ý: Cloudflare Worker chạy từ node châu Á/Hong Kong có thể bị Google chặn vùng (400 User location is not supported) — nếu gặp lỗi này hãy dùng OpenRouter, Groq hoặc Proxy.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    textModel: 'gpt-4o-mini',
    visionModel: '',
    models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1-nano', 'gpt-4o'],
    keyHint: 'Dùng API Key dạng sk-proj-... từ platform.openai.com (gpt-4o-mini đọc được cả chữ lẫn ảnh bill).',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    textModel: 'google/gemini-2.5-flash',
    visionModel: '',
    models: ['google/gemini-2.5-flash', 'openai/gpt-4o-mini', 'meta-llama/llama-3.3-70b-instruct:free'],
    keyHint: 'Dùng API Key dạng sk-or-v1-... từ openrouter.ai để gọi nhiều hãng AI qua 1 khoá.',
  },
  {
    id: 'groq',
    label: 'Groq',
    badge: 'Siêu nhanh',
    baseUrl: 'https://api.groq.com/openai/v1',
    textModel: 'llama-3.3-70b-versatile',
    visionModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    models: ['llama-3.3-70b-versatile', 'meta-llama/llama-4-scout-17b-16e-instruct', 'llama-3.1-8b-instant'],
    keyHint: 'Dùng API Key dạng gsk_... từ console.groq.com (tốc độ phản hồi cực nhanh).',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    textModel: 'deepseek-chat',
    visionModel: '',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyHint: 'Chuyên phân tích văn bản chi phí thấp (ảnh bill tự chuyển qua Workers AI nếu bật dự phòng).',
  },
  {
    id: 'custom',
    label: 'Proxy riêng / Tự nhập',
    baseUrl: '',
    textModel: '',
    visionModel: '',
    models: [],
    keyHint: 'Hỗ trợ CLIProxyAPI, NewAPI/OneAPI, LiteLLM, Cloudflare AI Gateway, vLLM... chuẩn /v1/chat/completions.',
  },
];

export const AI_SAMPLE_MESSAGES = [
  {
    label: 'Quảng cáo TPBank',
    sender: 'TPBank',
    text: 'HOÀN 10% siêu thị, ẩm thực Xài thẻ TPBank Visa Debit mỗi ngày để được hoàn 10% - TỐI ĐA 130.000đ/ tháng! Khám phá ngay!',
  },
  {
    label: 'Nhắc hoá đơn điện',
    sender: 'MoMo',
    text: 'Hóa đơn đã đến kỳ thanh toán Hóa đơn CTĐL Lâm Đồng (PC13EE0307424) tháng này của bạn là 284.416đ. Nếu chưa thanh toán, chạm để thanh toán ngay nhé!',
  },
  {
    label: 'Ví mới nhận tiền',
    sender: 'ShopeePay',
    text: 'Ví đối tác báo hoàn tất thu hộ 185.000đ cho đơn DH2026 vào lúc 11:30 hôm nay.',
  },
] as const;

export function previewChatCompletionsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    let path = url.pathname.replace(/\/+$/, '');
    if (path.toLowerCase().endsWith('/chat/completions')) {
      path = path.slice(0, -'/chat/completions'.length);
    } else if (path.toLowerCase().endsWith('/models')) {
      path = path.slice(0, -'/models'.length);
    }
    if (!path) path = '/v1';
    return `${url.origin}${path}/chat/completions`;
  } catch {
    return null;
  }
}

export function sameOriginLoose(a: string, b: string): boolean {
  try {
    return new URL(a.trim()).origin === new URL(b.trim()).origin;
  } catch {
    return false;
  }
}

export function aiProviderLabel(provider?: string): string {
  if (provider === 'openai_compatible') return 'API AI riêng (OpenAI-compatible)';
  if (provider === 'workers_ai_fallback') return 'Workers AI (Dự phòng tự động)';
  if (provider === 'workers_ai') return 'Cloudflare Workers AI';
  return 'Bộ lọc tiêu chuẩn';
}

export const DEFAULT_QR_TAGS = ['THANH TOAN', 'BAN 01', 'BAN 02', 'MANG VE'];

export function summarizeUserAgent(ua: string | null): string {
  if (!ua || !ua.trim()) return 'Trình duyệt không rõ';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /OPR\//i.test(ua) || /Opera/i.test(ua)
      ? 'Opera'
      : /Chrome\//i.test(ua) && !/Chromium/i.test(ua)
        ? 'Chrome'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : /Safari\//i.test(ua) && !/Chrome/i.test(ua)
            ? 'Safari'
            : /curl\//i.test(ua)
              ? 'cURL'
              : 'Trình duyệt khác';
  const os = /iPhone/i.test(ua)
    ? 'iPhone'
    : /iPad/i.test(ua)
      ? 'iPad'
      : /Android/i.test(ua)
        ? 'Android'
        : /Windows/i.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/i.test(ua)
            ? 'macOS'
            : /Linux/i.test(ua)
              ? 'Linux'
              : 'Thiết bị khác';
  return `${browser} · ${os}`;
}

export function formatSessionTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function authMethodLabel(method: AdminAuthMethod | null | undefined): string {
  if (method === 'passkey') return 'Passkey';
  if (method === 'google') return 'Google';
  if (method === 'cf_access') return 'Cloudflare Access';
  return 'Mật khẩu quản trị';
}

export type DedupeTimeUnit = 'seconds' | 'minutes' | 'hours';

export function splitDedupeWindow(totalSeconds: number): { value: string; unit: DedupeTimeUnit } {
  const s = Math.min(86400, Math.max(0, Math.round(totalSeconds)));
  if (s > 0 && s % 3600 === 0) return { value: String(s / 3600), unit: 'hours' };
  if (s > 0 && s % 60 === 0) return { value: String(s / 60), unit: 'minutes' };
  return { value: String(s), unit: 'seconds' };
}

export function toDedupeWindowSeconds(valueStr: string, unit: DedupeTimeUnit): number {
  const num = Number(valueStr);
  if (!Number.isFinite(num) || num < 0) return 600;
  const mul = unit === 'hours' ? 3600 : unit === 'minutes' ? 60 : 1;
  return Math.min(86400, Math.max(0, Math.round(num * mul)));
}
