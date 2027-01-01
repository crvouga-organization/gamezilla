import sql, { bulk } from '@platform/sql-shared/sql';
import { base64UrlEncode } from './base64-url';
import {
  type ChessHistoryCodecPort,
  encodeChessHistoryPayloadText,
  encodeGenericHistoryPayload,
} from './match-history-codec';
import {
  getLoadedChessHistoryCodec,
  hasMatchHistoryBinaryFlag,
  loadRegisteredChessHistoryCodec,
  type MinimalSqlWriter,
  readArchivedPgnWith,
  registerChessHistoryCodecLoader,
  resetRegisteredChessHistoryCodecForTests,
} from './match-history-codec-registry';
import type {
  GenericHistoryExtras,
  MatchHistorySeatKindCode,
} from './match-history-extras';
import {
  EXTRA_SEAT_NUMBER,
  MATCH_HISTORY_META,
  MATCH_HISTORY_META_VERSION,
  MATCH_HISTORY_RATINGS,
  type MatchHistoryGameKind,
  type MatchHistoryOutcome,
  META_CODES,
  META_FLAG,
  META_FLAGS,
} from './match-history-meta';

export {
  getLoadedChessHistoryCodec,
  hasMatchHistoryBinaryFlag,
  loadRegisteredChessHistoryCodec,
  type MinimalSqlWriter,
  registerChessHistoryCodecLoader,
  resetRegisteredChessHistoryCodecForTests,
};

export type MatchHistoryExtraSeatWrite = {
  readonly id: string;
  readonly matchId: string;
  readonly ownerId: string;
  readonly seat: number;
  readonly endedAt: string;
};

export type MatchHistoryRowWrite = {
  readonly id: string;
  readonly whiteId: string | null;
  readonly blackId: string | null;
  readonly rematchOf: string | null;
  readonly meta: number;
  readonly ratings: number | null;
  readonly payload: string;
  readonly endedAt: string;
  readonly extraSeats: readonly MatchHistoryExtraSeatWrite[];
  readonly spaceId?: string;
};

export type OnlineMatchArchiveInput = {
  readonly id: string;
  readonly whiteId: string;
  readonly blackId: string;
  readonly redId?: string | null;
  readonly blueId?: string | null;
  readonly rematchOf?: string | null;
  readonly fen: string;
  readonly pgn: string;
  readonly outcome: MatchHistoryOutcome;
  readonly winners?: string | null;
  readonly reason?: string | null;
  readonly timeControl?: string | null;
  readonly stakes?: string | null;
  readonly standIns?: string | null;
  readonly whiteRating?: string | null;
  readonly blackRating?: string | null;
  readonly whiteRatingDiff?: number | null;
  readonly blackRatingDiff?: number | null;
  readonly remainingClocksMs?: readonly (number | null)[];
  readonly endedAtIso: string;
  readonly gameKind?: MatchHistoryGameKind;
};

const KNOWN_GAME_KINDS: readonly MatchHistoryGameKind[] = [
  'chess',
  'chess960',
  'king-of-the-hill',
  'three-check',
  'quoridor',
  'quoridor-four',
  'quoridor-hill',
  'hearts',
  'battleship',
  'connect-four',
  'word-tiles',
  'word-tiles-3',
  'word-tiles-4',
  'pong',
  'light-cycles',
  'light-cycles-3',
  'light-cycles-4',
  'numberlink',
  'sokoban',
  'custom',
];

function asGameKind(value: string): MatchHistoryGameKind {
  return KNOWN_GAME_KINDS.find((kind) => kind === value) ?? 'unknown';
}

function isChess960Fen(fen: string): boolean {
  return /\s960:\d+$/.test(fen);
}

export function inferMatchGameKind(
  timeControl: string | null | undefined,
  fen: string
): MatchHistoryGameKind {
  if (timeControl && timeControl.includes('/')) {
    return asGameKind(timeControl.split('/')[0] ?? '');
  }
  if (timeControl && timeControl.length > 0) {
    return isChess960Fen(fen) ? 'chess960' : 'chess';
  }
  return isChess960Fen(fen) ? 'chess960' : 'unknown';
}

function parseRatingText(
  raw: string | null | undefined
): { readonly rating: number; readonly provisional: boolean } | null {
  if (!raw) return null;
  const match = /^(\d{1,4})(\??)$/.exec(raw.trim());
  if (match === null) return null;
  const value = Number.parseInt(match[1] ?? '', 10);
  if (!Number.isSafeInteger(value) || value < 0 || value > 8191) return null;
  return { rating: value, provisional: match[2] === '?' };
}

function splitSides(raw: string | null | undefined) {
  if (!raw) return [];
  return raw
    .split(',')
    .filter(
      (side): side is 'white' | 'black' | 'red' | 'blue' =>
        side === 'white' ||
        side === 'black' ||
        side === 'red' ||
        side === 'blue'
    );
}

function validRatingDiff(raw: number | null | undefined): number | null {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw)) return null;
  return raw >= -1024 && raw <= 1023 ? raw : null;
}

function packOnlineRatings(input: OnlineMatchArchiveInput): {
  readonly packed: number | null;
  readonly provisionalFlags: number;
} {
  if (input.stakes !== 'rated' || input.redId || input.blueId) {
    return { packed: null, provisionalFlags: 0 };
  }
  const w = parseRatingText(input.whiteRating);
  const b = parseRatingText(input.blackRating);
  const wd = validRatingDiff(input.whiteRatingDiff);
  const bd = validRatingDiff(input.blackRatingDiff);
  if (w === null || b === null || wd === null || bd === null) {
    return { packed: null, provisionalFlags: 0 };
  }
  return {
    packed: MATCH_HISTORY_RATINGS.pack({
      whiteBefore: w.rating,
      whiteDiff: wd,
      blackBefore: b.rating,
      blackDiff: bd,
    }),
    provisionalFlags:
      (w.provisional ? META_FLAG.whiteProvisional : 0) |
      (b.provisional ? META_FLAG.blackProvisional : 0),
  };
}

function encodeOnlinePayload(
  input: OnlineMatchArchiveInput,
  gameKind: MatchHistoryGameKind,
  chessCodec: ChessHistoryCodecPort | undefined
): { readonly payload: string; readonly payloadFlags: number } {
  if (gameKind === 'chess' && chessCodec?.encodeFromPgn !== undefined) {
    const encoded = chessCodec.encodeFromPgn({
      pgn: input.pgn,
      fen: input.fen,
      ...(input.remainingClocksMs === undefined
        ? {}
        : { remainingClocksMs: input.remainingClocksMs }),
    });
    if (encoded.ok) {
      return {
        payload: base64UrlEncode(encoded.value),
        payloadFlags:
          META_FLAG.chessBinary |
          (input.remainingClocksMs !== undefined ? META_FLAG.clocksRounded : 0),
      };
    }
  }
  return {
    payload: encodeGenericHistoryPayload({
      v: 1,
      g: gameKind,
      m: [],
      s: input.fen,
      ...(input.remainingClocksMs === undefined
        ? {}
        : { c: input.remainingClocksMs }),
      ...(input.pgn.length > 0 ? { x: { pg: input.pgn } } : {}),
    }),
    payloadFlags: 0,
  };
}

function buildExtraSeats(
  matchId: string,
  seats: {
    readonly redId?: string | null | undefined;
    readonly blueId?: string | null | undefined;
  },
  endedAt: string
): readonly MatchHistoryExtraSeatWrite[] {
  const out: MatchHistoryExtraSeatWrite[] = [];
  if (typeof seats.redId === 'string' && seats.redId.length > 0) {
    out.push({
      id: `${matchId}:2`,
      matchId,
      ownerId: seats.redId,
      seat: EXTRA_SEAT_NUMBER.red,
      endedAt,
    });
  }
  if (typeof seats.blueId === 'string' && seats.blueId.length > 0) {
    out.push({
      id: `${matchId}:3`,
      matchId,
      ownerId: seats.blueId,
      seat: EXTRA_SEAT_NUMBER.blue,
      endedAt,
    });
  }
  return out;
}

export function buildOnlineMatchHistoryRow(
  input: OnlineMatchArchiveInput,
  chessCodec?: ChessHistoryCodecPort
): MatchHistoryRowWrite {
  const gameKind =
    input.gameKind ?? inferMatchGameKind(input.timeControl, input.fen);
  const { payload, payloadFlags } = encodeOnlinePayload(
    input,
    gameKind,
    chessCodec
  );
  const { packed: ratings, provisionalFlags } = packOnlineRatings(input);
  const extraSeats = buildExtraSeats(
    input.id,
    { redId: input.redId, blueId: input.blueId },
    input.endedAtIso
  );
  const flags =
    payloadFlags |
    provisionalFlags |
    (input.stakes === 'rated' ? META_FLAG.rated : 0) |
    (extraSeats.length > 0 ? META_FLAG.hasExtraSeats : 0) |
    META_FLAGS.winnersMask(splitSides(input.winners)) |
    META_FLAGS.standInsMask(splitSides(input.standIns));
  const meta = MATCH_HISTORY_META.pack({
    codecVersion: MATCH_HISTORY_META_VERSION,
    gameKind,
    timeControlId: META_CODES.timeControl(input.timeControl),
    outcome: input.outcome,
    reasonCode: META_CODES.reason(input.reason),
    flags,
  });
  return {
    id: input.id,
    whiteId: input.whiteId || null,
    blackId: input.blackId || null,
    rematchOf: input.rematchOf ?? null,
    meta,
    ratings,
    payload,
    endedAt: input.endedAtIso,
    extraSeats,
  };
}

export type FriendMatchArchiveInput = {
  readonly id: string;
  readonly spaceId: string;
  readonly gameId: string;
  readonly whiteId: string | null;
  readonly blackId: string | null;
  readonly redId: string | null;
  readonly blueId: string | null;
  readonly outcome: MatchHistoryOutcome;
  readonly winners: string | null;
  readonly reason: string;
  readonly timeControl: string | null;
  readonly startFen?: string;
  readonly finalFen: string;
  readonly moves: readonly string[];
  readonly remainingClocksMs?: readonly (number | null)[];
  readonly hadStandIn: boolean;
  readonly rewound: boolean;
  readonly endedAtIso: string;
  readonly extras: GenericHistoryExtras;
};

function encodeFriendPayload(
  input: FriendMatchArchiveInput,
  gameKind: MatchHistoryGameKind,
  chessCodec: ChessHistoryCodecPort | undefined
): { readonly payload: string; readonly payloadFlags: number } {
  if (
    gameKind === 'chess' &&
    chessCodec !== undefined &&
    !isChess960Fen(input.finalFen)
  ) {
    const encoded = encodeChessHistoryPayloadText(chessCodec, {
      moves: input.moves,
      ...(input.startFen === undefined ? {} : { startFen: input.startFen }),
      ...(input.remainingClocksMs === undefined
        ? {}
        : { remainingClocksMs: input.remainingClocksMs }),
    });
    if (encoded.ok) {
      return {
        payload: encoded.value,
        payloadFlags:
          META_FLAG.chessBinary |
          (input.remainingClocksMs !== undefined ? META_FLAG.clocksRounded : 0),
      };
    }
  }
  return {
    payload: encodeGenericHistoryPayload({
      v: 1,
      g: input.gameId,
      m: input.moves,
      ...(input.startFen === undefined ? {} : { f: input.startFen }),
      s: input.finalFen,
      ...(input.remainingClocksMs === undefined
        ? {}
        : { c: input.remainingClocksMs }),
      x: input.extras,
    }),
    payloadFlags: 0,
  };
}

export function buildFriendMatchHistoryRow(
  input: FriendMatchArchiveInput,
  chessCodec?: ChessHistoryCodecPort
): MatchHistoryRowWrite | null {
  const kindCode = META_CODES.gameKind(input.gameId);
  if (kindCode === 0) return null;
  const gameKind = asGameKind(input.gameId);
  const { payload, payloadFlags } = encodeFriendPayload(
    input,
    gameKind,
    chessCodec
  );
  const extraSeats = buildExtraSeats(
    input.id,
    { redId: input.redId, blueId: input.blueId },
    input.endedAtIso
  );
  const flags =
    META_FLAG.friendSpace |
    payloadFlags |
    (input.hadStandIn ? META_FLAG.hasStandIn : 0) |
    (input.rewound ? META_FLAG.rewound : 0) |
    (extraSeats.length > 0 ? META_FLAG.hasExtraSeats : 0) |
    META_FLAGS.winnersMask(splitSides(input.winners));
  const meta = MATCH_HISTORY_META.pack({
    codecVersion: MATCH_HISTORY_META_VERSION,
    gameKind,
    timeControlId: META_CODES.timeControl(input.timeControl),
    outcome: input.outcome,
    reasonCode: META_CODES.reason(input.reason),
    flags,
  });
  return {
    id: input.id,
    whiteId: input.whiteId,
    blackId: input.blackId,
    rematchOf: null,
    meta,
    ratings: null,
    payload,
    endedAt: input.endedAtIso,
    extraSeats,
    spaceId: input.spaceId,
  };
}

export function readArchivedPgn(
  tx: MinimalSqlWriter,
  gameId: string
): Promise<string> {
  return readArchivedPgnWith(sql, tx, gameId);
}

export async function archiveCompletedOnlineMatch(
  tx: MinimalSqlWriter,
  input: Omit<OnlineMatchArchiveInput, 'gameKind'>
): Promise<void> {
  const gameKind = inferMatchGameKind(input.timeControl, input.fen);
  const chessCodec =
    gameKind === 'chess' ? await loadRegisteredChessHistoryCodec() : undefined;
  const row = buildOnlineMatchHistoryRow({ ...input, gameKind }, chessCodec);
  await insertMatchHistoryRows(tx, [row], input.endedAtIso);
}

export type SeatKindEntry = MatchHistorySeatKindCode;

function writeExtraSeatsBatch(
  tx: MinimalSqlWriter,
  extraSeats: readonly MatchHistoryExtraSeatWrite[],
  nowIso: string
): Promise<unknown> {
  if (extraSeats.length === 0) return Promise.resolve();
  return tx.run(sql`INSERT INTO match_history_extra_seats
    (id, match_id, owner_id, seat, ended_at, created_at, updated_at, deleted_at)
    VALUES ${bulk(
      extraSeats.map((seat) => [
        seat.id,
        seat.matchId,
        seat.ownerId,
        seat.seat,
        seat.endedAt,
        nowIso,
        nowIso,
        null,
      ])
    )} ON CONFLICT (match_id, seat) DO NOTHING`);
}

function writeSpacesBatch(
  tx: MinimalSqlWriter,
  spaces: readonly (MatchHistoryRowWrite & { readonly spaceId: string })[],
  nowIso: string
): Promise<unknown> {
  if (spaces.length === 0) return Promise.resolve();
  return tx.run(sql`INSERT INTO match_history_spaces
    (id, match_id, space_id, ended_at, created_at, updated_at, deleted_at)
    VALUES ${bulk(
      spaces.map((row) => [
        row.id,
        row.id,
        row.spaceId,
        row.endedAt,
        nowIso,
        nowIso,
        null,
      ])
    )} ON CONFLICT (match_id) DO NOTHING`);
}

export async function insertMatchHistoryRows(
  tx: MinimalSqlWriter,
  rows: readonly MatchHistoryRowWrite[],
  nowIso: string
): Promise<number> {
  if (rows.length === 0) return 0;
  const result = await tx.run(sql`INSERT INTO match_history
    (id, white_id, black_id, rematch_of, meta, ratings, payload, created_at, updated_at, deleted_at)
    VALUES ${bulk(
      rows.map((row) => [
        row.id,
        row.whiteId,
        row.blackId,
        row.rematchOf,
        row.meta,
        row.ratings,
        row.payload,
        row.endedAt,
        nowIso,
        null,
      ])
    )} ON CONFLICT (id) DO NOTHING`);
  const extraSeats = rows.flatMap((row) => row.extraSeats);
  const spaces = rows.filter(
    (row): row is MatchHistoryRowWrite & { readonly spaceId: string } =>
      row.spaceId !== undefined
  );
  await writeExtraSeatsBatch(tx, extraSeats, nowIso);
  await writeSpacesBatch(tx, spaces, nowIso);
  return typeof result === 'object' &&
    result !== null &&
    'changes' in result &&
    typeof result.changes === 'number'
    ? result.changes
    : 0;
}
