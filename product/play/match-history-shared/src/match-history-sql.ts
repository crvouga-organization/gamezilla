import sql from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import {
  type ChessHistoryCodecPort,
  decodeMatchHistoryPayload,
} from './match-history-codec';
import { formatMatchHistoryPgn } from './match-history-export';
import {
  EXTRA_SEAT_NUMBER,
  MATCH_HISTORY_META,
  MATCH_HISTORY_META_VERSION,
  MATCH_HISTORY_RATINGS,
  type MatchHistoryMeta,
  META_CODES,
  META_FLAG,
  META_FLAGS,
} from './match-history-meta';
import { formatOnlineWireRow } from './match-history-wire';

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function sessionColumnsOf(
  row: Record<string, unknown>
): Record<string, unknown> {
  const { mh_m: _m, mh_r: _r, mh_p: _p, mh_begun: _begun, ...columns } = row;
  return columns;
}

function mergeArchivedBegunRow(
  row: Record<string, unknown>,
  archived: Record<string, unknown>
): Record<string, unknown> {
  return {
    ...sessionColumnsOf(row),
    white_id: archived['white_id'],
    black_id: archived['black_id'],
    red_id: archived['red_id'],
    blue_id: archived['blue_id'],
    fen: row['fen'] || archived['fen'],
    pgn: row['pgn'] || archived['pgn'],
    reason: row['reason'] || archived['reason'],
    white_rating: row['white_rating'] ?? archived['white_rating'],
    black_rating: row['black_rating'] ?? archived['black_rating'],
    white_rating_diff:
      row['white_rating_diff'] ?? archived['white_rating_diff'],
    black_rating_diff:
      row['black_rating_diff'] ?? archived['black_rating_diff'],
  };
}

export function decodeUnionSessionGameRow(
  row: Record<string, unknown>,
  chessCodec?: ChessHistoryCodecPort
): Record<string, unknown> {
  if (row['mh_m'] === null || row['mh_m'] === undefined) {
    if (!('mh_m' in row)) return row;
    return sessionColumnsOf(row);
  }
  const archived = formatOnlineWireRow(
    {
      id: row['id'],
      created_at: row['created_at'],
      updated_at: row['updated_at'],
      deleted_at: row['deleted_at'],
      white_id: row['white_id'],
      black_id: row['black_id'],
      red_id: row['red_id'],
      blue_id: row['blue_id'],
      rematch_of: row['rematch_of'],
      meta: row['mh_m'],
      ratings: row['mh_r'],
      payload: row['mh_p'],
    },
    chessCodec
  );
  return Number(row['mh_begun']) !== 1
    ? archived
    : mergeArchivedBegunRow(row, archived);
}

function hydrateReplayFields(
  row: Readonly<Record<string, unknown>>,
  meta: NonNullable<ReturnType<typeof MATCH_HISTORY_META.unpack>>,
  labels: { readonly white: string; readonly black: string },
  chessCodec?: ChessHistoryCodecPort
) {
  const decoded = decodeMatchHistoryPayload(row, chessCodec);
  if (decoded.kind === 'chess') {
    const sanMoves = decoded.moves.map((move) => move.san);
    return {
      fen: decoded.finalFen,
      pgn: formatMatchHistoryPgn({
        meta,
        whiteLabel: labels.white,
        blackLabel: labels.black,
        sanMoves,
      }),
      codec_version: decoded.version,
      remaining_clocks_ms: decoded.remainingClocksMs,
      clock_resolution_policy: decoded.clockResolutionPolicy,
    };
  }
  if (decoded.kind === 'generic') {
    return {
      fen: decoded.finalFen ?? '',
      pgn: '',
      codec_version: decoded.version,
      remaining_clocks_ms: decoded.remainingClocksMs ?? null,
    };
  }
  return { fen: '', pgn: '', codec_version: meta.codecVersion };
}

function buildSeatFields(
  row: Readonly<Record<string, unknown>>,
  meta: NonNullable<ReturnType<typeof MATCH_HISTORY_META.unpack>>
) {
  const erased = META_FLAGS.erasedSeats(meta.flags);
  const winners = META_FLAGS.winners(meta.flags);
  const standIns = META_FLAGS.standIns(meta.flags);
  const whiteLabel = MATCH_HISTORY_META.seatLabel(
    stringOrNull(row['white_id']),
    erased.includes('white')
  );
  const blackLabel = MATCH_HISTORY_META.seatLabel(
    stringOrNull(row['black_id']),
    erased.includes('black')
  );
  return {
    erased,
    winners: winners.length > 0 ? winners.join(',') : null,
    standIns: standIns.length > 0 ? standIns.join(',') : null,
    whiteLabel,
    blackLabel,
  };
}

function buildRatingFields(meta: MatchHistoryMeta, rawRatings: unknown) {
  const rated =
    meta.codecVersion === MATCH_HISTORY_META_VERSION &&
    (meta.flags & (META_FLAG.rated | META_FLAG.friendSpace)) ===
      META_FLAG.rated;
  const ratings = rated ? MATCH_HISTORY_RATINGS.unpack(rawRatings) : null;
  return {
    stakes: rated ? 'rated' : 'casual',
    white_rating: ratings === null ? null : String(ratings.whiteBefore),
    black_rating: ratings === null ? null : String(ratings.blackBefore),
    white_rating_diff: ratings?.whiteDiff ?? null,
    black_rating_diff: ratings?.blackDiff ?? null,
  };
}

export function normalizeMatchHistoryRow(
  row: Readonly<Record<string, unknown>>,
  chessCodec?: ChessHistoryCodecPort
): Record<string, unknown> {
  const meta = MATCH_HISTORY_META.unpack(row['meta']);
  if (meta === null) return { ...row };
  const seats = buildSeatFields(row, meta);
  const replay = hydrateReplayFields(
    row,
    meta,
    { white: seats.whiteLabel, black: seats.blackLabel },
    chessCodec
  );
  return {
    id: row['id'],
    white_id: row['white_id'] ?? null,
    black_id: row['black_id'] ?? null,
    red_id: row['red_id'] ?? null,
    blue_id: row['blue_id'] ?? null,
    outcome: meta.outcome,
    winners: seats.winners,
    reason: META_CODES.reasonLabel(meta.reasonCode),
    time_control: META_CODES.timeControlLabel(meta.timeControlId),
    stand_ins: seats.standIns,
    rematch_of: row['rematch_of'] ?? null,
    ...buildRatingFields(meta, row['ratings']),
    game_id: meta.gameKind === 'unknown' ? null : meta.gameKind,
    created_at: row['created_at'],
    updated_at: row['updated_at'] ?? row['created_at'],
    deleted_at: row['deleted_at'] ?? null,
    erased_seats: seats.erased,
    white_label: seats.whiteLabel,
    black_label: seats.blackLabel,
    source: 'match_history',
    ...replay,
    revision: 0,
    turn: '',
    draw_offer_by: '',
    rematch_offer_by: '',
    setup_ready: null,
    white_ms: null,
    black_ms: null,
    clock_at_ms: null,
    paused_at_ms: null,
    has_clocks_rounded: (meta.flags & META_FLAG.clocksRounded) !== 0,
  };
}

export async function eraseMatchHistory(ctx: MutationCtx): Promise<void> {
  const actorId = ctx.env.actorId;
  const iso = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
  await ctx.tx.run(sql`UPDATE match_history
    SET white_id = NULL,
        meta = CASE WHEN ((meta / 1073741824) % 2) = 0
          THEN meta + 1073741824 ELSE meta END,
        updated_at = ${iso}
    WHERE white_id = ${actorId}`);
  await ctx.tx.run(sql`UPDATE match_history
    SET black_id = NULL,
        meta = CASE WHEN ((meta / 2147483648) % 2) = 0
          THEN meta + 2147483648 ELSE meta END,
        updated_at = ${iso}
    WHERE black_id = ${actorId}`);
  await ctx.tx.run(sql`UPDATE match_history
    SET meta = CASE WHEN ((meta / 4294967296) % 2) = 0
          THEN meta + 4294967296 ELSE meta END,
        updated_at = ${iso}
    WHERE id IN (SELECT match_id FROM match_history_extra_seats
      WHERE owner_id = ${actorId} AND seat = ${EXTRA_SEAT_NUMBER.red})`);
  await ctx.tx.run(sql`UPDATE match_history
    SET meta = CASE WHEN ((meta / 8589934592) % 2) = 0
          THEN meta + 8589934592 ELSE meta END,
        updated_at = ${iso}
    WHERE id IN (SELECT match_id FROM match_history_extra_seats
      WHERE owner_id = ${actorId} AND seat = ${EXTRA_SEAT_NUMBER.blue})`);
  await ctx.tx.run(sql`UPDATE match_history_extra_seats
    SET owner_id = NULL, updated_at = ${iso}
    WHERE owner_id = ${actorId}`);
}
