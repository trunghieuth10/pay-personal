import { describe, expect, it } from 'vitest';
import { parseCsvNumber, parseCsvTable } from '../src/shared/csv';

describe('csv parser helpers', () => {
  it('parses UTF-8 BOM, quoted commas, and formula-escaped strings', () => {
    const csv = '\uFEFFID,Thời gian,Ngân hàng,Loại,Số tiền (VND),Nội dung\r\n'
      + '12,2026-12-11T10:00:00+07:00,VCB,Thu (+),250000,"\'+Chuyển khoản, ăn trưa"\r\n'
      + '13,2026-12-11T11:00:00+07:00,TPB,Chi (-),120.000,"Mua ""cà phê"""\r\n';
    const parsed = parseCsvTable(csv);
    expect(parsed.normalizedHeaders).toEqual(['id', 'thoi gian', 'ngan hang', 'loai', 'so tien vnd', 'noi dung']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0][5]).toBe('+Chuyển khoản, ăn trưa');
    expect(parsed.rows[1][5]).toBe('Mua "cà phê"');
    expect(parseCsvNumber(parsed.rows[0][4])).toBe(250000);
    expect(parseCsvNumber(parsed.rows[1][4])).toBe(120000);
  });
});
