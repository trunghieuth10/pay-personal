import { describe, expect, it } from 'vitest';
import { sanitizeStoredImageDataUrl } from '../src/worker/db';
import { mapSavingsBookRow } from '../src/worker/savings-db';
import { renderThemedErrorHtml } from '../src/worker/error-page';
import { isRequestHostAllowed } from '../src/shared/allowed-domains';
import { AI_PROMPT_DEFINITIONS, sanitizeAiPromptByKey } from '../src/shared/ai-prompts';

describe('Security regression tests for latest features', () => {
  it('sanitizeStoredImageDataUrl allows only bounded raster base64 images and blocks SVG/XSS', () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';
    const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

    expect(sanitizeStoredImageDataUrl(validPng)).toBe(validPng);
    expect(sanitizeStoredImageDataUrl(validJpeg)).toBe(validJpeg);
    expect(sanitizeStoredImageDataUrl(validWebp)).toBe(validWebp);

    // Block SVG XSS vectors and non-image schemes
    expect(
      sanitizeStoredImageDataUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'),
    ).toBeNull();
    expect(sanitizeStoredImageDataUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBeNull();
    expect(sanitizeStoredImageDataUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeStoredImageDataUrl('https://evil.example/a.png')).toBeNull();
    expect(sanitizeStoredImageDataUrl('data:image/png;base64,abc<script>')).toBeNull();

    // Reject oversized payloads instead of silently truncating corrupted base64
    const oversized = `data:image/jpeg;base64,${'A'.repeat(600000)}`;
    expect(sanitizeStoredImageDataUrl(oversized)).toBeNull();
  });

  it('enforces domain lock strictly when enabled', () => {
    expect(isRequestHostAllowed('pay.example.com', ['pay.example.com'], true)).toBe(true);
    expect(isRequestHostAllowed('evil.example.com', ['pay.example.com'], true)).toBe(false);
    expect(isRequestHostAllowed('pay.example.com.evil.com', ['pay.example.com'], true)).toBe(false);
    expect(isRequestHostAllowed('any.example.com', ['pay.example.com'], false)).toBe(true);
  });

  it('strips null bytes and enforces max lengths on all 6 AI prompts', () => {
    for (const def of AI_PROMPT_DEFINITIONS) {
      const dirty = `Prompt\u0000\u0007\r\nLine2`;
      const cleaned = sanitizeAiPromptByKey(def.key, dirty);
      expect(cleaned).toBe('Prompt\nLine2');
      expect(cleaned.includes('\u0000')).toBe(false);

      const huge = 'Z'.repeat(def.maxLen + 500);
      expect(sanitizeAiPromptByKey(def.key, huge).length).toBe(def.maxLen);
    }
  });

  it('escapes untrusted inputs in themed error pages and restricts home button to 404', () => {
    const html403 = renderThemedErrorHtml({
      status: 403,
      message: '"><svg onload=alert(1)>',
      path: '/admin?x=<script>',
      method: 'POST',
    });
    expect(html403).not.toContain('<svg onload');
    expect(html403).toContain('/admin?x=&lt;script&gt;');
    expect(html403).not.toContain('Về trang chủ');
  });

  it('mapSavingsBookRow preserves has_image flag without pulling image_data_url in list queries', () => {
    const listRow = mapSavingsBookRow({
      id: 7,
      bank_code: 'VIKKI',
      bank_name: 'Vikki',
      book_name: 'Sổ test',
      account_number: 'S001',
      principal: 10000000,
      interest_rate_pct: 6.5,
      term_months: 6,
      open_date: '2026-01-01',
      has_image: 1,
    });
    expect(listRow.has_image).toBe(true);
    expect(listRow.image_data_url).toBeNull();

    const detailRow = mapSavingsBookRow({
      id: 7,
      bank_code: 'VIKKI',
      bank_name: 'Vikki',
      book_name: 'Sổ test',
      account_number: 'S001',
      principal: 10000000,
      interest_rate_pct: 6.5,
      term_months: 6,
      open_date: '2026-01-01',
      image_data_url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    });
    expect(detailRow.has_image).toBe(true);
    expect(detailRow.image_data_url).toBe('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  });
});
