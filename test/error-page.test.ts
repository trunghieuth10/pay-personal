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

  it('renders all 7 app themes, defaults to light like main app, and omits app name', () => {
    const html405 = renderThemedErrorHtml({
      status: 405,
      path: '/api/demo',
      method: 'DELETE',
      appTitle: 'Cửa hàng ABC',
    });

    for (const theme of ['light', 'dark', 'lavender', 'sand', 'cake', 'vpbank', 'mbbank']) {
      expect(html405).toContain(theme);
    }
    expect(html405).toContain("localStorage.getItem('pp_theme')");
    expect(html405).not.toContain('Math.random()');
    expect(html405).toContain("t = 'light'");
    expect(html405).not.toContain('Cửa hàng ABC');
    expect(html405).not.toContain('Pay Personal');
    expect(html405).not.toContain('brand-bar');
    expect(html405).toContain('fonts.googleapis.com');
    expect(html405).not.toContain('Về trang chủ');
    expect(html405).toContain('HTTP 405');
    expect(html405).toContain('DELETE');
    expect(html405).toContain('/api/demo');

    const html404 = renderThemedErrorHtml({ status: 404, path: '/missing' });
    expect(html404).toContain('Về trang chủ');
    expect(html404).not.toContain('Pay Personal');

    const html500 = renderThemedErrorHtml({ status: 500, path: '/boom' });
    expect(html500).toContain('Về trang chủ');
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
