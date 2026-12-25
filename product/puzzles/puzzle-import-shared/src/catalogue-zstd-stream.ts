import { Decompress } from 'fzstd';

const BLOCK_BYTES = 128 * 1024;
const MAX_WINDOW = 64 * 1024 * 1024;
const MAGIC = 0xfd2fb528;

type Frame = {
  readonly decoder: Decompress;
  readonly checksumBytes: number;
  readonly size: number | undefined;
  decoded: number;
};

function invalid(): never {
  throw new Error('Invalid or truncated Zstandard catalogue.');
}

function frameHeader(bytes: Uint8Array) {
  if (bytes.length < 6) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (view.getUint32(0, true) !== MAGIC) return invalid();
  const flags = view.getUint8(4);
  const single = (flags & 32) !== 0;
  const sizeFlag = flags >>> 6;
  const sizeBytes = sizeFlag === 0 ? Number(single) : 2 ** sizeFlag;
  const dictionary = flags & 3;
  const start = (single ? 5 : 6) + (dictionary === 3 ? 4 : dictionary);
  const length = start + sizeBytes;
  if (bytes.length < length) return undefined;
  let size = sizeFlag === 1 ? 256 : 0;
  for (let i = 0; i < sizeBytes; i++)
    size += view.getUint8(start + i) * 256 ** i;
  const descriptor = view.getUint8(5);
  const base = 2 ** (10 + (descriptor >>> 3));
  const window = single ? size : base + (base / 8) * (descriptor & 7);
  if (window > MAX_WINDOW || !Number.isSafeInteger(size)) return invalid();
  return {
    length,
    size: sizeBytes === 0 ? undefined : size,
    checksumBytes: flags & 4,
  };
}

// fzstd pushes synchronously. Feeding an entire file slice can queue gigabytes
// of repeated blocks before the consumer gets its first opportunity to pause.
function block(
  bytes: Uint8Array,
  frame: Frame | undefined,
  output: Uint8Array[]
) {
  const header = frame ? undefined : frameHeader(bytes);
  if (!frame && !header) return undefined;
  const start = header?.length ?? 0;
  if (bytes.length < start + 3) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const flags = view.getUint8(start);
  const type = (flags >>> 1) & 3;
  const last = (flags & 1) !== 0;
  const size = (flags >>> 3) + view.getUint16(start + 1, true) * 32;
  if (type === 3 || size > BLOCK_BYTES) return invalid();
  const current = frame ?? {
    decoder: new Decompress((chunk) => {
      if (chunk.length) output.push(chunk);
    }),
    checksumBytes: header?.checksumBytes ?? 0,
    size: header?.size,
    decoded: 0,
  };
  const end =
    start + 3 + (type === 1 ? 1 : size) + (last ? current.checksumBytes : 0);
  if (bytes.length < end) return undefined;
  current.decoder.push(bytes.subarray(0, end), last);
  for (const chunk of output) current.decoded += chunk.length;
  if (last && current.size !== undefined && current.size !== current.decoded)
    return invalid();
  return { end, frame: last ? undefined : current };
}

export async function* zstdDecoded(input: ReadableStream<Uint8Array>) {
  let frame: Frame | undefined;
  let tail = new Uint8Array();
  const output: Uint8Array[] = [];
  for await (const chunk of input) {
    const bytes = new Uint8Array(tail.length + chunk.length);
    bytes.set(tail);
    bytes.set(chunk, tail.length);
    let offset = 0;
    // Every block consumes at least its three-byte header.
    for (let i = 0; i < bytes.length / 3 && offset < bytes.length; i++) {
      const next = block(bytes.subarray(offset), frame, output);
      if (!next) break;
      frame = next.frame;
      offset += next.end;
      yield* output;
      output.length = 0;
    }
    tail = bytes.slice(offset);
  }
  if (frame || tail.length) invalid();
}

export function isZstdFile(filename: string): boolean {
  return filename.toLowerCase().endsWith('.zst');
}
