const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const MAX_GZIP_DECOMPRESSED_BYTES = 32 * 1024 * 1024; // 32 MB safety cap against gzip bombs

export function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function bytesToStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

export async function gzipCompress(input: string | Uint8Array): Promise<Uint8Array> {
  const raw = typeof input === 'string' ? encoder.encode(input) : input;
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Môi trường hiện tại chưa hỗ trợ nén Gzip (CompressionStream)');
  }
  const stream = bytesToStream(raw).pipeThrough(new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function gzipDecompress(
  bytes: Uint8Array,
  maxOutputBytes: number = MAX_GZIP_DECOMPRESSED_BYTES,
): Promise<Uint8Array> {
  if (!isGzipBytes(bytes)) {
    if (bytes.byteLength > maxOutputBytes) {
      throw new Error('Dữ liệu sao lưu vượt quá giới hạn dung lượng cho phép');
    }
    return bytes;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Môi trường hiện tại chưa hỗ trợ giải nén Gzip (DecompressionStream)');
  }
  const stream = bytesToStream(bytes).pipeThrough(
    new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>,
  );
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxOutputBytes) {
        await reader.cancel();
        throw new Error('Dữ liệu sau giải nén Gzip vượt quá giới hạn an toàn');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function gzipDecompressText(
  bytes: Uint8Array,
  maxOutputBytes: number = MAX_GZIP_DECOMPRESSED_BYTES,
): Promise<string> {
  const out = await gzipDecompress(bytes, maxOutputBytes);
  return decoder.decode(out);
}
