export type BackupScheduleMode =
  | 'every_minute'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'cron';

export type BackupAutoTarget = 's3' | 'r2' | 'both';

export interface BackupScheduleConfig {
  enabled: boolean;
  target: BackupAutoTarget;
  mode: BackupScheduleMode;
  interval: number;
  timeHm: string;
  dayOfWeek: number;
  dayOfMonth: number;
  cronExpr: string;
  lastRunAt?: string | null;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function toVnParts(utcMs: number) {
  const d = new Date(utcMs + VN_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const dom = d.getUTCDate();
  const dow = d.getUTCDay();
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(dom).padStart(2, '0')}`;
  const minuteKey = `${dateKey}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { year, month, dom, dow, hour, minute, dateKey, minuteKey, lastDayOfMonth };
}

function parseTimeHm(raw: string | undefined): { hour: number; minute: number } {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { hour: 2, minute: 0 };
  const hour = Math.max(0, Math.min(23, Number(m[1])));
  const minute = Math.max(0, Math.min(59, Number(m[2])));
  return { hour, minute };
}

function parseCronField(
  token: string,
  min: number,
  max: number,
  normalizeSevenToZero = false,
): Set<number> | null {
  const clean = token.trim();
  if (!clean) return null;
  const out = new Set<number>();

  for (const part of clean.split(',')) {
    const segment = part.trim();
    if (!segment) return null;
    const slashParts = segment.split('/');
    if (slashParts.length > 2) return null;

    const rangeExpr = slashParts[0];
    const step = slashParts.length === 2 ? Number(slashParts[1]) : 1;
    if (!Number.isInteger(step) || step <= 0 || step > max - min + 1) return null;

    let start = min;
    let end = max;

    if (rangeExpr === '*') {
      // keep [min, max]
    } else if (rangeExpr.includes('-')) {
      const bounds = rangeExpr.split('-');
      if (bounds.length !== 2) return null;
      const a = Number(bounds[0]);
      const b = Number(bounds[1]);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) {
        return null;
      }
      start = a;
      end = b;
    } else {
      const single = Number(rangeExpr);
      if (!Number.isInteger(single) || single < min || single > max) {
        return null;
      }
      start = single;
      end = slashParts.length === 2 ? max : single;
    }

    for (let v = start; v <= end; v += step) {
      out.add(normalizeSevenToZero && v === 7 ? 0 : v);
    }
  }

  return out.size > 0 ? out : null;
}

export function validateCronExpression(expr: string): { valid: boolean; error?: string } {
  const fields = String(expr || '').trim().split(/\s+/);
  if (fields.length !== 5) {
    return { valid: false, error: 'Cron phải có đúng 5 trường: phút giờ ngày tháng thứ (VD: 0 2 * * *)' };
  }
  if (!parseCronField(fields[0], 0, 59)) {
    return { valid: false, error: 'Trường phút (0-59) không hợp lệ' };
  }
  if (!parseCronField(fields[1], 0, 23)) {
    return { valid: false, error: 'Trường giờ (0-23) không hợp lệ' };
  }
  if (!parseCronField(fields[2], 1, 31)) {
    return { valid: false, error: 'Trường ngày trong tháng (1-31) không hợp lệ' };
  }
  if (!parseCronField(fields[3], 1, 12)) {
    return { valid: false, error: 'Trường tháng (1-12) không hợp lệ' };
  }
  if (!parseCronField(fields[4], 0, 7, true)) {
    return { valid: false, error: 'Trường thứ trong tuần (0-7, 0/7 = Chủ nhật) không hợp lệ' };
  }
  return { valid: true };
}

export function matchesCronExpression(expr: string, utcMs: number): boolean {
  const fields = String(expr || '').trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const minSet = parseCronField(fields[0], 0, 59);
  const hourSet = parseCronField(fields[1], 0, 23);
  const domSet = parseCronField(fields[2], 1, 31);
  const monSet = parseCronField(fields[3], 1, 12);
  const dowSet = parseCronField(fields[4], 0, 7, true);
  if (!minSet || !hourSet || !domSet || !monSet || !dowSet) return false;

  const p = toVnParts(utcMs);
  if (!minSet.has(p.minute) || !hourSet.has(p.hour) || !monSet.has(p.month)) {
    return false;
  }

  const domWild = fields[2].trim() === '*';
  const dowWild = fields[4].trim() === '*';
  if (!domWild && !dowWild) {
    return domSet.has(p.dom) || dowSet.has(p.dow);
  }
  return domSet.has(p.dom) && dowSet.has(p.dow);
}

export function shouldRunAutoBackup(config: BackupScheduleConfig, nowMs: number): boolean {
  if (!config.enabled) return false;
  const nowVn = toVnParts(nowMs);

  let lastMs: number | null = null;
  let lastVn: ReturnType<typeof toVnParts> | null = null;
  if (config.lastRunAt) {
    const parsed = Date.parse(config.lastRunAt);
    if (!Number.isNaN(parsed)) {
      lastMs = parsed;
      lastVn = toVnParts(parsed);
      if (lastVn.minuteKey === nowVn.minuteKey) {
        return false;
      }
    }
  }

  const interval = Math.max(1, Math.round(Number(config.interval) || 1));
  const { hour: targetHour, minute: targetMinute } = parseTimeHm(config.timeHm);

  switch (config.mode) {
    case 'every_minute': {
      if (lastMs === null) return true;
      return nowMs - lastMs >= interval * 60_000 - 10_000;
    }
    case 'hourly': {
      if (lastMs === null) {
        return nowVn.minute === targetMinute;
      }
      return nowMs - lastMs >= interval * 3_600_000 - 15_000 && nowVn.minute === targetMinute;
    }
    case 'daily': {
      if (lastVn && lastVn.dateKey === nowVn.dateKey) return false;
      const nowTotal = nowVn.hour * 60 + nowVn.minute;
      const targetTotal = targetHour * 60 + targetMinute;
      return nowTotal >= targetTotal;
    }
    case 'weekly': {
      if (lastVn && lastVn.dateKey === nowVn.dateKey) return false;
      const targetDow = Math.max(0, Math.min(6, Math.round(Number(config.dayOfWeek) || 0)));
      if (nowVn.dow !== targetDow) return false;
      return nowVn.hour * 60 + nowVn.minute >= targetHour * 60 + targetMinute;
    }
    case 'monthly': {
      if (lastVn && lastVn.dateKey === nowVn.dateKey) return false;
      const rawDom = Math.max(1, Math.min(31, Math.round(Number(config.dayOfMonth) || 1)));
      const effectiveDom = Math.min(rawDom, nowVn.lastDayOfMonth);
      if (nowVn.dom !== effectiveDom) return false;
      return nowVn.hour * 60 + nowVn.minute >= targetHour * 60 + targetMinute;
    }
    case 'cron': {
      return matchesCronExpression(config.cronExpr, nowMs);
    }
    default:
      return false;
  }
}

const DOW_LABELS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

export function describeBackupSchedule(config: Omit<BackupScheduleConfig, 'lastRunAt'>): string {
  if (!config.enabled) return 'Đang tắt sao lưu tự động';
  const interval = Math.max(1, Math.round(Number(config.interval) || 1));
  const { hour, minute } = parseTimeHm(config.timeHm);
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  switch (config.mode) {
    case 'every_minute':
      return interval === 1 ? 'Tự động sao lưu mỗi 1 phút' : `Tự động sao lưu mỗi ${interval} phút`;
    case 'hourly':
      return interval === 1
        ? `Tự động sao lưu mỗi giờ (phút :${String(minute).padStart(2, '0')})`
        : `Tự động sao lưu mỗi ${interval} giờ (phút :${String(minute).padStart(2, '0')})`;
    case 'daily':
      return `Hàng ngày lúc ${hhmm} (giờ VN)`;
    case 'weekly': {
      const dow = Math.max(0, Math.min(6, Math.round(Number(config.dayOfWeek) || 0)));
      return `Hàng tuần vào ${DOW_LABELS[dow]} lúc ${hhmm} (giờ VN)`;
    }
    case 'monthly': {
      const dom = Math.max(1, Math.min(31, Math.round(Number(config.dayOfMonth) || 1)));
      return `Hàng tháng vào ngày ${dom} lúc ${hhmm} (giờ VN)`;
    }
    case 'cron':
      return `Cron (${config.cronExpr.trim() || '0 2 * * *'}) theo giờ VN`;
    default:
      return 'Đang tắt';
  }
}

export interface BackupRetentionItem {
  key: string;
  lastModified: string;
}

export function selectBackupsToPrune(
  items: BackupRetentionItem[],
  options: {
    maxCount?: number;
    maxDays?: number;
    nowMs?: number;
  },
): string[] {
  const maxCount = Math.max(0, Math.round(Number(options.maxCount || 0) || 0));
  const maxDays = Math.max(0, Math.round(Number(options.maxDays || 0) || 0));
  if (items.length <= 1 || (maxCount === 0 && maxDays === 0)) return [];

  const nowMs = options.nowMs ?? Date.now();
  const maxAgeMs = maxDays > 0 ? maxDays * 86_400_000 : 0;

  const sorted = [...items].sort((a, b) => {
    const ta = Date.parse(a.lastModified || '');
    const tb = Date.parse(b.lastModified || '');
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      return tb - ta;
    }
    return String(b.lastModified || '').localeCompare(String(a.lastModified || ''));
  });

  const toDelete: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    // Always keep at least the single newest backup
    if (i === 0) continue;
    const item = sorted[i];
    const overCount = maxCount > 0 && i >= maxCount;
    let overAge = false;
    if (maxAgeMs > 0) {
      const ts = Date.parse(item.lastModified || '');
      if (Number.isFinite(ts) && nowMs - ts > maxAgeMs) {
        overAge = true;
      }
    }
    if (overCount || overAge) {
      toDelete.push(item.key);
    }
  }
  return toDelete;
}
