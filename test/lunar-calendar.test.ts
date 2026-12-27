import { describe, expect, it } from 'vitest';
import {
  buildSolarMonthGrid,
  buildSolarYearOverview,
  computeNextEventOccurrence,
  getAuspiciousHours,
  getDayCalendarDetail,
  getLeapMonthForLunarYear,
  getYearCanChi,
  lunarToSolar,
  resolveEventOccurrencesInSolarYear,
  solarToLunar,
} from '../src/shared/lunar-calendar';

describe('Vietnamese Lunar-Solar Calendar Engine (UTC+7)', () => {
  it('converts benchmark Tết dates accurately with Can Chi', () => {
    // 2024-02-10 = 1/1/2024 ÂL (Giáp Thìn)
    const tet2024 = solarToLunar(10, 2, 2024);
    expect(tet2024.day).toBe(1);
    expect(tet2024.month).toBe(1);
    expect(tet2024.year).toBe(2024);
    expect(tet2024.isLeap).toBe(false);
    expect(getYearCanChi(2024)).toBe('Giáp Thìn');

    const back2024 = lunarToSolar(1, 1, 2024, false);
    expect(back2024?.isoDate).toBe('2024-02-10');

    const detail2024 = getDayCalendarDetail('2024-02-10')!;
    expect(detail2024.yearCanChi).toBe('Giáp Thìn');
    expect(detail2024.dayCanChi).toBe('Giáp Thìn');
    expect(detail2024.holidays.some((h) => h.name.includes('Mùng 1 Tết'))).toBe(true);

    // 2026-02-17 = 1/1/2026 ÂL (Bính Ngọ)
    const tet2026 = solarToLunar(17, 2, 2026);
    expect(tet2026.day).toBe(1);
    expect(tet2026.month).toBe(1);
    expect(tet2026.year).toBe(2026);
    expect(getYearCanChi(2026)).toBe('Bính Ngọ');
    expect(lunarToSolar(1, 1, 2026, false)?.isoDate).toBe('2026-02-17');
  });

  it('distinguishes regular vs leap months accurately in 2023 (nhuận 2) and 2025 (nhuận 6)', () => {
    expect(getLeapMonthForLunarYear(2023)).toBe(2);
    expect(getLeapMonthForLunarYear(2025)).toBe(6);
    expect(getLeapMonthForLunarYear(2026)).toBeNull();

    const reg2_2023 = lunarToSolar(1, 2, 2023, false)!;
    const leap2_2023 = lunarToSolar(1, 2, 2023, true)!;
    expect(reg2_2023.isoDate).not.toBe(leap2_2023.isoDate);
    expect(solarToLunar(reg2_2023.day, reg2_2023.month, reg2_2023.year).isLeap).toBe(false);
    expect(solarToLunar(leap2_2023.day, leap2_2023.month, leap2_2023.year).isLeap).toBe(true);

    const reg6_2025 = lunarToSolar(15, 6, 2025, false)!;
    const leap6_2025 = lunarToSolar(15, 6, 2025, true)!;
    expect(reg6_2025.isoDate).not.toBe(leap6_2025.isoDate);
    expect(solarToLunar(leap6_2025.day, leap6_2025.month, leap6_2025.year)).toMatchObject({
      day: 15,
      month: 6,
      year: 2025,
      isLeap: true,
    });
  });

  it('safely clamps day 30 in a 29-day tháng Chạp and clamps leap-month events in non-matching leap years', () => {
    // 2024 lunar tháng Chạp (month 12 of lunar year 2024) has 29 days (2025-01-28 is 29/12/2024 ÂL)
    const occ2025 = computeNextEventOccurrence(
      {
        calendar_type: 'lunar',
        recurrence: 'yearly_lunar',
        solar_date: null,
        lunar_day: 30,
        lunar_month: 12,
        lunar_year: 2020,
        lunar_is_leap: false,
      },
      '2025-01-01',
    )!;
    expect(occ2025.next_solar_date).toBe('2025-01-28');
    expect(occ2025.next_lunar.day).toBe(29);
    expect(occ2025.clamped_from_30).toBe(true);

    // Leap month 7 evaluated in 2025 (which has leap month 6, NOT 7) should clamp to regular month 7
    const leap7In2025 = resolveEventOccurrencesInSolarYear(
      {
        calendar_type: 'lunar',
        recurrence: 'yearly_lunar',
        solar_date: null,
        lunar_day: 15,
        lunar_month: 7,
        lunar_year: 2020,
        lunar_is_leap: true,
      },
      2025,
    );
    expect(leap7In2025).toHaveLength(1);
    expect(leap7In2025[0].clampedFromLeap).toBe(true);
    expect(leap7In2025[0].lunar.month).toBe(7);
    expect(leap7In2025[0].lunar.isLeap).toBe(false);
  });

  it('builds 6 sorted auspicious hours, 42-cell month grids, 12-month year overviews, and Feb 29 recurrence', () => {
    const detail = getDayCalendarDetail('2026-02-17')!;
    const hours = getAuspiciousHours(detail.jd);
    expect(hours).toHaveLength(6);
    for (let i = 1; i < hours.length; i += 1) {
      expect(hours[i].chiIndex).toBeGreaterThan(hours[i - 1].chiIndex);
    }

    expect(buildSolarMonthGrid(2026, 2, '2026-02-17')).toHaveLength(42);
    const yearOv = buildSolarYearOverview(2025);
    expect(yearOv.months).toHaveLength(12);
    expect(yearOv.lunarYearsInSolarYear.some((ly) => ly.lunarYear === 2025 && ly.leapMonth === 6)).toBe(true);

    // Feb 29 clamped to Feb 28 in non-leap year 2026
    const febOcc = resolveEventOccurrencesInSolarYear(
      {
        calendar_type: 'solar',
        recurrence: 'yearly_solar',
        solar_date: '2024-02-29',
        lunar_day: null,
        lunar_month: null,
        lunar_year: null,
      },
      2026,
    );
    expect(febOcc).toHaveLength(1);
    expect(febOcc[0].solarDate).toBe('2026-02-28');
    expect(febOcc[0].clampedFromFeb29).toBe(true);

    // Monthly lunar event produces 12 occurrences in a solar year
    const monthly = resolveEventOccurrencesInSolarYear(
      {
        calendar_type: 'lunar',
        recurrence: 'monthly_lunar',
        solar_date: null,
        lunar_day: 1,
        lunar_month: 1,
        lunar_year: 2026,
      },
      2026,
    );
    expect(monthly.length).toBeGreaterThanOrEqual(12);
  });
});
