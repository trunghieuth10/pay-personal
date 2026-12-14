import { describe, expect, it } from 'vitest';
import { gzipCompress, gzipDecompress, gzipDecompressText } from '../src/shared/backup-compression';

describe('Backup Gzip decompression bomb protection', () => {
  it('decompresses valid gzip payloads within maxOutputBytes', async () => {
    if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') {
      return;
    }
    const text = 'Pay Personal backup payload '.repeat(500);
    const gz = await gzipCompress(text);
    const out = await gzipDecompressText(gz, 64 * 1024);
    expect(out).toBe(text);
  });

  it('aborts and rejects gzip payloads exceeding maxOutputBytes', async () => {
    if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') {
      return;
    }
    // Highly compressible payload (~256 KB raw compresses to < 1 KB gzip)
    const bombPlain = '0'.repeat(256 * 1024);
    const bombGz = await gzipCompress(bombPlain);
    expect(bombGz.byteLength).toBeLessThan(2048);

    await expect(gzipDecompress(bombGz, 8 * 1024)).rejects.toThrow(/giới hạn an toàn/i);
  });
});
