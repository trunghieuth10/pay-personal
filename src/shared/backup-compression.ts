const encoder = new TextEncoder();
const decoder = new TextDecoder();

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

export async function gzipDecompress(bytes: Uint8Array): Promise<Uint8Array> {
  if (!isGzipBytes(bytes)) return bytes;
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Môi trường hiện tại chưa hỗ trợ giải nén Gzip (DecompressionStream)');
  }
  const stream = bytesToStream(bytes).pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function gzipDecompressText(bytes: Uint8Array): Promise<string> {
  const out = await gzipDecompress(bytes);
  return decoder.decode(out);
}
