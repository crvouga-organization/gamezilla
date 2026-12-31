import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  readQuantizedClocksV1,
  writeQuantizedClocksV1,
} from '@product/chess-match-shared/clock-history-v1';
import {
  CHESS_HISTORY_FORMAT_VERSION,
  decodeChessHistory,
  encodeChessHistory,
  MAX_ENCODED_BYTES,
  MAX_FEN_BYTES,
  MAX_HISTORY_PLIES,
} from '@product/chess-match-shared/history-codec';
import {
  type BitReader,
  crc8,
  createBitReader,
  createBitWriter,
  decodePrefixIndex,
  encodePrefixIndex,
  writeVarint,
} from '@product/chess-match-shared/move-bit-stream';
import { DEFAULT_POSITION } from 'chess.js';
import fc from 'fast-check';

function frameWithCrc(body: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(body.length + 1);
  for (let index = 0; index < body.length; index++) {
    bytes[index] = body[index] ?? 0;
  }
  bytes[body.length] = crc8(bytes, body.length);
  return bytes;
}

function asciiBytes(text: string): number[] {
  return Array.from(text, (ch) => ch.charCodeAt(0));
}

function validSample(options: { readonly timed: boolean }): Uint8Array {
  const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'];
  const result = encodeChessHistory(
    options.timed
      ? {
          moves,
          remainingClocksMs: [null, 180_000, 178_000, 175_200, 177_500, 15_400],
        }
      : { moves }
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

test('truncated buffers at every prefix length fail cleanly', () => {
  const valid = validSample({ timed: true });
  for (let length = 0; length < valid.length; length++) {
    const decoded = decodeChessHistory(valid.slice(0, length));
    expect(decoded.ok).toBe(false);
    if (decoded.ok) continue;
    expect(['truncated-input', 'checksum-mismatch']).toContain(
      decoded.error.code
    );
  }
});

test.each([
  { label: 'untimed', timed: false },
  { label: 'timed sparse', timed: true },
])('every single-bit flip in %s frame is rejected', ({ timed }) => {
  const valid = validSample({ timed });
  for (let byteIndex = 0; byteIndex < valid.length; byteIndex++) {
    for (let bit = 0; bit < 8; bit++) {
      const flipped = valid.slice();
      flipped[byteIndex] = (flipped[byteIndex] ?? 0) ^ (1 << bit);
      const decoded = decodeChessHistory(flipped);
      expect(decoded.ok).toBe(false);
      if (decoded.ok) continue;
      const expected =
        byteIndex === 0 ? 'unsupported-version' : 'checksum-mismatch';
      expect(decoded.error.code).toBe(expected);
    }
  }
});

test('unknown version bytes are refused even with valid checksum', () => {
  for (const version of [0x00, 0x02, 0x7f, 0xff]) {
    const framed = frameWithCrc([version, 0x00, 0x00]);
    const decoded = decodeChessHistory(framed);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.error.code).toBe('unsupported-version');
  }
});

test('invalid header flags are refused', () => {
  for (const flags of [0x04, 0x08, 0x80, 0xff]) {
    const framed = frameWithCrc([CHESS_HISTORY_FORMAT_VERSION, flags, 0x00]);
    const decoded = decodeChessHistory(framed);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.error.code).toBe('invalid-flags');
  }
  const sparseWithoutNulls = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x06,
    0x01,
    0x00,
    0x80,
    0x00,
  ]);
  const decoded = decodeChessHistory(sparseWithoutNulls);
  expect(decoded.ok).toBe(false);
  if (!decoded.ok) expect(decoded.error.code).toBe('invalid-flags');
});

test('invalid varints and oversized or mismatched ply counts are refused', () => {
  const truncatedVarint = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x00,
    0x80,
  ]);
  const overlongVarint = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x00,
    0x81,
    0x80,
    0x80,
    0x80,
  ]);
  const nonCanonicalVarint = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x00,
    0x80,
    0x00,
  ]);
  for (const bad of [truncatedVarint, overlongVarint, nonCanonicalVarint]) {
    const decoded = decodeChessHistory(bad);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.error.code).toBe('invalid-varint');
  }
  const oversizedPly: number[] = [CHESS_HISTORY_FORMAT_VERSION, 0x00];
  writeVarint(oversizedPly, MAX_HISTORY_PLIES + 1);
  const oversizedDecoded = decodeChessHistory(frameWithCrc(oversizedPly));
  expect(oversizedDecoded.ok).toBe(false);
  if (!oversizedDecoded.ok)
    expect(oversizedDecoded.error.code).toBe('ply-count-out-of-range');
  const shortStream = frameWithCrc([CHESS_HISTORY_FORMAT_VERSION, 0x00, 0x05]);
  const shortDecoded = decodeChessHistory(shortStream);
  expect(shortDecoded.ok).toBe(false);
  if (!shortDecoded.ok)
    expect(shortDecoded.error.code).toBe('truncated-bitstream');
});

test('out-of-range move index, trailing bytes, and non-zero padding fail cleanly', () => {
  const outOfRangeMove = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x00,
    0x01,
    0xff,
    0xff,
  ]);
  const rangeDecoded = decodeChessHistory(outOfRangeMove);
  expect(rangeDecoded.ok).toBe(false);
  if (!rangeDecoded.ok)
    expect(rangeDecoded.error.code).toBe('move-index-out-of-range');
  const trailing = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x00,
    0x00,
    0xaa,
  ]);
  const trailingDecoded = decodeChessHistory(trailing);
  expect(trailingDecoded.ok).toBe(false);
  if (!trailingDecoded.ok)
    expect(trailingDecoded.error.code).toBe('trailing-bytes');
  const badMovePadding = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x00,
    0x01,
    0x01,
  ]);
  const padDecoded = decodeChessHistory(badMovePadding);
  expect(padDecoded.ok).toBe(false);
  if (!padDecoded.ok) expect(padDecoded.error.code).toBe('invalid-padding');
});

test('invalid custom FEN frames are refused', () => {
  const badFens = [
    '',
    'not-a-fen',
    DEFAULT_POSITION,
    '8/8/8/8/8/8/8/4kK2 w - - 0 1',
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2',
    'a'.repeat(MAX_FEN_BYTES + 1),
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 \x01',
  ];
  for (const fen of badFens) {
    const body: number[] = [CHESS_HISTORY_FORMAT_VERSION, 0x01];
    writeVarint(body, fen.length);
    for (const byte of asciiBytes(fen)) body.push(byte);
    body.push(0x00);
    const decoded = decodeChessHistory(frameWithCrc(body));
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.error.code).toBe('invalid-fen');
  }
});

test('oversized frames and out-of-range clocks fail cleanly', () => {
  const oversized = new Uint8Array(MAX_ENCODED_BYTES + 1);
  oversized[0] = CHESS_HISTORY_FORMAT_VERSION;
  const oversizedDecoded = decodeChessHistory(oversized);
  expect(oversizedDecoded.ok).toBe(false);
  if (!oversizedDecoded.ok)
    expect(oversizedDecoded.error.code).toBe('oversized-input');
  const badClockTick = frameWithCrc([
    CHESS_HISTORY_FORMAT_VERSION,
    0x02,
    0x01,
    0x00,
    0xff,
    0xf8,
  ]);
  const clockDecoded = decodeChessHistory(badClockTick);
  expect(clockDecoded.ok).toBe(false);
  if (!clockDecoded.ok)
    expect(clockDecoded.error.code).toBe('clock-out-of-range');
});

test('encode refuses invalid moves, FENs, ply counts, and clocks', () => {
  expect(encodeChessHistory({ moves: ['e2e5'] }).ok).toBe(false);
  expect(encodeChessHistory({ moves: ['E2E4'] }).ok).toBe(false);
  expect(
    encodeChessHistory({ moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4', 'a2a3'] }).ok
  ).toBe(false);
  expect(encodeChessHistory({ moves: [], startFen: 'invalid' }).ok).toBe(false);
  expect(
    encodeChessHistory({
      moves: Array.from({ length: MAX_HISTORY_PLIES + 1 }, () => 'e2e4'),
    }).ok
  ).toBe(false);
  expect(
    encodeChessHistory({ moves: ['e2e4'], remainingClocksMs: [] }).ok
  ).toBe(false);
  for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(
      encodeChessHistory({ moves: ['e2e4'], remainingClocksMs: [bad] }).ok
    ).toBe(false);
  }
});

test('arbitrary byte buffers never throw during decoding', () => {
  assertProperty(
    'arbitrary byte buffers never throw during decoding',
    fc.property(fc.uint8Array({ maxLength: 256 }), (bytes) => {
      const result = decodeChessHistory(bytes);
      expect(typeof result.ok).toBe('boolean');
    }),
    { numRuns: 300, seed: 99991 }
  );
});

function cappedBitReader(bytes: Uint8Array, maxBits: number): BitReader {
  const inner = createBitReader(bytes, 0, bytes.length);
  let used = 0;
  const readBit = (): 0 | 1 | null => {
    if (used >= maxBits) return null;
    used += 1;
    return inner.readBit();
  };
  return {
    readBit,
    readBits(bitCount) {
      let value = 0;
      for (let step = 0; step < bitCount; step++) {
        const bit = readBit();
        if (bit === null) return null;
        value = (value << 1) | bit;
      }
      return value;
    },
    consumeZeroPadding: () => inner.consumeZeroPadding(),
    bytePosition: () => inner.bytePosition(),
  };
}

test('bit-stream edge cases and guard errors behave cleanly', () => {
  const writer = createBitWriter();
  expect(writer.byteLength()).toBe(0);
  writer.writeBits(0, 0);
  expect(writer.byteLength()).toBe(0);
  writer.writeBits(1, 1);
  expect(writer.byteLength()).toBe(1);
  expect(createBitReader(new Uint8Array([0xff]), 0, 1).readBits(8)).toBe(0xff);
  expect(createBitReader(new Uint8Array([0xff]), 0, 1).readBits(9)).toBeNull();
  expect(() => writeVarint([], 2 ** 28)).toThrow();
  const buckets = [
    { prefixBits: 0, prefixLength: 1, payloadBits: 1, base: 0 },
  ] as const;
  expect(() => encodePrefixIndex(createBitWriter(), 999, buckets)).toThrow();
  expect(
    decodePrefixIndex(createBitReader(new Uint8Array([0xff]), 0, 1), buckets)
  ).toBeNull();
});

test('quantized clocks round-trip every delta branch and fail on bit truncation', () => {
  const denseClocks = [
    5_000, 5_000, 5_000, 5_000, 4_900, 4_900, 4_700, 4_700, 4_800, 4_800, 4_400,
    4_400, 3_400, 3_400, 400, 400, 1_400, 1_400,
  ];
  const denseWriter = createBitWriter();
  writeQuantizedClocksV1(denseWriter, denseClocks, 'dense');
  const denseBytes = denseWriter.toBytes();
  expect(
    readQuantizedClocksV1(
      createBitReader(denseBytes, 0, denseBytes.length),
      denseClocks.length,
      'dense'
    )
  ).toEqual({ ok: true, clocksMs: denseClocks });
  let maxBits = 0;
  for (; maxBits <= denseBytes.length * 8; maxBits++) {
    const res = readQuantizedClocksV1(
      cappedBitReader(denseBytes, maxBits),
      denseClocks.length,
      'dense'
    );
    if (res.ok) break;
    expect(res.code).toBe('truncated-bitstream');
  }
  expect(maxBits).toBeGreaterThan(0);
  expect(maxBits).toBeLessThanOrEqual(denseBytes.length * 8);
  const sparseClocks: (number | null)[] = [null, 5_000];
  const sparseWriter = createBitWriter();
  writeQuantizedClocksV1(sparseWriter, sparseClocks, 'sparse');
  const sparseBytes = sparseWriter.toBytes();
  for (let maxBits = 0; maxBits < 2; maxBits++) {
    const res = readQuantizedClocksV1(
      cappedBitReader(sparseBytes, maxBits),
      sparseClocks.length,
      'sparse'
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('truncated-bitstream');
  }
});

test('explicit default startFen, bad custom FEN varint, and clock padding fail or round-trip', () => {
  const defaultEncoded = encodeChessHistory({
    moves: ['e2e4'],
    startFen: DEFAULT_POSITION,
  });
  expect(defaultEncoded.ok).toBe(true);
  if (defaultEncoded.ok) {
    const decoded = decodeChessHistory(defaultEncoded.value);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.value.startFen).toBe(DEFAULT_POSITION);
  }
  const badFenVarint = decodeChessHistory(
    frameWithCrc([CHESS_HISTORY_FORMAT_VERSION, 0x01, 0x80])
  );
  expect(badFenVarint.ok).toBe(false);
  if (!badFenVarint.ok) expect(badFenVarint.error.code).toBe('invalid-varint');
  const timed = encodeChessHistory({
    moves: ['e2e4'],
    remainingClocksMs: [180_000],
  });
  expect(timed.ok).toBe(true);
  if (timed.ok) {
    const body = Array.from(timed.value.slice(0, -1));
    const last = body.length - 1;
    body[last] = (body[last] ?? 0) ^ 0x01;
    const decoded = decodeChessHistory(frameWithCrc(body));
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.error.code).toBe('invalid-padding');
  }
});
