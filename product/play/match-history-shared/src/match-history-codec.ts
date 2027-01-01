import { assert } from '@platform/assert-shared/singleton';
import { base64UrlDecode, base64UrlEncode } from './base64-url';
import {
  type GenericHistoryExtras,
  readHistoryExtras,
} from './match-history-extras';
import {
  MATCH_HISTORY_META,
  MATCH_HISTORY_META_VERSION,
  type MatchHistoryRatings,
  META_FLAG,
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
  'tournamentSeats',
  'drawOfferedBy',
  'drawAcceptedBy',
  'undoApprovals',
  'declinedOffers',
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
  readonly encodeFromPgn?: (input: {
    readonly pgn: string;
    readonly fen: string;
    readonly remainingClocksMs?: readonly (number | null)[];
  }) => ChessHistoryPortResult<Uint8Array>;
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
  readonly x?: GenericHistoryExtras;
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
      readonly extras?: GenericHistoryExtras;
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

export const STANDARD_START_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const MAX_WALK_NODES = 10_000;

function findUnsafePayloadKey(root: unknown): string | null {
  const stack: Array<{ readonly value: unknown; readonly path: string }> = [
    { value: root, path: 'payload' },
  ];
  for (let visited = 0; visited < MAX_WALK_NODES; visited += 1) {
    const current = stack.pop();
    if (current === undefined) return null;
    const { value, path } = current;
    if (typeof value !== 'object' || value === null) continue;
    if (Array.isArray(value)) {
      for (const [index, entry] of value.entries()) {
        stack.push({ value: entry, path: `${path}[${String(index)}]` });
      }
      continue;
    }
    for (const [key, entry] of Object.entries(value)) {
      if (FORBIDDEN_PLAYER_KEYS.has(key)) {
        return `${path}.${key} must not embed player identifiers`;
      }
      stack.push({ value: entry, path: `${path}.${key}` });
    }
  }
  return stack.length === 0 ? null : 'payload exceeds max walk nodes';
}

function assertNoEmbeddedPlayerIds(root: unknown): void {
  const issue = findUnsafePayloadKey(root);
  assert.ok(issue === null, issue ?? 'payload must not embed player IDs');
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
  const extras = readHistoryExtras(obj['x']);
  return {
    ...(typeof obj['f'] === 'string' ? { startFen: obj['f'] } : {}),
    ...(typeof obj['s'] === 'string' ? { finalFen: obj['s'] } : {}),
    ...(isClockArray(obj['c']) ? { remainingClocksMs: obj['c'] } : {}),
    ...(isNumberRecord(obj['r']) ? { extraRatings: obj['r'] } : {}),
    ...(extras === undefined ? {} : { extras }),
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
  if (findUnsafePayloadKey(parsed) !== null) {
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

function decodeNonBinaryPayload(
  gameKind: string,
  payload: string
): DecodedMatchHistoryPayload {
  const decoded = decodeGenericHistoryPayload(payload);
  if (
    decoded.kind === 'generic' &&
    gameKind !== 'custom' &&
    gameKind !== 'unknown' &&
    decoded.gameId !== gameKind
  ) {
    return {
      kind: 'error',
      code: 'game-mismatch',
      message: 'history payload belongs to a different game',
    };
  }
  return decoded;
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
    return decodeNonBinaryPayload(meta.gameKind, row.payload);
  }
  if (meta.gameKind !== 'chess' && meta.gameKind !== 'chess960') {
    return {
      kind: 'error',
      code: 'game-mismatch',
      message: 'binary history belongs to a different game',
    };
  }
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
