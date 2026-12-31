import { assert } from '@platform/assert-shared/singleton';
import { moveUci } from '@product/chess-companion-shared/engine-move-code';
import { DEFAULT_POSITION } from 'chess.js';
import { readChessPosition } from './chess-position';
import {
  CLOCK_RESOLUTION_POLICY,
  readQuantizedClocksV1,
  writeQuantizedClocksV1,
} from './clock-history-v1';
import {
  type BitWriter,
  crc8,
  createBitReader,
  createBitWriter,
  decodePrefixIndex,
  encodePrefixIndex,
  readVarint,
  writeVarint,
} from './move-bit-stream';
import {
  createPositionCursor,
  MOVE_PREFIX_BUCKETS_V1,
  orderedLegalMovesV1,
  stepPositionCursor,
} from './move-order-v1';

export const CHESS_HISTORY_FORMAT_VERSION = 1;
export const MAX_HISTORY_PLIES = 2_048;
export const MAX_FEN_BYTES = 128;
export const MAX_ENCODED_BYTES = 16_384;

const FLAG_CUSTOM_FEN = 0x01;
const FLAG_HAS_CLOCKS = 0x02;
const FLAG_CLOCK_NULLS = 0x04;
const ALLOWED_FLAGS_MASK = FLAG_CUSTOM_FEN | FLAG_HAS_CLOCKS | FLAG_CLOCK_NULLS;
const MIN_FRAME_BYTES = 4;
const MIN_ASCII_PRINTABLE = 0x20;
const MAX_ASCII_PRINTABLE = 0x7e;

export type ChessHistoryCodecErrorCode =
  | 'truncated-input'
  | 'oversized-input'
  | 'unsupported-version'
  | 'checksum-mismatch'
  | 'invalid-flags'
  | 'invalid-varint'
  | 'invalid-fen'
  | 'ply-count-out-of-range'
  | 'invalid-move'
  | 'truncated-bitstream'
  | 'move-index-out-of-range'
  | 'invalid-padding'
  | 'clock-length-mismatch'
  | 'invalid-clock'
  | 'clock-out-of-range'
  | 'trailing-bytes';

export type ChessHistoryCodecError = {
  readonly code: ChessHistoryCodecErrorCode;
  readonly message: string;
};

export type CodecResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ChessHistoryCodecError };

export type ChessHistoryEncodeInput = {
  readonly moves: readonly string[];
  readonly startFen?: string;
  readonly remainingClocksMs?: readonly (number | null)[];
};

export type DecodedChessMove = {
  readonly uci: string;
  readonly san: string;
  readonly beforeFen: string;
  readonly afterFen: string;
};

export type DecodedChessHistory = {
  readonly version: 1;
  readonly startFen: string;
  readonly finalFen: string;
  readonly moves: readonly DecodedChessMove[];
  readonly remainingClocksMs: readonly (number | null)[] | null;
  readonly clockResolutionPolicy: typeof CLOCK_RESOLUTION_POLICY;
  readonly moveByteLength: number;
  readonly clockByteLength: number;
};

function fail<T>(
  code: ChessHistoryCodecErrorCode,
  message: string
): CodecResult<T> {
  return { ok: false, error: { code, message } };
}

function encodeAsciiFen(fen: string): Uint8Array | null {
  if (fen.length === 0 || fen.length > MAX_FEN_BYTES) return null;
  const bytes = new Uint8Array(fen.length);
  for (let index = 0; index < fen.length; index++) {
    const code = fen.charCodeAt(index);
    if (code < MIN_ASCII_PRINTABLE || code > MAX_ASCII_PRINTABLE) return null;
    bytes[index] = code;
  }
  return bytes;
}

function decodeAsciiFen(
  data: Uint8Array,
  start: number,
  length: number
): string | null {
  if (length === 0 || length > MAX_FEN_BYTES || start + length > data.length)
    return null;
  let text = '';
  for (let index = 0; index < length; index++) {
    const code = data[start + index];
    if (
      code === undefined ||
      code < MIN_ASCII_PRINTABLE ||
      code > MAX_ASCII_PRINTABLE
    )
      return null;
    text += String.fromCharCode(code);
  }
  return text;
}

function validateClocks(
  clocks: readonly (number | null)[],
  plyCount: number
): ChessHistoryCodecError | null {
  if (clocks.length !== plyCount)
    return {
      code: 'clock-length-mismatch',
      message: `expected ${String(plyCount)} clock entries, got ${String(clocks.length)}`,
    };
  for (let index = 0; index < clocks.length; index++) {
    const value = clocks[index];
    if (value === null) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
      return {
        code: 'invalid-clock',
        message: `clock entry ${String(index)} must be null or a finite non-negative number`,
      };
  }
  return null;
}

function encodeStartFen(
  rawFen: string | undefined
): CodecResult<{ readonly fen: string; readonly bytes: Uint8Array | null }> {
  if (rawFen === undefined || rawFen === DEFAULT_POSITION)
    return { ok: true, value: { fen: DEFAULT_POSITION, bytes: null } };
  const board = readChessPosition(rawFen);
  if (board === null)
    return fail('invalid-fen', 'starting position FEN is invalid');
  const canonical = board.fen();
  if (canonical === DEFAULT_POSITION)
    return { ok: true, value: { fen: DEFAULT_POSITION, bytes: null } };
  const bytes = encodeAsciiFen(canonical);
  if (bytes === null)
    return fail('invalid-fen', 'starting position FEN exceeds ASCII limits');
  return { ok: true, value: { fen: canonical, bytes } };
}

function writeHeader(
  startBytes: Uint8Array | null,
  clocks: readonly (number | null)[] | undefined,
  plyCount: number
): Uint8Array {
  const hasNulls = clocks?.some((value) => value === null) ?? false;
  const flags =
    (startBytes === null ? 0 : FLAG_CUSTOM_FEN) |
    (clocks === undefined ? 0 : FLAG_HAS_CLOCKS) |
    (hasNulls ? FLAG_CLOCK_NULLS : 0);
  const header: number[] = [CHESS_HISTORY_FORMAT_VERSION, flags];
  if (startBytes !== null) {
    writeVarint(header, startBytes.length);
    for (const byte of startBytes) header.push(byte);
  }
  writeVarint(header, plyCount);
  return Uint8Array.from(header);
}

function encodeMoveBits(
  writer: BitWriter,
  startFen: string,
  moves: readonly string[]
): ChessHistoryCodecError | null {
  const cursor = createPositionCursor(startFen);
  for (let ply = 0; ply < moves.length; ply++) {
    const requested = moves[ply];
    if (requested === undefined)
      return {
        code: 'invalid-move',
        message: `missing move at ply ${String(ply)}`,
      };
    const legal = orderedLegalMovesV1(cursor.board);
    const index = legal.findIndex((move) => moveUci(move) === requested);
    if (index < 0)
      return {
        code: 'invalid-move',
        message: `illegal or non-canonical move '${requested}' at ply ${String(ply)}`,
      };
    const chosen = legal[index];
    if (chosen === undefined)
      return {
        code: 'invalid-move',
        message: `missing legal move at ply ${String(ply)}`,
      };
    encodePrefixIndex(writer, index, MOVE_PREFIX_BUCKETS_V1);
    stepPositionCursor(cursor, chosen, legal);
  }
  return null;
}

export function encodeChessHistory(
  input: ChessHistoryEncodeInput
): CodecResult<Uint8Array> {
  if (input.moves.length > MAX_HISTORY_PLIES)
    return fail(
      'ply-count-out-of-range',
      `move count ${String(input.moves.length)} exceeds max ${String(MAX_HISTORY_PLIES)}`
    );
  const start = encodeStartFen(input.startFen);
  if (!start.ok) return start;
  if (input.remainingClocksMs !== undefined) {
    const clockError = validateClocks(
      input.remainingClocksMs,
      input.moves.length
    );
    if (clockError !== null) return { ok: false, error: clockError };
  }
  const writer = createBitWriter();
  writer.writeBytes(
    writeHeader(start.value.bytes, input.remainingClocksMs, input.moves.length)
  );
  const moveError = encodeMoveBits(writer, start.value.fen, input.moves);
  if (moveError !== null) return { ok: false, error: moveError };
  writer.alignZero();
  if (input.remainingClocksMs !== undefined) {
    const hasNulls = input.remainingClocksMs.some((value) => value === null);
    writeQuantizedClocksV1(
      writer,
      input.remainingClocksMs,
      hasNulls ? 'sparse' : 'dense'
    );
  }
  const body = writer.toBytes();
  const framedLength = body.length + 1;
  if (framedLength > MAX_ENCODED_BYTES)
    return fail(
      'oversized-input',
      `encoded history exceeds max ${String(MAX_ENCODED_BYTES)} bytes`
    );
  assert.inRange(
    framedLength,
    MIN_FRAME_BYTES,
    MAX_ENCODED_BYTES,
    'framed history length must stay within bounds'
  );
  const framed = new Uint8Array(framedLength);
  framed.set(body);
  framed[body.length] = crc8(body, body.length);
  return { ok: true, value: framed };
}

type ParsedHeader = {
  readonly flags: number;
  readonly startFen: string;
  readonly plyCount: number;
  readonly bodyStart: number;
};

function validateFramePrefix(bytes: Uint8Array): ChessHistoryCodecError | null {
  if (bytes.length < MIN_FRAME_BYTES)
    return {
      code: 'truncated-input',
      message: `frame requires at least ${String(MIN_FRAME_BYTES)} bytes`,
    };
  if (bytes.length > MAX_ENCODED_BYTES)
    return {
      code: 'oversized-input',
      message: `frame length ${String(bytes.length)} exceeds max ${String(MAX_ENCODED_BYTES)}`,
    };
  if (bytes[0] !== CHESS_HISTORY_FORMAT_VERSION)
    return {
      code: 'unsupported-version',
      message: `unsupported history codec version ${String(bytes[0])}`,
    };
  const payloadLength = bytes.length - 1;
  const expected = crc8(bytes, payloadLength);
  if (bytes[payloadLength] !== expected)
    return {
      code: 'checksum-mismatch',
      message: 'history codec CRC-8 checksum mismatch',
    };
  return null;
}

function readCustomStartFen(
  bytes: Uint8Array,
  offset: number,
  limit: number
): CodecResult<{ readonly fen: string; readonly next: number }> {
  const lengthVarint = readVarint(bytes, offset, limit);
  if (lengthVarint === null)
    return fail('invalid-varint', 'custom FEN length varint is invalid');
  const raw = decodeAsciiFen(bytes, lengthVarint.next, lengthVarint.value);
  if (raw === null)
    return fail('invalid-fen', 'custom FEN bytes are invalid or truncated');
  const board = readChessPosition(raw);
  if (board === null || board.fen() !== raw || raw === DEFAULT_POSITION)
    return fail('invalid-fen', 'custom FEN is invalid or non-canonical');
  return {
    ok: true,
    value: { fen: raw, next: lengthVarint.next + lengthVarint.value },
  };
}

function parseHeader(bytes: Uint8Array): CodecResult<ParsedHeader> {
  const limit = bytes.length - 1;
  const flags = bytes[1] ?? 0;
  if (
    (flags & ~ALLOWED_FLAGS_MASK) !== 0 ||
    ((flags & FLAG_CLOCK_NULLS) !== 0 && (flags & FLAG_HAS_CLOCKS) === 0)
  )
    return fail('invalid-flags', `invalid frame flags 0x${flags.toString(16)}`);
  let offset = 2;
  let startFen = DEFAULT_POSITION;
  if ((flags & FLAG_CUSTOM_FEN) !== 0) {
    const custom = readCustomStartFen(bytes, offset, limit);
    if (!custom.ok) return custom;
    startFen = custom.value.fen;
    offset = custom.value.next;
  }
  const plyVarint = readVarint(bytes, offset, limit);
  if (plyVarint === null)
    return fail('invalid-varint', 'ply count varint is invalid');
  if (plyVarint.value > MAX_HISTORY_PLIES)
    return fail(
      'ply-count-out-of-range',
      `decoded ply count ${String(plyVarint.value)} exceeds max ${String(MAX_HISTORY_PLIES)}`
    );
  return {
    ok: true,
    value: {
      flags,
      startFen,
      plyCount: plyVarint.value,
      bodyStart: plyVarint.next,
    },
  };
}

function decodeMoves(
  bytes: Uint8Array,
  header: ParsedHeader
): CodecResult<{
  readonly moves: readonly DecodedChessMove[];
  readonly finalFen: string;
  readonly nextOffset: number;
}> {
  const limit = bytes.length - 1;
  const reader = createBitReader(bytes, header.bodyStart, limit);
  const cursor = createPositionCursor(header.startFen);
  const moves: DecodedChessMove[] = [];
  for (let ply = 0; ply < header.plyCount; ply++) {
    const index = decodePrefixIndex(reader, MOVE_PREFIX_BUCKETS_V1);
    if (index === null)
      return fail(
        'truncated-bitstream',
        `truncated move code at ply ${String(ply)}`
      );
    const legal = orderedLegalMovesV1(cursor.board);
    const chosen = legal[index];
    if (chosen === undefined)
      return fail(
        'move-index-out-of-range',
        `move index ${String(index)} out of range (${String(legal.length)}) at ply ${String(ply)}`
      );
    moves.push(stepPositionCursor(cursor, chosen, legal));
  }
  if (!reader.consumeZeroPadding())
    return fail('invalid-padding', 'non-zero padding bits after move stream');
  return {
    ok: true,
    value: { moves, finalFen: cursor.fen, nextOffset: reader.bytePosition() },
  };
}

export function decodeChessHistory(
  bytes: Uint8Array
): CodecResult<DecodedChessHistory> {
  const prefixError = validateFramePrefix(bytes);
  if (prefixError !== null) return { ok: false, error: prefixError };
  const headerResult = parseHeader(bytes);
  if (!headerResult.ok) return headerResult;
  const header = headerResult.value;
  const movesResult = decodeMoves(bytes, header);
  if (!movesResult.ok) return movesResult;
  const limit = bytes.length - 1;
  const clockStart = movesResult.value.nextOffset;
  let cursorOffset = clockStart;
  let remainingClocksMs: readonly (number | null)[] | null = null;
  if ((header.flags & FLAG_HAS_CLOCKS) !== 0) {
    const clockReader = createBitReader(bytes, clockStart, limit);
    const presenceMode =
      (header.flags & FLAG_CLOCK_NULLS) !== 0 ? 'sparse' : 'dense';
    const clocks = readQuantizedClocksV1(
      clockReader,
      header.plyCount,
      presenceMode
    );
    if (!clocks.ok) return fail(clocks.code, clocks.message);
    if (!clockReader.consumeZeroPadding())
      return fail(
        'invalid-padding',
        'non-zero padding bits after clock stream'
      );
    remainingClocksMs = clocks.clocksMs;
    cursorOffset = clockReader.bytePosition();
  }
  if (cursorOffset !== limit)
    return fail(
      'trailing-bytes',
      `found ${String(limit - cursorOffset)} trailing bytes before checksum`
    );
  return {
    ok: true,
    value: {
      version: CHESS_HISTORY_FORMAT_VERSION,
      startFen: header.startFen,
      finalFen: movesResult.value.finalFen,
      moves: movesResult.value.moves,
      remainingClocksMs,
      clockResolutionPolicy: CLOCK_RESOLUTION_POLICY,
      moveByteLength: clockStart - header.bodyStart,
      clockByteLength: cursorOffset - clockStart,
    },
  };
}
