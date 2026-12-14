import { describe, expect, it } from 'vitest';
import { renderThemedErrorHtml, resolveErrorPageInfo } from '../src/worker/error-page';

describe('error-page', () => {
  it('resolves known HTTP error statuses accurately', () => {
    expect(resolveErrorPageInfo(404)).toMatchObject({
      status: 404,
      title: 'Không tìm thấy trang',
    });
    expect(resolveErrorPageInfo(405)).toMatchObject({
      status: 405,
      title: 'Phương thức không được hỗ trợ',
    });
    expect(resolveErrorPageInfo(501)).toMatchObject({
      status: 501,
      title: 'Tính năng chưa được hỗ trợ',
    });
  });

  it('falls back cleanly for uncatalogued or invalid statuses', () => {
    expect(resolveErrorPageInfo(418).status).toBe(418);
    expect(resolveErrorPageInfo(599).status).toBe(599);
    expect(resolveErrorPageInfo(200).status).toBe(500);
    expect(resolveErrorPageInfo(NaN).status).toBe(500);
  });

  it('renders all 7 app themes and syncs pp_theme from localStorage', () => {
    const html = renderThemedErrorHtml({
      status: 405,
      path: '/api/demo',
      method: 'DELETE',
    });

    for (const theme of ['light', 'dark', 'lavender', 'sand', 'cake', 'vpbank', 'mbbank']) {
      expect(html).toContain(theme);
    }
    expect(html).toContain("localStorage.getItem('pp_theme')");
    expect(html).toContain("localStorage.setItem('pp_theme'");
    expect(html).toContain('HTTP 405');
    expect(html).toContain('DELETE');
    expect(html).toContain('/api/demo');
  });

  it('escapes HTML special characters in path, method, and custom message', () => {
    const html = renderThemedErrorHtml({
      status: 501,
      message: '<script>alert(1)</script>',
      path: '/bad?q="><img src=x onerror=alert(1)>',
      method: 'PROPFIND<x>',
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('PROPFIND&lt;X&gt;');
  });
});
