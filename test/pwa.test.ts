import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/env';
import { createMemoryD1 } from './helpers/d1-sqlite';

const ROOT_DIR = path.resolve(__dirname, '..');

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

describe('Finmark PWA Optimization', () => {
  it('ships valid manifest.webmanifest, icons (including maskable & apple-touch-icon), and _headers', () => {
    const manifestPath = path.join(ROOT_DIR, 'public/manifest.webmanifest');
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
      shortcuts: Array<{ name: string; url: string }>;
    };

    expect(manifest.short_name).toBe('Finmark');
    expect(manifest.start_url).toBe('/#dashboard');
    expect(manifest.display).toBe('standalone');
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(4);

    const purposes = manifest.icons.map((i) => `${i.sizes}:${i.purpose || 'any'}`);
    expect(purposes).toContain('192x192:any');
    expect(purposes).toContain('512x512:any');
    expect(purposes).toContain('512x512:maskable');

    expect(readPngDimensions(path.join(ROOT_DIR, 'public/icons/icon-192.png'))).toEqual({ width: 192, height: 192 });
    expect(readPngDimensions(path.join(ROOT_DIR, 'public/icons/icon-512.png'))).toEqual({ width: 512, height: 512 });
    expect(readPngDimensions(path.join(ROOT_DIR, 'public/icons/icon-maskable-512.png'))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions(path.join(ROOT_DIR, 'public/icons/apple-touch-icon.png'))).toEqual({
      width: 180,
      height: 180,
    });
    expect(fs.existsSync(path.join(ROOT_DIR, 'public/icons/icon.svg'))).toBe(true);

    const headersText = fs.readFileSync(path.join(ROOT_DIR, 'public/_headers'), 'utf8');
    expect(headersText).toContain('/sw.js');
    expect(headersText).toContain('Service-Worker-Allowed: /');
    expect(headersText).toContain('Cache-Control: public, max-age=31536000, immutable');
  });

  it('never caches authenticated API, MCP, or payment checkout paths in public/sw.js', () => {
    const swText = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    for (const prefix of ['/api/', '/userapi/', '/mcp', '/cdn-cgi/', '/pay/']) {
      expect(swText).toContain(prefix);
    }
    expect(swText).toContain("request.mode === 'navigate'");
  });

  it('serves /sw.js with no-store headers, /manifest.webmanifest MIME type, and PWA CSP directives', async () => {
    const env: Env = {
      DB: createMemoryD1(),
      ASSETS: {
        fetch: async (req: Request) => {
          const pathname = new URL(req.url).pathname;
          return new Response(`asset:${pathname}`, {
            status: 200,
            headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
          });
        },
      } as unknown as Fetcher,
    };

    const swRes = await worker.fetch(new Request('https://pay.example.com/sw.js'), env);
    expect(swRes.status).toBe(200);
    expect(swRes.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');
    expect(swRes.headers.get('service-worker-allowed')).toBe('/');
    const csp = swRes.headers.get('content-security-policy') || '';
    expect(csp).toContain("manifest-src 'self'");
    expect(csp).toContain("worker-src 'self'");

    const manifestRes = await worker.fetch(new Request('https://pay.example.com/manifest.webmanifest'), env);
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get('content-type')).toContain('application/manifest+json');
  });

  it('never serves 200 text/html SPA fallback for missing /assets/* chunks and disables caching on HTML & boot-guard.js', async () => {
    expect(fs.existsSync(path.join(ROOT_DIR, 'public/boot-guard.js'))).toBe(true);
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    expect(indexHtml).toContain('src="/boot-guard.js"');

    const env: Env = {
      DB: createMemoryD1(),
      ASSETS: {
        fetch: async (req: Request) => {
          const pathname = new URL(req.url).pathname;
          if (pathname.startsWith('/assets/missing-') || pathname === '/' || pathname === '/index.html') {
            return new Response('<!doctype html><html></html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            });
          }
          return new Response('// boot guard', {
            status: 200,
            headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
          });
        },
      } as unknown as Fetcher,
    };

    const missingAssetRes = await worker.fetch(new Request('https://pay.example.com/assets/missing-oldhash.js'), env);
    expect(missingAssetRes.status).toBe(404);
    expect(missingAssetRes.headers.get('content-type')).toContain('text/plain');
    expect(missingAssetRes.headers.get('cache-control')).toBe('no-store');

    const rootRes = await worker.fetch(new Request('https://pay.example.com/'), env);
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');

    const guardRes = await worker.fetch(new Request('https://pay.example.com/boot-guard.js'), env);
    expect(guardRes.status).toBe(200);
    expect(guardRes.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');
  });
});
