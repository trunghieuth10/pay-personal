import { describe, expect, it } from 'vitest';
import { matchesVietnameseSearch, normalizeVietnameseText } from '../src/shared/text-search';

describe('Vietnamese accent-insensitive search', () => {
  it('normalizes Vietnamese accents and đ/Đ properly', () => {
    expect(normalizeVietnameseText('Đám Cưới Nguyễn Văn Đức')).toBe('dam cuoi nguyen van duc');
    expect(normalizeVietnameseText('  Vàng   Nhẫn   9999 ')).toBe('vang nhan 9999');
    expect(normalizeVietnameseText(null)).toBe('');
  });

  it('matches multi-token queries regardless of accents or word order', () => {
    const fields = ['Nguyễn Văn Đức', 'Đám cưới chú Hùng', 'Mừng phong bì 500k'];
    expect(matchesVietnameseSearch(fields, 'duc cuoi')).toBe(true);
    expect(matchesVietnameseSearch(fields, 'Đức Hùng')).toBe(true);
    expect(matchesVietnameseSearch(fields, 'phong bi 500k')).toBe(true);
    expect(matchesVietnameseSearch(fields, 'dam tang')).toBe(false);
    expect(matchesVietnameseSearch(fields, '   ')).toBe(true);
  });
});
