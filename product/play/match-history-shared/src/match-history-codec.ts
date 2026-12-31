import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { base64UrlDecode, base64UrlEncode } from './base64-url';
import {
  DELETED_ACCOUNT_LABEL,
  MATCH_HISTORY_META,
  MATCH_HISTORY_META_VERSION,
  MATCH_HISTORY_RATINGS,
  type MatchHistoryMeta,
  type MatchHistoryRatings,
  META_CODES,
  META_FLAG,
  META_FLAGS,
} from './match-history-meta';

export { base64UrlDecode, base64UrlEncode };

const FORBIDDEN_PLAYER_KEYS = new Set([
  'white_id',
  'black_id',
  'red_id',
  'blue_id',
  'owner_id',
  'person',
  'creator',
  'userId',
  'accountId',
]);

export type ChessHistoryMovePort = {
  readonly uci: string;
  readonly san: string;
  readonly beforeFen: string;
  readonly afterFen: string;
};

export type ChessHistoryDecodePortValue = {
  readonly version: number;
  readonly startFen: string;
  readonly finalFen: string;
  readonly moves: readonly ChessHistoryMovePort[];
  readonly remainingClocksMs: readonly (number | null)[] | null;
  readonly clockResolutionPolicy: 'replay-only';
  readonly moveByteLength: number;
  readonly clockByteLength: number;
};

export type ChessHistoryEncodePortInput = {
  readonly moves: readonly string[];
  readonly startFen?: string;
  readonly remainingClocksMs?: readonly (number | null)[];
};

export type ChessHistoryPortResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly error: { readonly code: string; readonly message: string };
    };

export type ChessHistoryCodecPort = {
  readonly version: number;
  readonly encode: (
    input: ChessHistoryEncodePortInput
  ) => ChessHistoryPortResult<Uint8Array>;
  readonly decode: (
    bytes: Uint8Array
  ) => ChessHistoryPortResult<ChessHistoryDecodePortValue>;
};

export type GenericMatchHistoryPayload = {
  readonly v: 1;
  readonly g: string;
  readonly m: readonly string[];
  readonly f?: string;
  readonly s?: string;
  readonly c?: readonly (number | null)[];
  readonly r?: Readonly<Record<string, number>>;
};

export type MatchHistoryRowLike = {
  readonly id?: unknown;
  readonly created_at?: unknown;
  readonly white_id?: unknown;
  readonly black_id?: unknown;
  readonly red_id?: unknown;
  readonly blue_id?: unknown;
  readonly rematch_of?: unknown;
  readonly meta?: unknown;
  readonly ratings?: unknown;
  readonly payload?: unknown;
};

export type DecodedMatchHistoryPayload =
  | {
      readonly kind: 'chess';
      readonly version: number;
      readonly startFen: string;
      readonly finalFen: string;
      readonly moves: readonly ChessHistoryMovePort[];
      readonly remainingClocksMs: readonly (number | null)[] | null;
      readonly clockResolutionPolicy: 'replay-only';
      readonly moveByteLength: number;
      readonly clockByteLength: number;
    }
  | {
      readonly kind: 'generic';
      readonly version: 1;
      readonly gameId: string;
      readonly moves: readonly string[];
      readonly startFen?: string;
      readonly finalFen?: string;
      readonly remainingClocksMs?: readonly (number | null)[];
      readonly extraRatings?: Readonly<Record<string, number>>;
    }
  | {
      readonly kind: 'error';
      readonly code: string;
      readonly message: string;
    };

export type PortableMatchHistoryExport = {
  readonly id: string;
  readonly endedAt: string | null;
  readonly source: 'match_history';
  readonly codecVersion: number;
  readonly gameKind: string;
  readonly timeControl: string | null;
  readonly outcome: string;
  readonly winners: readonly string[];
  readonly reason: string;
  readonly rated: boolean;
  readonly clocksRounded: boolean;
  readonly erasedSeats: readonly string[];
  readonly white: string;
  readonly black: string;
  readonly ratings: MatchHistoryRatings | null;
  readonly moves: readonly string[];
  readonly sanMoves?: readonly string[];
  readonly startFen?: string;
  readonly finalFen?: string;
  readonly remainingClocksMs?: readonly (number | null)[] | null;
  readonly pgn?: string;
  readonly decodeError?: string;
};

const MAX_WALK_NODES = 10_000;

function assertNoEmbeddedPlayerIds(root: unknown): void {
  const stack: Array<{ readonly value: unknown; readonly path: string }> = [
    { value: root, path: 'payload' },
  ];
  for (let visited = 0; visited < MAX_WALK_NODES; visited += 1) {
    const current = stack.pop();
    if (current === undefined) return;
    const { value, path } = current;
    if (typeof value !== 'object' || value === null) continue;
    if (Array.isArray(value)) {
      for (const [index, entry] of value.entries()) {
        stack.push({ value: entry, path: `${path}[${String(index)}]` });
      }
      continue;
    }
    for (const [key, entry] of Object.entries(value)) {
      assert.ok(
        !FORBIDDEN_PLAYER_KEYS.has(key),
        `${path}.${key} must not embed player identifiers`
      );
      stack.push({ value: entry, path: `${path}.${key}` });
    }
  }
  assert.ok(stack.length === 0, 'payload exceeds max walk nodes');
}

export function encodeGenericHistoryPayload(
  payload: GenericMatchHistoryPayload
): string {
  assert.equals(payload.v, 1, 'generic history payload version must be 1');
  assertNoEmbeddedPlayerIds(payload);
  return JSON.stringify(payload);
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

function isClockArray(value: unknown): value is (number | null)[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        entry === null ||
        (typeof entry === 'number' && Number.isFinite(entry) && entry >= 0)
    )
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumberRecord(value: unknown): value is Record<string, number> {
  return (
    isPlainRecord(value) &&
    Object.values(value).every(
      (entry) => typeof entry === 'number' && Number.isFinite(entry)
    )
  );
}

function readGenericExtras(obj: Record<string, unknown>) {
  return {
    ...(typeof obj['f'] === 'string' ? { startFen: obj['f'] } : {}),
    ...(typeof obj['s'] === 'string' ? { finalFen: obj['s'] } : {}),
    ...(isClockArray(obj['c']) ? { remainingClocksMs: obj['c'] } : {}),
    ...(isNumberRecord(obj['r']) ? { extraRatings: obj['r'] } : {}),
  };
}

export function decodeGenericHistoryPayload(
  raw: string
): DecodedMatchHistoryPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      kind: 'error',
      code: 'invalid-json',
      message: 'generic history payload is not valid JSON',
    };
  }
  if (!isPlainRecord(parsed)) {
    return {
      kind: 'error',
      code: 'invalid-envelope',
      message: 'generic history payload must be an object',
    };
  }
  if (parsed['v'] !== 1) {
    return {
      kind: 'error',
      code: 'unsupported-version',
      message: 'unsupported generic history version',
    };
  }
  try {
    assertNoEmbeddedPlayerIds(parsed);
  } catch {
    return {
      kind: 'error',
      code: 'invalid-envelope',
      message: 'unsafe history payload',
    };
  }
  if (typeof parsed['g'] !== 'string' || !isStringArray(parsed['m'])) {
    return {
      kind: 'error',
      code: 'invalid-envelope',
      message: 'generic history payload requires string g and string[] m',
    };
  }
  return {
    kind: 'generic',
    version: 1,
    gameId: parsed['g'],
    moves: parsed['m'],
    ...readGenericExtras(parsed),
  };
}

export function encodeChessHistoryPayloadText(
  codec: ChessHistoryCodecPort,
  input: ChessHistoryEncodePortInput
): ChessHistoryPortResult<string> {
  const encoded = codec.encode(input);
  if (!encoded.ok) return encoded;
  return { ok: true, value: base64UrlEncode(encoded.value) };
}

export function decodeMatchHistoryPayload(
  row: Pick<MatchHistoryRowLike, 'meta' | 'payload'>,
  chessCodec?: ChessHistoryCodecPort
): DecodedMatchHistoryPayload {
  const meta = MATCH_HISTORY_META.unpack(row.meta);
  if (meta === null) {
    return {
      kind: 'error',
      code: 'invalid-meta',
      message: 'match_history meta is missing or malformed',
    };
  }
  if (meta.codecVersion !== MATCH_HISTORY_META_VERSION) {
    return {
      kind: 'error',
      code: 'unsupported-meta-version',
      message: `unsupported match_history meta version ${String(meta.codecVersion)}`,
    };
  }
  if (typeof row.payload !== 'string') {
    return {
      kind: 'error',
      code: 'missing-payload',
      message: 'match_history payload must be a string',
    };
  }
  if ((meta.flags & META_FLAG.chessBinary) === 0) {
    const decoded = decodeGenericHistoryPayload(row.payload);
    if (
      decoded.kind === 'generic' &&
      meta.gameKind !== 'custom' &&
      meta.gameKind !== 'unknown' &&
      decoded.gameId !== meta.gameKind
    )
      return {
        kind: 'error',
        code: 'game-mismatch',
        message: 'history payload belongs to a different game',
      };
    return decoded;
  }
  if (meta.gameKind !== 'chess' && meta.gameKind !== 'chess960')
    return {
      kind: 'error',
      code: 'game-mismatch',
      message: 'binary history belongs to a different game',
    };
  return decodeChessReplay(row.payload, chessCodec);
}

function decodeChessReplay(
  payload: string,
  chessCodec: ChessHistoryCodecPort | undefined
): DecodedMatchHistoryPayload {
  if (chessCodec === undefined) {
    return {
      kind: 'error',
      code: 'missing-chess-codec',
      message: 'chess history decoder is required for binary chess payload',
    };
  }
  const bytes = base64UrlDecode(payload);
  if (bytes === null) {
    return {
      kind: 'error',
      code: 'invalid-base64url',
      message: 'match_history payload is not valid base64url',
    };
  }
  let decoded: ReturnType<ChessHistoryCodecPort['decode']>;
  try {
    decoded = chessCodec.decode(bytes);
  } catch {
    return {
      kind: 'error',
      code: 'decoder-failed',
      message: 'chess history replay unavailable',
    };
  }
  if (!decoded.ok) {
    return {
      kind: 'error',
      code: decoded.error.code,
      message: decoded.error.message,
    };
  }
  return { kind: 'chess', ...decoded.value };
}

function pgnResultToken(meta: MatchHistoryMeta): string {
  if (meta.outcome === 'white') return '1-0';
  if (meta.outcome === 'black') return '0-1';
  if (meta.outcome === 'draw') return '1/2-1/2';
  return '*';
}

function formatMoveText(sanMoves: readonly string[]): string {
  const tokens: string[] = [];
  for (let i = 0; i < sanMoves.length; i += 2) {
    const white = present(sanMoves[i], 'white SAN move');
    const black = sanMoves[i + 1];
    const moveNo = String(Math.floor(i / 2) + 1);
    tokens.push(black ? `${moveNo}. ${white} ${black}` : `${moveNo}. ${white}`);
  }
  return tokens.join(' ');
}

export function formatMatchHistoryPgn(args: {
  readonly meta: MatchHistoryMeta;
  readonly whiteLabel: string;
  readonly blackLabel: string;
  readonly sanMoves: readonly string[];
}): string {
  const result = pgnResultToken(args.meta);
  const body = formatMoveText(args.sanMoves);
  const moves = body.length > 0 ? `${body} ${result}` : result;
  return [
    `[White "${args.whiteLabel || DELETED_ACCOUNT_LABEL}"]`,
    `[Black "${args.blackLabel || DELETED_ACCOUNT_LABEL}"]`,
    `[Result "${result}"]`,
    '',
    moves,
  ].join('\n');
}

function isoOrNull(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function buildExportBase(
  row: MatchHistoryRowLike,
  meta: MatchHistoryMeta
): PortableMatchHistoryExport {
  const erasedSeats = META_FLAGS.erasedSeats(meta.flags);
  const white = MATCH_HISTORY_META.seatLabel(
    typeof row.white_id === 'string' ? row.white_id : null,
    erasedSeats.includes('white')
  );
  const black = MATCH_HISTORY_META.seatLabel(
    typeof row.black_id === 'string' ? row.black_id : null,
    erasedSeats.includes('black')
  );
  return {
    id: String(row.id ?? ''),
    endedAt: isoOrNull(row.created_at),
    source: 'match_history',
    codecVersion: meta.codecVersion,
    gameKind: meta.gameKind,
    timeControl: META_CODES.timeControlLabel(meta.timeControlId),
    outcome: meta.outcome,
    winners: META_FLAGS.winners(meta.flags),
    reason: META_CODES.reasonLabel(meta.reasonCode),
    rated:
      meta.codecVersion === MATCH_HISTORY_META_VERSION &&
      (meta.flags & META_FLAG.rated) !== 0,
    clocksRounded: (meta.flags & META_FLAG.clocksRounded) !== 0,
    erasedSeats,
    white,
    black,
    ratings:
      meta.codecVersion === MATCH_HISTORY_META_VERSION
        ? MATCH_HISTORY_RATINGS.unpack(row.ratings)
        : null,
    moves: [],
  };
}

function attachDecodedExport(
  base: PortableMatchHistoryExport,
  meta: MatchHistoryMeta,
  decoded: DecodedMatchHistoryPayload
): PortableMatchHistoryExport {
  if (decoded.kind === 'error') {
    return { ...base, decodeError: `${decoded.code}: ${decoded.message}` };
  }
  if (decoded.kind === 'chess') {
    const sanMoves = decoded.moves.map((move) => move.san);
    return {
      ...base,
      moves: decoded.moves.map((move) => move.uci),
      sanMoves,
      startFen: decoded.startFen,
      finalFen: decoded.finalFen,
      remainingClocksMs: decoded.remainingClocksMs,
      pgn: formatMatchHistoryPgn({
        meta,
        whiteLabel: base.white,
        blackLabel: base.black,
        sanMoves,
      }),
    };
  }
  return {
    ...base,
    moves: decoded.moves,
    ...(decoded.startFen !== undefined ? { startFen: decoded.startFen } : {}),
    ...(decoded.finalFen !== undefined ? { finalFen: decoded.finalFen } : {}),
    ...(decoded.remainingClocksMs !== undefined
      ? { remainingClocksMs: decoded.remainingClocksMs }
      : {}),
  };
}

export function exportMatchHistoryRecord(
  row: MatchHistoryRowLike,
  chessCodec?: ChessHistoryCodecPort
): PortableMatchHistoryExport | null {
  const meta = MATCH_HISTORY_META.unpack(row.meta);
  if (meta === null) return null;
  return attachDecodedExport(
    buildExportBase(row, meta),
    meta,
    decodeMatchHistoryPayload(row, chessCodec)
  );
}
