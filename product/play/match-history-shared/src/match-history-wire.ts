import {
  type ChessHistoryCodecPort,
  type DecodedMatchHistoryPayload,
  decodeMatchHistoryPayload,
} from './match-history-codec';
import { loadRegisteredChessHistoryCodec } from './match-history-codec-registry';
import { formatMatchHistoryPgn } from './match-history-export';
import type { MatchHistorySeatKindCode } from './match-history-extras';
import {
  hasMatchHistoryBinaryFlag,
  MATCH_HISTORY_META,
  MATCH_HISTORY_META_VERSION,
  MATCH_HISTORY_RATINGS,
  type MatchHistoryMeta,
  META_CODES,
  META_FLAG,
  META_FLAGS,
} from './match-history-meta';

type Row = Record<string, unknown>;
type Side = 'white' | 'black' | 'red' | 'blue';
const SIDES: readonly Side[] = ['white', 'black', 'red', 'blue'];

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function wireSeatId(
  matchId: string,
  side: Side,
  rawId: unknown,
  erased: readonly Side[]
): string | null {
  if (erased.includes(side)) return `deleted:${matchId}:${side}`;
  return stringOrNull(rawId);
}

function lastClockForParity(
  clocks: readonly (number | null)[] | null | undefined,
  parity: number
): number | null {
  if (!clocks) return null;
  for (let index = clocks.length - 1; index >= 0; index -= 1) {
    if (index % 2 !== parity) continue;
    const value = clocks[index];
    if (typeof value === 'number') return value;
  }
  return null;
}

function decodeWireReplay(
  row: Readonly<Row>,
  meta: MatchHistoryMeta,
  labels: { readonly white: string; readonly black: string },
  chessCodec?: ChessHistoryCodecPort
) {
  const decoded = decodeMatchHistoryPayload(row, chessCodec);
  if (decoded.kind === 'chess') {
    const sanMoves = decoded.moves.map((move) => move.san);
    return {
      fen: decoded.finalFen,
      pgn:
        sanMoves.length === 0
          ? ''
          : formatMatchHistoryPgn({
              meta,
              whiteLabel: labels.white,
              blackLabel: labels.black,
              sanMoves,
              startFen: decoded.startFen,
            }),
      unlistedReason: null,
      revision: decoded.moves.length,
      whiteMs: lastClockForParity(decoded.remainingClocksMs, 0),
      blackMs: lastClockForParity(decoded.remainingClocksMs, 1),
    };
  }
  if (decoded.kind === 'generic') {
    return {
      fen: decoded.finalFen ?? '',
      pgn: decoded.extras?.pg ?? decoded.moves[0] ?? '',
      unlistedReason: decoded.extras?.or ?? null,
      revision: decoded.moves.length,
      whiteMs: lastClockForParity(decoded.remainingClocksMs, 0),
      blackMs: lastClockForParity(decoded.remainingClocksMs, 1),
    };
  }
  return {
    fen: '',
    pgn: '',
    unlistedReason: null,
    revision: 0,
    whiteMs: null,
    blackMs: null,
  };
}

function wireRatings(meta: MatchHistoryMeta, rawRatings: unknown) {
  const rated =
    meta.codecVersion === MATCH_HISTORY_META_VERSION &&
    (meta.flags & (META_FLAG.rated | META_FLAG.friendSpace)) ===
      META_FLAG.rated;
  const ratings = rated ? MATCH_HISTORY_RATINGS.unpack(rawRatings) : null;
  const wProv = (meta.flags & META_FLAG.whiteProvisional) !== 0 ? '?' : '';
  const bProv = (meta.flags & META_FLAG.blackProvisional) !== 0 ? '?' : '';
  return {
    stakes: rated ? 'rated' : 'casual',
    white_rating:
      ratings === null ? null : `${String(ratings.whiteBefore)}${wProv}`,
    black_rating:
      ratings === null ? null : `${String(ratings.blackBefore)}${bProv}`,
    red_rating: null,
    blue_rating: null,
    white_rating_diff: ratings?.whiteDiff ?? null,
    black_rating_diff: ratings?.blackDiff ?? null,
    red_rating_diff: null,
    blue_rating_diff: null,
  };
}

function wireSeatsAndLabels(row: Readonly<Row>, meta: MatchHistoryMeta) {
  const id = String(row['id'] ?? '');
  const erased = META_FLAGS.erasedSeats(meta.flags);
  const winners = META_FLAGS.winners(meta.flags);
  const standIns = META_FLAGS.standIns(meta.flags);
  return {
    id,
    white_id: wireSeatId(id, 'white', row['white_id'], erased),
    black_id: wireSeatId(id, 'black', row['black_id'], erased),
    red_id: wireSeatId(id, 'red', row['red_id'], erased),
    blue_id: wireSeatId(id, 'blue', row['blue_id'], erased),
    whiteLabel: MATCH_HISTORY_META.seatLabel(
      stringOrNull(row['white_id']),
      erased.includes('white')
    ),
    blackLabel: MATCH_HISTORY_META.seatLabel(
      stringOrNull(row['black_id']),
      erased.includes('black')
    ),
    winners: winners.length > 0 ? winners.join(',') : null,
    standIns: standIns.length > 0 ? standIns.join(',') : null,
  };
}

export function formatOnlineWireRow(
  row: Readonly<Row>,
  chessCodec?: ChessHistoryCodecPort
): Row {
  const meta = MATCH_HISTORY_META.unpack(row['meta']);
  if (meta === null) return { ...row };
  const s = wireSeatsAndLabels(row, meta);
  const replay = decodeWireReplay(
    row,
    meta,
    { white: s.whiteLabel, black: s.blackLabel },
    chessCodec
  );
  return {
    id: s.id,
    created_at: row['created_at'],
    updated_at: row['updated_at'] ?? row['created_at'],
    deleted_at: row['deleted_at'] ?? null,
    match_id: s.id,
    white_id: s.white_id,
    black_id: s.black_id,
    red_id: s.red_id,
    blue_id: s.blue_id,
    fen: replay.fen,
    pgn: replay.pgn,
    turn_times: null,
    revision: replay.revision,
    turn: '',
    outcome: meta.outcome,
    winners: s.winners,
    reason: replay.unlistedReason ?? META_CODES.reasonLabel(meta.reasonCode),
    time_control: META_CODES.timeControlLabel(meta.timeControlId),
    white_ms: replay.whiteMs,
    black_ms: replay.blackMs,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: null,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    draw_votes: null,
    rematch_votes: null,
    rematch_of: row['rematch_of'] ?? null,
    ...wireRatings(meta, row['ratings']),
    setup_ready: null,
    turn_due_ms: null,
    turn_due_revision: null,
    stand_ins: s.standIns,
    seat_changes: null,
  };
}

const SEAT_KIND_NAMES: Readonly<
  Record<
    MatchHistorySeatKindCode,
    'person' | 'bot' | 'local' | 'open' | 'closed' | 'invitation'
  >
> = {
  p: 'person',
  b: 'bot',
  l: 'local',
  o: 'open',
  c: 'closed',
  i: 'invitation',
};

function participantFromWire(
  side: Side,
  rawId: unknown,
  erased: readonly Side[],
  code: MatchHistorySeatKindCode | undefined
) {
  if (erased.includes(side)) return { kind: 'person', person: 'deleted' };
  const id = stringOrNull(rawId);
  if (id !== null) return { kind: 'person', person: id };
  const kind = code === undefined ? 'closed' : SEAT_KIND_NAMES[code];
  return kind === 'person' || kind === 'invitation'
    ? { kind: 'person', person: 'deleted' }
    : { kind, person: '' };
}

function parseClockMinutesAndInc(
  meta: MatchHistoryMeta,
  decoded: DecodedMatchHistoryPayload
): { readonly minutes: number; readonly increment: number } {
  if (decoded.kind === 'generic' && decoded.extras?.mn !== undefined) {
    return { minutes: decoded.extras.mn, increment: decoded.extras.inc ?? 0 };
  }
  const label = META_CODES.timeControlLabel(meta.timeControlId);
  const match = label ? /^(\d+)\+(\d+)$/.exec(label) : null;
  return match === null
    ? { minutes: 0, increment: 0 }
    : { minutes: Number(match[1]), increment: Number(match[2]) };
}

function sessionMovesFromDecoded(decoded: DecodedMatchHistoryPayload) {
  if (decoded.kind === 'chess') {
    return decoded.moves.map((move) => ({ uci: move.uci, san: move.san }));
  }
  if (decoded.kind === 'generic') {
    const sans = decoded.extras?.san;
    return decoded.moves.map((uci, index) => ({
      uci,
      san: sans?.[index] ?? uci,
    }));
  }
  return [];
}

function sessionOutcomeText(
  meta: MatchHistoryMeta,
  decoded: DecodedMatchHistoryPayload
): string {
  if (decoded.kind === 'generic' && decoded.extras?.to !== undefined) {
    return decoded.extras.to;
  }
  const winners = META_FLAGS.winners(meta.flags);
  if (meta.outcome === 'draw' && winners.length > 0) {
    return `${winners.join(' and ')} win`;
  }
  return meta.outcome;
}

function parseIsoMs(raw: unknown): number {
  if (raw instanceof Date) return raw.getTime();
  const parsed = typeof raw === 'string' ? Date.parse(raw) : Number.NaN;
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
}

function activeSidesOf(
  seats: Readonly<
    Record<Side, { readonly kind: string; readonly person: string }>
  >
): readonly Side[] {
  let count = 2;
  if (seats.red.kind !== 'closed') count = 3;
  if (seats.blue.kind !== 'closed') count = 4;
  return SIDES.slice(0, count);
}

function remainingFromDecoded(
  decoded: DecodedMatchHistoryPayload
): Readonly<Record<Side, number>> {
  const clocks =
    decoded.kind === 'chess' || decoded.kind === 'generic'
      ? decoded.remainingClocksMs
      : null;
  return {
    white: lastClockForParity(clocks, 0) ?? 0,
    black: lastClockForParity(clocks, 1) ?? 0,
    red: 0,
    blue: 0,
  };
}

function sessionIdOf(row: Readonly<Row>): string {
  const spaceId = stringOrNull(row['space_id']) ?? '';
  const fullId = String(row['id'] ?? '');
  const prefix = spaceId.length > 0 ? `${spaceId}:` : '';
  const trimmed = fullId.startsWith(prefix)
    ? fullId.slice(prefix.length)
    : fullId;
  return trimmed || fullId;
}

function sessionMetaFields(
  row: Readonly<Row>,
  meta: MatchHistoryMeta,
  decoded: DecodedMatchHistoryPayload
) {
  const endedAt = parseIsoMs(row['ended_at'] ?? row['created_at']);
  const extras = decoded.kind === 'generic' ? decoded.extras : undefined;
  const startedAt =
    extras?.st !== undefined ? Math.max(0, endedAt - extras.st) : endedAt;
  return {
    id: sessionIdOf(row),
    creator:
      stringOrNull(row['white_id']) ??
      stringOrNull(row['black_id']) ??
      'deleted',
    mode: extras?.gm ?? 'vs-human',
    endedAt,
    startedAt,
    ...parseClockMinutesAndInc(meta, decoded),
    df: extras?.df,
    reason: extras?.or ?? META_CODES.reasonLabel(meta.reasonCode),
  };
}

function buildFriendSeats(
  row: Readonly<Row>,
  meta: MatchHistoryMeta,
  decoded: DecodedMatchHistoryPayload
) {
  const erased = META_FLAGS.erasedSeats(meta.flags);
  const codes = decoded.kind === 'generic' ? decoded.extras?.sk : undefined;
  return {
    white: participantFromWire('white', row['white_id'], erased, codes?.[0]),
    black: participantFromWire('black', row['black_id'], erased, codes?.[1]),
    red: participantFromWire('red', row['red_id'], erased, codes?.[2]),
    blue: participantFromWire('blue', row['blue_id'], erased, codes?.[3]),
  };
}

function difficultyMap(df: readonly string[] | undefined) {
  return {
    white: df?.[0] ?? 'medium',
    black: df?.[1] ?? 'medium',
    red: df?.[2] ?? 'medium',
    blue: df?.[3] ?? 'medium',
  };
}

export function reconstructFriendSessionJson(
  row: Readonly<Row>,
  chessCodec?: ChessHistoryCodecPort
): string | null {
  const rawMeta = row['mh_m'] ?? row['meta'];
  const meta = MATCH_HISTORY_META.unpack(rawMeta);
  if (meta === null) return null;
  const decoded = decodeMatchHistoryPayload(
    { meta: rawMeta, payload: row['record'] ?? row['payload'] },
    chessCodec
  );
  if (decoded.kind === 'error') return null;
  const seats = buildFriendSeats(row, meta, decoded);
  const info = sessionMetaFields(row, meta, decoded);
  const moves = sessionMovesFromDecoded(decoded);
  return JSON.stringify({
    id: info.id,
    creator: info.creator,
    mode: info.mode,
    status: 'completed',
    ...seats,
    sides: activeSidesOf(seats),
    ready: [],
    minutes: info.minutes,
    increment: info.increment,
    difficulty: difficultyMap(info.df),
    revision: moves.length,
    startedAt: info.startedAt,
    endedAt: info.endedAt,
    turnStartedAt: null,
    remaining: remainingFromDecoded(decoded),
    turn: 'white',
    fen: decoded.finalFen ?? 'unknown',
    moves,
    outcome: sessionOutcomeText(meta, decoded),
    outcomeReason: info.reason,
    ...((meta.flags & META_FLAG.rewound) !== 0 ? { rewound: true } : {}),
    drawAcceptedBy: [],
    drawOfferedBy: '',
    declinedOffers: [],
    awaiting: [],
    committed: [],
    standIns: [],
    hadStandIn: (meta.flags & META_FLAG.hasStandIn) !== 0,
  });
}

export function decodeFriendSessionRow(
  row: Readonly<Row>,
  chessCodec?: ChessHistoryCodecPort
): Row | null {
  if (row['mh_m'] === null || row['mh_m'] === undefined) {
    if (!('mh_m' in row)) return { ...row };
    const { mh_m: _m, ...legacy } = row;
    return legacy;
  }
  const meta = MATCH_HISTORY_META.unpack(row['mh_m']);
  if (meta === null) return null;
  const id = String(row['id'] ?? '');
  const erased = META_FLAGS.erasedSeats(meta.flags);
  const winners = META_FLAGS.winners(meta.flags);
  const record = reconstructFriendSessionJson(row, chessCodec);
  if (record === null) return null;
  return {
    id,
    space_id: row['space_id'],
    game_id: row['game_id'],
    white_id: wireSeatId(id, 'white', row['white_id'], erased),
    black_id: wireSeatId(id, 'black', row['black_id'], erased),
    red_id: wireSeatId(id, 'red', row['red_id'], erased),
    blue_id: wireSeatId(id, 'blue', row['blue_id'], erased),
    outcome: meta.outcome,
    winners: winners.length > 0 ? winners.join(',') : null,
    started_at: row['started_at'],
    ended_at: row['ended_at'],
    record,
    created_at: row['created_at'],
    updated_at: row['updated_at'],
    deleted_at: row['deleted_at'] ?? null,
  };
}

export async function codecForMatchHistoryRows(
  rows: readonly Row[]
): Promise<ChessHistoryCodecPort | undefined> {
  const needsChess = rows.some((row) => hasMatchHistoryBinaryFlag(row['mh_m']));
  return needsChess ? loadRegisteredChessHistoryCodec() : undefined;
}
