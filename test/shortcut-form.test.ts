import { describe, expect, it } from 'vitest';
import { parseShortcutForm } from '../src/worker/shortcut-form';

const sampleMsg =
  'Agribank: 20:59 26/11/2026 Tài khoản 1900123456789: +21,000VND. Nội dung giao dịch: DH1021 chuyển tiền. Số dư cuối: 76,056VND';

async function encodeMultipart(entries: Array<[string, string]>) {
  const form = new FormData();
  for (const [k, v] of entries) form.append(k, v);
  const req = new Request('https://example.invalid', { method: 'POST', body: form });
  return {
    raw: await req.text(),
    contentType: req.headers.get('content-type') || '',
  };
}

describe('iPhone Shortcuts multipart/form-data parser', () => {
  it('parses valid title + message multipart payload preserving literal + and UTF-8', async () => {
    const { raw, contentType } = await encodeMultipart([
      ['title', 'Iphone'],
      ['message', sampleMsg],
    ]);
    const parsed = await parseShortcutForm(raw, contentType);
    expect(parsed).toEqual({ title: 'Iphone', message: sampleMsg });
  });

  it('rejects duplicate, missing, or unexpected multipart fields', async () => {
    const dup = await encodeMultipart([
      ['title', 'Iphone'],
      ['message', sampleMsg],
      ['message', sampleMsg],
    ]);
    expect(await parseShortcutForm(dup.raw, dup.contentType)).toBeNull();

    const missing = await encodeMultipart([['title', 'Iphone']]);
    expect(await parseShortcutForm(missing.raw, missing.contentType)).toBeNull();

    const extra = await encodeMultipart([
      ['title', 'Iphone'],
      ['message', sampleMsg],
      ['other', 'bad'],
    ]);
    expect(await parseShortcutForm(extra.raw, extra.contentType)).toBeNull();
  });
});
