/**
 * Vietnamese Lunar-Solar Astronomical Calendar Engine (UTC+7).
 * Based on Ho Ngoc Duc's adaptation of Jean Meeus astronomical algorithms.
 * Zero external dependencies; safe for Cloudflare Workers and browsers.
 */

export const VN_TIMEZONE = 7;

export const CAN_NAMES = [
  'Giáp',
  'Ất',
  'Bính',
  'Đinh',
  'Mậu',
  'Kỷ',
  'Canh',
  'Tân',
  'Nhâm',
  'Quý',
] as const;

export const CHI_NAMES = [
  'Tý',
  'Sửu',
  'Dần',
  'Mão',
  'Thìn',
  'Tỵ',
  'Ngọ',
  'Mùi',
  'Thân',
  'Dậu',
  'Tuất',
  'Hợi',
] as const;

export const ZODIAC_ANIMALS = [
  'Chuột',
  'Trâu',
  'Hổ',
  'Mèo',
  'Rồng',
  'Rắn',
  'Ngựa',
  'Dê',
  'Khỉ',
  'Gà',
  'Chó',
  'Lợn',
] as const;

export const WEEKDAY_NAMES_VI = [
  'Chủ nhật',
  'Thứ hai',
  'Thứ ba',
  'Thứ tư',
  'Thứ năm',
  'Thứ sáu',
  'Thứ bảy',
] as const;

export const WEEKDAY_SHORT_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

export const SOLAR_TERM_NAMES_VI = [
  'Xuân phân',
  'Thanh minh',
  'Cốc vũ',
  'Lập hạ',
  'Tiểu mãn',
  'Mang chủng',
  'Hạ chí',
  'Tiểu thử',
  'Đại thử',
  'Lập thu',
  'Xử thử',
  'Bạch lộ',
  'Thu phân',
  'Hàn lộ',
  'Sương giáng',
  'Lập đông',
  'Tiểu tuyết',
  'Đại tuyết',
  'Đông chí',
  'Tiểu hàn',
  'Đại hàn',
  'Lập xuân',
  'Vũ thủy',
  'Kinh trập',
] as const;

export const HOANG_DAO_STARS = [
  { name: 'Thanh Long', auspicious: true },
  { name: 'Minh Đường', auspicious: true },
  { name: 'Thiên Hình', auspicious: false },
  { name: 'Chu Tước', auspicious: false },
  { name: 'Kim Quỹ', auspicious: true },
  { name: 'Thiên Đức', auspicious: true },
  { name: 'Bạch Hổ', auspicious: false },
  { name: 'Ngọc Đường', auspicious: true },
  { name: 'Thiên Lao', auspicious: false },
  { name: 'Huyền Vũ', auspicious: false },
  { name: 'Tư Mệnh', auspicious: true },
  { name: 'Câu Trận', auspicious: false },
] as const;

export const HOUR_RANGES = [
  '23:00–01:00',
  '01:00–03:00',
  '03:00–05:00',
  '05:00–07:00',
  '07:00–09:00',
  '09:00–11:00',
  '11:00–13:00',
  '13:00–15:00',
  '15:00–17:00',
  '17:00–19:00',
  '19:00–21:00',
  '21:00–23:00',
] as const;

export interface LunarDate {
  day: number;
  month: number;
  year: number;
  isLeap: boolean;
  jd: number;
  monthDays: number;
}

export interface SolarDateResult {
  day: number;
  month: number;
  year: number;
  jd: number;
  isoDate: string;
}

export interface HolidayItem {
  name: string;
  calendar: 'lunar' | 'solar';
  isMajor: boolean;
  note?: string;
}

export interface AuspiciousHourItem {
  chiIndex: number;
  chi: string;
  canChi: string;
  timeRange: string;
  starName: string;
}

export type AuspiciousDayStatus = 'hoang_dao' | 'hac_dao' | 'binh_thuong';

export interface DayCalendarDetail {
  isoDate: string;
  solarDay: number;
  solarMonth: number;
  solarYear: number;
  weekdayIndex: number; // 0 = Sunday .. 6 = Saturday
  weekdayName: string;
  jd: number;
  lunar: LunarDate;
  yearCanChi: string;
  zodiacAnimal: string;
  monthCanChi: string;
  dayCanChi: string;
  firstHourCanChi: string;
  solarTermIndex: number;
  solarTermName: string;
  isSolarTermStart: boolean;
  auspiciousStatus: AuspiciousDayStatus;
  auspiciousLabel: string;
  auspiciousStarName: string;
  auspiciousHours: AuspiciousHourItem[];
  holidays: HolidayItem[];
}

export interface MonthGridCell {
  isoDate: string;
  solarDay: number;
  solarMonth: number;
  solarYear: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  weekdayIndex: number;
  lunar: LunarDate;
  lunarShortLabel: string;
  isLunarFirst: boolean;
  isLunarFullMoon: boolean;
  auspiciousStatus: AuspiciousDayStatus;
  holidays: HolidayItem[];
}

export interface YearMonthOverview {
  solarMonth: number;
  solarYear: number;
  daysInMonth: number;
  firstWeekdayMondayIndex: number; // 0 = Monday .. 6 = Sunday
  lunarSpanLabel: string;
  hasLeapLunarMonth: boolean;
  holidayCount: number;
  cells: Array<{
    isoDate: string;
    solarDay: number;
    lunarDay: number;
    lunarMonth: number;
    lunarIsLeap: boolean;
    isLunarFirst: boolean;
    isLunarFullMoon: boolean;
    hasMajorHoliday: boolean;
    weekdayIndex: number;
  }>;
}

export interface SolarYearOverview {
  solarYear: number;
  primaryLunarYear: number;
  primaryLunarCanChi: string;
  primaryZodiacAnimal: string;
  lunarYearsInSolarYear: Array<{
    lunarYear: number;
    canChi: string;
    zodiacAnimal: string;
    leapMonth: number | null;
    tetSolarDate: string;
  }>;
  months: YearMonthOverview[];
}

export interface RecurrenceEventInput {
  calendar_type: 'solar' | 'lunar';
  recurrence: 'none' | 'yearly_lunar' | 'yearly_solar' | 'monthly_lunar';
  solar_date: string | null;
  lunar_day: number | null;
  lunar_month: number | null;
  lunar_year: number | null;
  lunar_is_leap?: boolean;
}

export interface EventOccurrenceResult {
  next_solar_date: string;
  next_lunar: LunarDate;
  days_until: number;
  years_elapsed: number | null;
  clamped_from_30?: boolean;
  clamped_from_leap?: boolean;
  clamped_from_feb29?: boolean;
}

function INT(d: number): number {
  return Math.floor(d);
}

export function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, '0');
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  const maxDay = getDaysInSolarMonth(year, month);
  if (!Number.isInteger(day) || day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function isSolarLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInSolarMonth(year: number, month: number): number {
  if (month === 2) return isSolarLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

export function getTodayVnIso(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + VN_TIMEZONE * 3600_000);
  return shifted.toISOString().slice(0, 10);
}

export function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = INT((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd =
    dd +
    INT((153 * m + 2) / 5) +
    365 * y +
    INT(y / 4) -
    INT(y / 100) +
    INT(y / 400) -
    32045;
  if (jd < 2299161) {
    jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
  }
  return jd;
}

export function jdToDate(jd: number): [number, number, number] {
  let a: number;
  let b: number;
  let c: number;
  if (jd > 2299160) {
    a = jd + 32044;
    b = INT((4 * a + 3) / 146097);
    c = a - INT((b * 146097) / 4);
  } else {
    b = 0;
    c = jd + 32082;
  }
  const d = INT((4 * c + 3) / 1461);
  const e = c - INT((1461 * d) / 4);
  const m = INT((5 * e + 2) / 153);
  const day = e - INT((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * INT(m / 10);
  const year = b * 100 + d - 4800 + INT(m / 10);
  return [day, month, year];
}

export function getNewMoonDay(k: number, timeZone: number = VN_TIMEZONE): number {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = Math.PI / 180;
  let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 -= 0.4068 * Math.sin(Mpr * dr) - 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 -= 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 += 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 -= 0.0074 * Math.sin(dr * (M - Mpr)) - 0.0004 * Math.sin(dr * (2 * F + M));
  C1 -= 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 += 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  let deltat: number;
  if (T < -11) {
    deltat = 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3;
  } else {
    deltat = -0.000278 + 0.000265 * T + 0.000262 * T2;
  }
  const JdNew = Jd1 + C1 - deltat;
  return INT(JdNew + 0.5 + timeZone / 24);
}

export function getSunLongitudeRad(jdn: number, timeZone: number = VN_TIMEZONE): number {
  const T = (jdn - 2451545.5 - timeZone / 24) / 36525;
  const T2 = T * T;
  const dr = Math.PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L -= Math.PI * 2 * INT(L / (Math.PI * 2));
  if (L < 0) L += Math.PI * 2;
  return L;
}

export function getSunLongitudeSector12(dayNumber: number, timeZone: number = VN_TIMEZONE): number {
  return INT((getSunLongitudeRad(dayNumber, timeZone) / Math.PI) * 6);
}

export function getSolarTerm24(dayNumber: number, timeZone: number = VN_TIMEZONE): number {
  const idx = INT((getSunLongitudeRad(dayNumber, timeZone) / Math.PI) * 12);
  return ((idx % 24) + 24) % 24;
}

export function getLunarMonth11(yy: number, timeZone: number = VN_TIMEZONE): number {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = INT(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  const sunLong = getSunLongitudeSector12(nm, timeZone);
  if (sunLong >= 9) {
    nm = getNewMoonDay(k - 1, timeZone);
  }
  return nm;
}

export function getLeapMonthOffset(a11: number, timeZone: number = VN_TIMEZONE): number {
  const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitudeSector12(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i += 1;
    arc = getSunLongitudeSector12(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}

export function getLeapMonthForLunarYear(lunarYear: number, timeZone: number = VN_TIMEZONE): number | null {
  // Check month 11 of (lunarYear - 1) to month 11 of lunarYear for leap month belonging to lunarYear
  const a11Prev = getLunarMonth11(lunarYear - 1, timeZone);
  const b11 = getLunarMonth11(lunarYear, timeZone);
  if (b11 - a11Prev > 365) {
    const leapOff = getLeapMonthOffset(a11Prev, timeZone);
    // Months offset relative to month 11: off 1 = m12(prev), off 2 = m1, off 3 = m2...
    const leapMonth = leapOff >= 3 ? leapOff - 2 : 10 + leapOff;
    if (leapMonth >= 1 && leapMonth <= 10) return leapMonth;
  }
  const b11Next = getLunarMonth11(lunarYear + 1, timeZone);
  if (b11Next - b11 > 365) {
    const leapOff = getLeapMonthOffset(b11, timeZone);
    // Only leap months 11 or 12 belong to lunarYear
    if (leapOff === 1) return 11;
    if (leapOff === 2) return 12;
  }
  return null;
}

export function solarToLunar(
  dd: number,
  mm: number,
  yy: number,
  timeZone: number = VN_TIMEZONE,
): LunarDate {
  const dayNumber = jdFromDate(dd, mm, yy);
  const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = getNewMoonDay(k + 1, timeZone);
  let nextMonthStart: number;
  if (monthStart > dayNumber) {
    nextMonthStart = monthStart;
    monthStart = getNewMoonDay(k, timeZone);
  } else {
    nextMonthStart = getNewMoonDay(k + 2, timeZone);
  }
  const monthDays = nextMonthStart - monthStart;

  let a11 = getLunarMonth11(yy, timeZone);
  let b11 = a11;
  let lunarYear: number;
  if (a11 >= monthStart) {
    lunarYear = yy;
    a11 = getLunarMonth11(yy - 1, timeZone);
  } else {
    lunarYear = yy + 1;
    b11 = getLunarMonth11(yy + 1, timeZone);
  }

  const lunarDay = dayNumber - monthStart + 1;
  const diff = INT((monthStart - a11) / 29);
  let lunarLeap = false;
  let lunarMonth = diff + 11;
  if (b11 - a11 > 365) {
    const leapMonthDiff = getLeapMonthOffset(a11, timeZone);
    if (diff >= leapMonthDiff) {
      lunarMonth = diff + 10;
      if (diff === leapMonthDiff) {
        lunarLeap = true;
      }
    }
  }
  if (lunarMonth > 12) {
    lunarMonth -= 12;
  }
  if (lunarMonth >= 11 && diff < 4) {
    lunarYear -= 1;
  }

  return {
    day: lunarDay,
    month: lunarMonth,
    year: lunarYear,
    isLeap: lunarLeap,
    jd: dayNumber,
    monthDays,
  };
}

export function solarIsoToLunar(isoDate: string, timeZone: number = VN_TIMEZONE): LunarDate | null {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return null;
  return solarToLunar(parsed.day, parsed.month, parsed.year, timeZone);
}

export function getLunarMonthDays(
  lunarMonth: number,
  lunarYear: number,
  isLeap: boolean = false,
  timeZone: number = VN_TIMEZONE,
): number {
  const res = lunarToSolarInternal(1, lunarMonth, lunarYear, isLeap, timeZone, true);
  if (!res) return 29;
  return solarToLunar(res.day, res.month, res.year, timeZone).monthDays;
}

function lunarToSolarInternal(
  lunarDay: number,
  lunarMonth: number,
  lunarYear: number,
  lunarLeap: boolean,
  timeZone: number,
  clampDay: boolean,
): { day: number; month: number; year: number; jd: number; isoDate: string; clampedFrom30: boolean; clampedFromLeap: boolean } | null {
  if (lunarMonth < 1 || lunarMonth > 12 || lunarDay < 1 || lunarDay > 30) return null;
  if (lunarYear < 1899 || lunarYear > 2101) return null;

  let a11: number;
  let b11: number;
  if (lunarMonth < 11) {
    a11 = getLunarMonth11(lunarYear - 1, timeZone);
    b11 = getLunarMonth11(lunarYear, timeZone);
  } else {
    a11 = getLunarMonth11(lunarYear, timeZone);
    b11 = getLunarMonth11(lunarYear + 1, timeZone);
  }

  const k = INT(0.5 + (a11 - 2415021.076998695) / 29.530588853);
  let off = lunarMonth - 11;
  if (off < 0) off += 12;

  let clampedFromLeap = false;
  if (b11 - a11 > 365) {
    const leapOff = getLeapMonthOffset(a11, timeZone);
    let leapMonth = leapOff - 2;
    if (leapMonth <= 0) leapMonth += 12;
    let effectiveLeap = lunarLeap;
    if (lunarLeap && lunarMonth !== leapMonth) {
      if (!clampDay) return null;
      clampedFromLeap = true;
      effectiveLeap = false;
    }
    if (effectiveLeap || off >= leapOff) {
      off += 1;
    }
  } else if (lunarLeap) {
    if (!clampDay) return null;
    clampedFromLeap = true;
  }

  const monthStart = getNewMoonDay(k + off, timeZone);
  const nextMonthStart = getNewMoonDay(k + off + 1, timeZone);
  const monthDays = nextMonthStart - monthStart;

  let effectiveDay = lunarDay;
  let clampedFrom30 = false;
  if (effectiveDay > monthDays) {
    if (!clampDay) return null;
    effectiveDay = monthDays;
    clampedFrom30 = true;
  }

  const jd = monthStart + effectiveDay - 1;
  const [day, month, year] = jdToDate(jd);
  return {
    day,
    month,
    year,
    jd,
    isoDate: formatIsoDate(year, month, day),
    clampedFrom30,
    clampedFromLeap,
  };
}

export function lunarToSolar(
  lunarDay: number,
  lunarMonth: number,
  lunarYear: number,
  isLeap: boolean = false,
  options?: { timeZone?: number; clampDay?: boolean },
): SolarDateResult | null {
  const out = lunarToSolarInternal(
    lunarDay,
    lunarMonth,
    lunarYear,
    isLeap,
    options?.timeZone ?? VN_TIMEZONE,
    options?.clampDay ?? true,
  );
  if (!out) return null;
  return {
    day: out.day,
    month: out.month,
    year: out.year,
    jd: out.jd,
    isoDate: out.isoDate,
  };
}

export function getYearCanChi(lunarYear: number): string {
  const can = CAN_NAMES[((lunarYear + 6) % 10 + 10) % 10];
  const chi = CHI_NAMES[((lunarYear + 8) % 12 + 12) % 12];
  return `${can} ${chi}`;
}

export function getZodiacAnimal(lunarYear: number): string {
  return ZODIAC_ANIMALS[((lunarYear + 8) % 12 + 12) % 12];
}

export function getMonthCanChi(lunarMonth: number, lunarYear: number): string {
  const can = CAN_NAMES[((lunarYear * 12 + lunarMonth + 3) % 10 + 10) % 10];
  const chi = CHI_NAMES[((lunarMonth + 1) % 12 + 12) % 12];
  return `${can} ${chi}`;
}

export function getDayCanChi(jd: number): string {
  const can = CAN_NAMES[((jd + 9) % 10 + 10) % 10];
  const chi = CHI_NAMES[((jd + 1) % 12 + 12) % 12];
  return `${can} ${chi}`;
}

export function getFirstHourCanChi(jd: number): string {
  const dayCanIdx = ((jd + 9) % 10 + 10) % 10;
  const hourCanIdx = (dayCanIdx % 5) * 2;
  return `${CAN_NAMES[hourCanIdx]} Tý`;
}

export function getAuspiciousHours(jd: number): AuspiciousHourItem[] {
  const dayCanIdx = ((jd + 9) % 10 + 10) % 10;
  const dayChiIdx = ((jd + 1) % 12 + 12) % 12;
  const startChi = (dayChiIdx % 6) * 2;
  const firstHourCanIdx = (dayCanIdx % 5) * 2;
  const result: AuspiciousHourItem[] = [];
  for (let offset = 0; offset < 12; offset += 1) {
    const star = HOANG_DAO_STARS[offset];
    if (!star.auspicious) continue;
    const chiIndex = (startChi + offset) % 12;
    const canIndex = (firstHourCanIdx + chiIndex) % 10;
    result.push({
      chiIndex,
      chi: CHI_NAMES[chiIndex],
      canChi: `${CAN_NAMES[canIndex]} ${CHI_NAMES[chiIndex]}`,
      timeRange: HOUR_RANGES[chiIndex],
      starName: star.name,
    });
  }
  result.sort((a, b) => a.chiIndex - b.chiIndex);
  return result;
}

export function getAuspiciousDayStatus(
  lunarMonth: number,
  jd: number,
): { status: AuspiciousDayStatus; label: string; starName: string } {
  const dayChiIdx = ((jd + 1) % 12 + 12) % 12;
  const startChi = (((lunarMonth - 1) % 6) + 6) % 6 * 2;
  const starIdx = (dayChiIdx - startChi + 12) % 12;
  const star = HOANG_DAO_STARS[starIdx];
  if (star.auspicious) {
    return { status: 'hoang_dao', label: 'Ngày Hoàng Đạo', starName: star.name };
  }
  return { status: 'hac_dao', label: 'Ngày Hắc Đạo', starName: star.name };
}

export function getVietnameseHolidays(
  solarDay: number,
  solarMonth: number,
  lunarDay: number,
  lunarMonth: number,
  lunarIsLeap: boolean,
  lunarMonthDays: number,
): HolidayItem[] {
  const out: HolidayItem[] = [];

  if (!lunarIsLeap) {
    if (lunarMonth === 1 && lunarDay === 1) out.push({ name: 'Mùng 1 Tết Nguyên Đán', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 1 && lunarDay === 2) out.push({ name: 'Mùng 2 Tết Nguyên Đán', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 1 && lunarDay === 3) out.push({ name: 'Mùng 3 Tết Nguyên Đán', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 1 && lunarDay === 10) out.push({ name: 'Ngày Vía Thần Tài', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 1 && lunarDay === 15) out.push({ name: 'Tết Nguyên Tiêu (Rằm tháng Giêng)', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 3 && lunarDay === 3) out.push({ name: 'Tết Hàn Thực', calendar: 'lunar', isMajor: false });
    if (lunarMonth === 3 && lunarDay === 10) out.push({ name: 'Giỗ Tổ Hùng Vương', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 4 && lunarDay === 15) out.push({ name: 'Lễ Phật Đản', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 5 && lunarDay === 5) out.push({ name: 'Tết Đoan Ngọ', calendar: 'lunar', isMajor: false });
    if (lunarMonth === 7 && lunarDay === 15) out.push({ name: 'Lễ Vu Lan (Rằm tháng 7)', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 8 && lunarDay === 15) out.push({ name: 'Tết Trung Thu', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 12 && lunarDay === 23) out.push({ name: 'Ông Công Ông Táo', calendar: 'lunar', isMajor: true });
    if (lunarMonth === 12 && lunarDay === lunarMonthDays) out.push({ name: 'Tất Niên (Giao thừa)', calendar: 'lunar', isMajor: true });
  }

  if (lunarDay === 1 && !(lunarMonth === 1 && !lunarIsLeap)) {
    out.push({ name: lunarIsLeap ? 'Mùng 1 (tháng nhuận)' : 'Ngày Mùng 1 (Sóc)', calendar: 'lunar', isMajor: false });
  }
  if (lunarDay === 15 && !out.some((h) => h.calendar === 'lunar' && h.isMajor)) {
    out.push({ name: lunarIsLeap ? 'Rằm (tháng nhuận)' : 'Ngày Rằm (Vọng)', calendar: 'lunar', isMajor: false });
  }

  // Solar holidays
  const solarKey = `${solarDay}/${solarMonth}`;
  switch (solarKey) {
    case '1/1': out.push({ name: 'Tết Dương lịch', calendar: 'solar', isMajor: true }); break;
    case '14/2': out.push({ name: 'Lễ Tình nhân (Valentine)', calendar: 'solar', isMajor: false }); break;
    case '8/3': out.push({ name: 'Quốc tế Phụ nữ', calendar: 'solar', isMajor: false }); break;
    case '30/4': out.push({ name: 'Giải phóng miền Nam', calendar: 'solar', isMajor: true }); break;
    case '1/5': out.push({ name: 'Quốc tế Lao động', calendar: 'solar', isMajor: true }); break;
    case '1/6': out.push({ name: 'Quốc tế Thiếu nhi', calendar: 'solar', isMajor: false }); break;
    case '28/6': out.push({ name: 'Ngày Gia đình Việt Nam', calendar: 'solar', isMajor: false }); break;
    case '2/9': out.push({ name: 'Quốc khánh Việt Nam', calendar: 'solar', isMajor: true }); break;
    case '20/10': out.push({ name: 'Ngày Phụ nữ Việt Nam', calendar: 'solar', isMajor: false }); break;
    case '20/11': out.push({ name: 'Ngày Nhà giáo Việt Nam', calendar: 'solar', isMajor: false }); break;
    case '25/12': out.push({ name: 'Lễ Giáng sinh (Noel)', calendar: 'solar', isMajor: false }); break;
    default: break;
  }

  return out;
}

export function getWeekdayIndexFromJd(jd: number): number {
  // jd 0 is Monday; JS Date.getDay() 0 = Sunday .. 6 = Saturday
  return (jd + 1) % 7;
}

export function getDayCalendarDetail(isoDate: string): DayCalendarDetail | null {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return null;
  const lunar = solarToLunar(parsed.day, parsed.month, parsed.year, VN_TIMEZONE);
  const weekdayIndex = getWeekdayIndexFromJd(lunar.jd);
  const solarTermIndex = getSolarTerm24(lunar.jd + 1, VN_TIMEZONE);
  const prevTermIndex = getSolarTerm24(lunar.jd, VN_TIMEZONE);
  const ausp = getAuspiciousDayStatus(lunar.month, lunar.jd);
  return {
    isoDate: formatIsoDate(parsed.year, parsed.month, parsed.day),
    solarDay: parsed.day,
    solarMonth: parsed.month,
    solarYear: parsed.year,
    weekdayIndex,
    weekdayName: WEEKDAY_NAMES_VI[weekdayIndex],
    jd: lunar.jd,
    lunar,
    yearCanChi: getYearCanChi(lunar.year),
    zodiacAnimal: getZodiacAnimal(lunar.year),
    monthCanChi: getMonthCanChi(lunar.month, lunar.year),
    dayCanChi: getDayCanChi(lunar.jd),
    firstHourCanChi: getFirstHourCanChi(lunar.jd),
    solarTermIndex,
    solarTermName: SOLAR_TERM_NAMES_VI[solarTermIndex],
    isSolarTermStart: solarTermIndex !== prevTermIndex,
    auspiciousStatus: ausp.status,
    auspiciousLabel: ausp.label,
    auspiciousStarName: ausp.starName,
    auspiciousHours: getAuspiciousHours(lunar.jd),
    holidays: getVietnameseHolidays(
      parsed.day,
      parsed.month,
      lunar.day,
      lunar.month,
      lunar.isLeap,
      lunar.monthDays,
    ),
  };
}

export function buildSolarMonthGrid(
  year: number,
  month: number,
  todayIso: string = getTodayVnIso(),
): MonthGridCell[] {
  const firstJd = jdFromDate(1, month, year);
  const jsWeekday = getWeekdayIndexFromJd(firstJd); // 0 = Sun
  const mondayOffset = (jsWeekday + 6) % 7; // 0 = Mon .. 6 = Sun
  const startJd = firstJd - mondayOffset;
  const cells: MonthGridCell[] = [];

  for (let i = 0; i < 42; i += 1) {
    const jd = startJd + i;
    const [d, m, y] = jdToDate(jd);
    const lunar = solarToLunar(d, m, y, VN_TIMEZONE);
    const iso = formatIsoDate(y, m, d);
    const ausp = getAuspiciousDayStatus(lunar.month, jd);
    const lunarShortLabel =
      i === 0 || lunar.day === 1
        ? `${lunar.day}/${lunar.month}${lunar.isLeap ? 'N' : ''}`
        : String(lunar.day);
    cells.push({
      isoDate: iso,
      solarDay: d,
      solarMonth: m,
      solarYear: y,
      inCurrentMonth: m === month && y === year,
      isToday: iso === todayIso,
      weekdayIndex: getWeekdayIndexFromJd(jd),
      lunar,
      lunarShortLabel,
      isLunarFirst: lunar.day === 1,
      isLunarFullMoon: lunar.day === 15,
      auspiciousStatus: ausp.status,
      holidays: getVietnameseHolidays(d, m, lunar.day, lunar.month, lunar.isLeap, lunar.monthDays),
    });
  }

  return cells;
}

export function buildSolarYearOverview(solarYear: number): SolarYearOverview {
  const midYearLunar = solarToLunar(1, 7, solarYear, VN_TIMEZONE);
  const lunarYearSet = new Set<number>();
  const months: YearMonthOverview[] = [];

  for (let m = 1; m <= 12; m += 1) {
    const daysInMonth = getDaysInSolarMonth(solarYear, m);
    const firstJd = jdFromDate(1, m, solarYear);
    const firstWeekdayMondayIndex = (getWeekdayIndexFromJd(firstJd) + 6) % 7;
    const cells: YearMonthOverview['cells'] = [];
    let holidayCount = 0;
    let firstLunar: LunarDate | null = null;
    let lastLunar: LunarDate | null = null;
    let hasLeapLunarMonth = false;

    for (let d = 1; d <= daysInMonth; d += 1) {
      const lunar = solarToLunar(d, m, solarYear, VN_TIMEZONE);
      lunarYearSet.add(lunar.year);
      if (!firstLunar) firstLunar = lunar;
      lastLunar = lunar;
      if (lunar.isLeap) hasLeapLunarMonth = true;
      const holidays = getVietnameseHolidays(d, m, lunar.day, lunar.month, lunar.isLeap, lunar.monthDays);
      const hasMajorHoliday = holidays.some((h) => h.isMajor);
      if (hasMajorHoliday) holidayCount += 1;
      cells.push({
        isoDate: formatIsoDate(solarYear, m, d),
        solarDay: d,
        lunarDay: lunar.day,
        lunarMonth: lunar.month,
        lunarIsLeap: lunar.isLeap,
        isLunarFirst: lunar.day === 1,
        isLunarFullMoon: lunar.day === 15,
        hasMajorHoliday,
        weekdayIndex: getWeekdayIndexFromJd(lunar.jd),
      });
    }

    const lunarSpanLabel =
      firstLunar && lastLunar
        ? firstLunar.month === lastLunar.month && firstLunar.isLeap === lastLunar.isLeap
          ? `T${firstLunar.month}${firstLunar.isLeap ? ' nhuận' : ''} ÂL`
          : `T${firstLunar.month}${firstLunar.isLeap ? 'N' : ''}–T${lastLunar.month}${lastLunar.isLeap ? 'N' : ''} ÂL`
        : '';

    months.push({
      solarMonth: m,
      solarYear,
      daysInMonth,
      firstWeekdayMondayIndex,
      lunarSpanLabel,
      hasLeapLunarMonth,
      holidayCount,
      cells,
    });
  }

  const lunarYearsInSolarYear = Array.from(lunarYearSet)
    .sort((a, b) => a - b)
    .map((ly) => {
      const tet = lunarToSolar(1, 1, ly, false, { clampDay: true });
      return {
        lunarYear: ly,
        canChi: getYearCanChi(ly),
        zodiacAnimal: getZodiacAnimal(ly),
        leapMonth: getLeapMonthForLunarYear(ly, VN_TIMEZONE),
        tetSolarDate: tet?.isoDate || '',
      };
    });

  return {
    solarYear,
    primaryLunarYear: midYearLunar.year,
    primaryLunarCanChi: getYearCanChi(midYearLunar.year),
    primaryZodiacAnimal: getZodiacAnimal(midYearLunar.year),
    lunarYearsInSolarYear,
    months,
  };
}

export function formatLunarShort(lunar: Pick<LunarDate, 'day' | 'month' | 'isLeap' | 'year'>, includeYear = false): string {
  const base = `${lunar.day}/${lunar.month}${lunar.isLeap ? ' nhuận' : ''}`;
  return includeYear ? `${base}/${lunar.year} ÂL` : `${base} ÂL`;
}

export function formatSolarVi(isoDate: string): string {
  const p = parseIsoDate(isoDate);
  if (!p) return isoDate;
  return `${pad2(p.day)}/${pad2(p.month)}/${p.year}`;
}

export function resolveEventOccurrencesInSolarYear(
  event: RecurrenceEventInput,
  solarYear: number,
): Array<{
  solarDate: string;
  lunar: LunarDate;
  yearsElapsed: number | null;
  clampedFrom30: boolean;
  clampedFromLeap: boolean;
  clampedFromFeb29: boolean;
}> {
  const results: Array<{
    solarDate: string;
    lunar: LunarDate;
    yearsElapsed: number | null;
    clampedFrom30: boolean;
    clampedFromLeap: boolean;
    clampedFromFeb29: boolean;
  }> = [];

  const pushUnique = (item: {
    solarDate: string;
    lunar: LunarDate;
    yearsElapsed: number | null;
    clampedFrom30: boolean;
    clampedFromLeap: boolean;
    clampedFromFeb29: boolean;
  }) => {
    if (!results.some((x) => x.solarDate === item.solarDate)) {
      results.push(item);
    }
  };

  if (event.recurrence === 'none') {
    let targetSolar: string | null = event.solar_date;
    let clampedFrom30 = false;
    let clampedFromLeap = false;
    if (
      event.calendar_type === 'lunar' &&
      event.lunar_day &&
      event.lunar_month &&
      event.lunar_year
    ) {
      const conv = lunarToSolarInternal(
        event.lunar_day,
        event.lunar_month,
        event.lunar_year,
        Boolean(event.lunar_is_leap),
        VN_TIMEZONE,
        true,
      );
      if (conv) {
        targetSolar = conv.isoDate;
        clampedFrom30 = conv.clampedFrom30;
        clampedFromLeap = conv.clampedFromLeap;
      }
    }
    if (targetSolar) {
      const parsed = parseIsoDate(targetSolar);
      if (parsed && parsed.year === solarYear) {
        const lunar = solarToLunar(parsed.day, parsed.month, parsed.year, VN_TIMEZONE);
        pushUnique({
          solarDate: formatIsoDate(parsed.year, parsed.month, parsed.day),
          lunar,
          yearsElapsed: null,
          clampedFrom30,
          clampedFromLeap,
          clampedFromFeb29: false,
        });
      }
    }
    return results;
  }

  if (event.recurrence === 'yearly_solar') {
    const parsed = event.solar_date ? parseIsoDate(event.solar_date) : null;
    if (!parsed) return results;
    let day = parsed.day;
    let clampedFromFeb29 = false;
    if (parsed.month === 2 && parsed.day === 29 && !isSolarLeapYear(solarYear)) {
      day = 28;
      clampedFromFeb29 = true;
    }
    const iso = formatIsoDate(solarYear, parsed.month, day);
    const lunar = solarToLunar(day, parsed.month, solarYear, VN_TIMEZONE);
    pushUnique({
      solarDate: iso,
      lunar,
      yearsElapsed: solarYear >= parsed.year ? solarYear - parsed.year : null,
      clampedFrom30: false,
      clampedFromLeap: false,
      clampedFromFeb29,
    });
    return results;
  }

  if (event.recurrence === 'yearly_lunar') {
    const baseLunarDay = event.lunar_day;
    const baseLunarMonth = event.lunar_month;
    const baseLunarYear = event.lunar_year;
    if (!baseLunarDay || !baseLunarMonth) {
      // Fallback from solar_date if lunar fields missing
      const p = event.solar_date ? parseIsoDate(event.solar_date) : null;
      if (!p) return results;
      const l = solarToLunar(p.day, p.month, p.year, VN_TIMEZONE);
      return resolveEventOccurrencesInSolarYear(
        { ...event, lunar_day: l.day, lunar_month: l.month, lunar_year: l.year, lunar_is_leap: l.isLeap },
        solarYear,
      );
    }
    // Check adjacent lunar years because lunar months 11-12 can land in Jan-Feb of solarYear+1
    for (const ly of [solarYear - 1, solarYear, solarYear + 1]) {
      // Annual event recorded on a leap month falls back to regular month in non-leap years.
      // Regular-month annual events always trigger on the regular month even in leap years.
      const conv = lunarToSolarInternal(
        baseLunarDay,
        baseLunarMonth,
        ly,
        Boolean(event.lunar_is_leap),
        VN_TIMEZONE,
        true,
      );
      if (conv && conv.year === solarYear) {
        const lunar = solarToLunar(conv.day, conv.month, conv.year, VN_TIMEZONE);
        pushUnique({
          solarDate: conv.isoDate,
          lunar,
          yearsElapsed: baseLunarYear && ly >= baseLunarYear ? ly - baseLunarYear : null,
          clampedFrom30: conv.clampedFrom30,
          clampedFromLeap: conv.clampedFromLeap,
          clampedFromFeb29: false,
        });
      }
    }
    results.sort((a, b) => a.solarDate.localeCompare(b.solarDate));
    return results;
  }

  // monthly_lunar
  const baseLunarDay =
    event.lunar_day ||
    (event.solar_date ? solarIsoToLunar(event.solar_date)?.day : null) ||
    1;
  for (const ly of [solarYear - 1, solarYear]) {
    for (let lm = 1; lm <= 12; lm += 1) {
      const conv = lunarToSolarInternal(baseLunarDay, lm, ly, false, VN_TIMEZONE, true);
      if (conv && conv.year === solarYear) {
        const lunar = solarToLunar(conv.day, conv.month, conv.year, VN_TIMEZONE);
        pushUnique({
          solarDate: conv.isoDate,
          lunar,
          yearsElapsed: null,
          clampedFrom30: conv.clampedFrom30,
          clampedFromLeap: false,
          clampedFromFeb29: false,
        });
      }
    }
  }
  results.sort((a, b) => a.solarDate.localeCompare(b.solarDate));
  return results;
}

export function computeNextEventOccurrence(
  event: RecurrenceEventInput,
  refIsoDate: string = getTodayVnIso(),
): EventOccurrenceResult | null {
  const ref = parseIsoDate(refIsoDate);
  if (!ref) return null;
  const refJd = jdFromDate(ref.day, ref.month, ref.year);

  if (event.recurrence === 'none') {
    let targetSolar = event.solar_date;
    let clampedFrom30 = false;
    let clampedFromLeap = false;
    if (
      event.calendar_type === 'lunar' &&
      event.lunar_day &&
      event.lunar_month &&
      event.lunar_year
    ) {
      const conv = lunarToSolarInternal(
        event.lunar_day,
        event.lunar_month,
        event.lunar_year,
        Boolean(event.lunar_is_leap),
        VN_TIMEZONE,
        true,
      );
      if (conv) {
        targetSolar = conv.isoDate;
        clampedFrom30 = conv.clampedFrom30;
        clampedFromLeap = conv.clampedFromLeap;
      }
    }
    const p = targetSolar ? parseIsoDate(targetSolar) : null;
    if (!p) return null;
    const lunar = solarToLunar(p.day, p.month, p.year, VN_TIMEZONE);
    return {
      next_solar_date: formatIsoDate(p.year, p.month, p.day),
      next_lunar: lunar,
      days_until: lunar.jd - refJd,
      years_elapsed: null,
      clamped_from_30: clampedFrom30 || undefined,
      clamped_from_leap: clampedFromLeap || undefined,
    };
  }

  for (const sy of [ref.year, ref.year + 1, ref.year + 2]) {
    const occs = resolveEventOccurrencesInSolarYear(event, sy);
    const future = occs.find((o) => o.lunar.jd >= refJd);
    if (future) {
      return {
        next_solar_date: future.solarDate,
        next_lunar: future.lunar,
        days_until: future.lunar.jd - refJd,
        years_elapsed: future.yearsElapsed,
        clamped_from_30: future.clampedFrom30 || undefined,
        clamped_from_leap: future.clampedFromLeap || undefined,
        clamped_from_feb29: future.clampedFromFeb29 || undefined,
      };
    }
  }
  return null;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  if (!a || !b) return 0;
  return jdFromDate(b.day, b.month, b.year) - jdFromDate(a.day, a.month, a.year);
}
