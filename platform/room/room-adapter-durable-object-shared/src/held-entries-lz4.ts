import { assert } from '@platform/assert-shared/singleton';

const COMPRESSED_HELD_MAGIC = 0x7a;
const JSON_ARRAY_PREFIX = 0x5b;
const COMPRESS_MIN_BYTES = 2_048;
const MAX_DECOMPRESSED_BYTES = 512 * 1_024;
const HASH_BITS = 13;
const HASH_SIZE = 1 << HASH_BITS;
const HASH_MASK = HASH_SIZE - 1;
const MAX_OFFSET = 65_535;
const MIN_MATCH = 4;
const MAX_CHAIN_STEPS = 64;
const MAX_MATCH_SCAN = 512;
const SMALL_COUNT = 15;
const MAX_BYTE = 255;

type Match = { readonly length: number; readonly offset: number };

type SequenceSpan = {
  readonly anchor: number;
  readonly pos: number;
  readonly match: Match;
};

type DecodeStep =
  | { readonly kind: 'done'; readonly bytes: Uint8Array }
  | { readonly kind: 'more'; readonly next: number }
  | { readonly kind: 'invalid' };

function hash4(input: Uint8Array, pos: number): number {
  const b0 = input[pos] ?? 0;
  const b1 = input[pos + 1] ?? 0;
  const b2 = input[pos + 2] ?? 0;
  const b3 = input[pos + 3] ?? 0;
  return (
    ((((b0 << 16) ^ (b1 << 8) ^ b2) * 2_654_435_761 + b3) >>>
      (32 - HASH_BITS)) &
    HASH_MASK
  );
}

function writeExtraLength(out: number[], extra: number): void {
  let rem = extra;
  const maxSteps = Math.floor(extra / MAX_BYTE) + 1;
  for (let step = 0; step < maxSteps; step += 1) {
    if (rem >= MAX_BYTE) {
      out.push(MAX_BYTE);
      rem -= MAX_BYTE;
    } else {
      out.push(rem);
      return;
    }
  }
}

function readExtraLength(
  input: Uint8Array,
  start: number,
  maxAllowed: number
): { readonly total: number; readonly next: number } | null {
  let total = 0;
  let pos = start;
  const limit = input.length;
  for (let step = 0; pos < limit && step < limit; step += 1) {
    const byte = input[pos] ?? 0;
    pos += 1;
    total += byte;
    if (total > maxAllowed) return null;
    if (byte !== MAX_BYTE) return { total, next: pos };
  }
  return null;
}

function measureMatchLength(
  input: Uint8Array,
  cand: number,
  pos: number,
  bestLen: number
): number {
  if (input[cand + bestLen] !== input[pos + bestLen]) return 0;
  const scanCap = Math.min(input.length - pos, MAX_MATCH_SCAN);
  for (let len = 0; len < scanCap; len += 1) {
    if (input[cand + len] !== input[pos + len]) return len;
  }
  return scanCap;
}

function findBestMatch(
  input: Uint8Array,
  pos: number,
  head: Int32Array,
  prev: Int32Array
): Match {
  const h = hash4(input, pos);
  let cand = head[h] ?? -1;
  prev[pos] = cand;
  head[h] = pos;
  let bestLen = 0;
  let bestOff = 0;
  for (let step = 0; cand >= 0 && step < MAX_CHAIN_STEPS; step += 1) {
    const off = pos - cand;
    if (off > MAX_OFFSET) break;
    const len = measureMatchLength(input, cand, pos, bestLen);
    if (len >= MIN_MATCH && len > bestLen) {
      bestLen = len;
      bestOff = off;
      if (bestLen >= MAX_MATCH_SCAN) break;
    }
    cand = prev[cand] ?? -1;
  }
  return { length: bestLen, offset: bestOff };
}

function emitSequence(
  out: number[],
  input: Uint8Array,
  { anchor, pos, match }: SequenceSpan
): void {
  const litLen = pos - anchor;
  const matchExtra = match.length - MIN_MATCH;
  out.push(
    (Math.min(SMALL_COUNT, litLen) << 4) | Math.min(SMALL_COUNT, matchExtra)
  );
  if (litLen >= SMALL_COUNT) writeExtraLength(out, litLen - SMALL_COUNT);
  for (let k = anchor; k < pos; k += 1) out.push(input[k] ?? 0);
  out.push(match.offset & 0xff, (match.offset >> 8) & 0xff);
  if (matchExtra >= SMALL_COUNT)
    writeExtraLength(out, matchExtra - SMALL_COUNT);
}

function emitTrailingLiterals(
  out: number[],
  input: Uint8Array,
  anchor: number
): void {
  const litLen = input.length - anchor;
  out.push(Math.min(SMALL_COUNT, litLen) << 4);
  if (litLen >= SMALL_COUNT) writeExtraLength(out, litLen - SMALL_COUNT);
  for (let k = anchor; k < input.length; k += 1) out.push(input[k] ?? 0);
}

function toBoundedBytes(out: readonly number[], maxLength: number): Uint8Array {
  assert.inRange(
    out.length,
    0,
    maxLength,
    'held entry codec byte output within bound'
  );
  return Uint8Array.from(out);
}

function compressLz4Block(input: Uint8Array): Uint8Array {
  const n = input.length;
  const out: number[] = [COMPRESSED_HELD_MAGIC];
  const head = new Int32Array(HASH_SIZE).fill(-1);
  const prev = new Int32Array(n).fill(-1);
  let anchor = 0;
  let pos = 0;
  for (let guard = 0; pos + MIN_MATCH <= n && guard < n; guard += 1) {
    const match = findBestMatch(input, pos, head, prev);
    if (match.length >= MIN_MATCH) {
      emitSequence(out, input, { anchor, pos, match });
      const end = pos + match.length;
      for (let k = pos + 1; k < end && k + MIN_MATCH <= n; k += 1) {
        const hk = hash4(input, k);
        prev[k] = head[hk] ?? -1;
        head[hk] = k;
      }
      pos = end;
      anchor = end;
    } else {
      pos += 1;
    }
  }
  emitTrailingLiterals(out, input, anchor);
  return toBoundedBytes(out, n + Math.ceil(n / MAX_BYTE) + 16);
}

function copyMatch(out: number[], offset: number, length: number): boolean {
  if (
    offset <= 0 ||
    offset > out.length ||
    out.length + length > MAX_DECOMPRESSED_BYTES
  ) {
    return false;
  }
  let src = out.length - offset;
  for (let k = 0; k < length; k += 1) {
    out.push(out[src] ?? 0);
    src += 1;
  }
  return true;
}

function readTokenLength(
  input: Uint8Array,
  pos: number,
  nibble: number,
  maxAllowed: number
): { readonly length: number; readonly next: number } | null {
  if (nibble < SMALL_COUNT) return { length: nibble, next: pos };
  const extra = readExtraLength(input, pos, maxAllowed - nibble);
  return extra === null
    ? null
    : { length: nibble + extra.total, next: extra.next };
}

function copyLiterals(
  input: Uint8Array,
  start: number,
  nibble: number,
  out: number[]
): number | null {
  const lit = readTokenLength(
    input,
    start,
    nibble,
    MAX_DECOMPRESSED_BYTES - out.length
  );
  if (lit === null || lit.next + lit.length > input.length) return null;
  for (let k = 0; k < lit.length; k += 1) out.push(input[lit.next + k] ?? 0);
  return lit.next + lit.length;
}

function decodeSequence(
  input: Uint8Array,
  start: number,
  out: number[]
): DecodeStep {
  const token = input[start] ?? 0;
  const pos = copyLiterals(input, start + 1, token >> 4, out);
  if (pos === null) return { kind: 'invalid' };
  if (pos === input.length)
    return { kind: 'done', bytes: toBoundedBytes(out, MAX_DECOMPRESSED_BYTES) };
  if (pos + 2 > input.length) return { kind: 'invalid' };
  const offset = (input[pos] ?? 0) | ((input[pos + 1] ?? 0) << 8);
  const match = readTokenLength(
    input,
    pos + 2,
    token & 0x0f,
    MAX_DECOMPRESSED_BYTES - out.length - MIN_MATCH
  );
  if (match === null || !copyMatch(out, offset, match.length + MIN_MATCH))
    return { kind: 'invalid' };
  return { kind: 'more', next: match.next };
}

function decompressLz4Block(input: Uint8Array): Uint8Array | null {
  const out: number[] = [];
  const n = input.length;
  let pos = 1;
  for (let guard = 0; pos < n && guard < n; guard += 1) {
    const step = decodeSequence(input, pos, out);
    if (step.kind === 'done') return step.bytes;
    if (step.kind === 'invalid') return null;
    pos = step.next;
  }
  return pos === n ? toBoundedBytes(out, MAX_DECOMPRESSED_BYTES) : null;
}

export function compressHeldBytes(
  raw: Uint8Array,
  entryCount: number
): Uint8Array {
  assert.nonNegativeInteger(
    entryCount,
    'held entry count must be non-negative'
  );
  if (entryCount < 2 || raw.byteLength <= COMPRESS_MIN_BYTES) return raw;
  const compressed = compressLz4Block(raw);
  return compressed.byteLength < raw.byteLength ? compressed : raw;
}

export function decompressHeldBytes(bytes: Uint8Array): Uint8Array | null {
  if (bytes.byteLength === 0) return null;
  const magic = bytes[0];
  if (magic === JSON_ARRAY_PREFIX) return bytes;
  if (magic !== COMPRESSED_HELD_MAGIC) return null;
  return decompressLz4Block(bytes);
}
