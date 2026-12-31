import sql, { join, type Sql } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type {
  MutationCtx,
  MutationDb,
} from '@platform/sync-engine-shared/mutations-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import {
  type ChessHistoryCodecPort,
  decodeMatchHistoryPayload,
  formatMatchHistoryPgn,
} from './match-history-codec';
import {
  erasedSeatsFromFlags,
  EXTRA_SEAT_NUMBER,
  META_FLAG,
  metaHasErasedSeat,
  reasonLabelOf,
  seatLabelOrDeleted,
  standInsFromFlags,
  timeControlFromCode,
  unpackMatchHistoryMeta,
  unpackMatchHistoryRatings,
  winnersFromFlags,
} from './match-history-meta';

export function matchHistoryOutcomeSql(): Sql<unknown> {
  return sql`CASE
    WHEN ((mh.meta / 524288) % 8) = 1 THEN 'white'
    WHEN ((mh.meta / 524288) % 8) = 2 THEN 'black'
    WHEN ((mh.meta / 524288) % 8) = 3 THEN 'red'
    WHEN ((mh.meta / 524288) % 8) = 4 THEN 'blue'
    WHEN ((mh.meta / 524288) % 8) = 5 THEN 'draw'
    WHEN ((mh.meta / 524288) % 8) = 6 THEN 'unscored'
    ELSE 'aborted'
  END`;
}

export function matchHistoryWinnersSql(): Sql<unknown> {
  return sql`(
    CASE WHEN ((mh.meta / 274877906944) % 2) <> 0 THEN 'white,' ELSE '' END ||
    CASE WHEN ((mh.meta / 549755813888) % 2) <> 0 THEN 'black,' ELSE '' END ||
    CASE WHEN ((mh.meta / 1099511627776) % 2) <> 0 THEN 'red,' ELSE '' END ||
    CASE WHEN ((mh.meta / 2199023255552) % 2) <> 0 THEN 'blue,' ELSE '' END
  )`;
}

export function matchHistoryStandInsSql(): Sql<unknown> {
  return sql`(
    CASE WHEN ((mh.meta / 4398046511104) % 2) <> 0 THEN 'white,' ELSE '' END ||
    CASE WHEN ((mh.meta / 8796093022208) % 2) <> 0 THEN 'black,' ELSE '' END ||
    CASE WHEN ((mh.meta / 17592186044416) % 2) <> 0 THEN 'red,' ELSE '' END ||
    CASE WHEN ((mh.meta / 35184372088832) % 2) <> 0 THEN 'blue,' ELSE '' END
  )`;
}

export function matchHistoryGameKindSql(): Sql<unknown> {
  return sql`CASE
    WHEN ((mh.meta / 16) % 32) = 1 THEN 'chess'
    WHEN ((mh.meta / 16) % 32) = 2 THEN 'chess960'
    WHEN ((mh.meta / 16) % 32) = 3 THEN 'king-of-the-hill'
    WHEN ((mh.meta / 16) % 32) = 4 THEN 'three-check'
    WHEN ((mh.meta / 16) % 32) = 5 THEN 'quoridor'
    WHEN ((mh.meta / 16) % 32) = 6 THEN 'quoridor-four'
    WHEN ((mh.meta / 16) % 32) = 7 THEN 'hearts'
    WHEN ((mh.meta / 16) % 32) = 8 THEN 'battleship'
    WHEN ((mh.meta / 16) % 32) = 9 THEN 'connect-four'
    WHEN ((mh.meta / 16) % 32) = 10 THEN 'word-tiles'
    WHEN ((mh.meta / 16) % 32) = 11 THEN 'pong'
    WHEN ((mh.meta / 16) % 32) = 12 THEN 'light-cycles'
    WHEN ((mh.meta / 16) % 32) = 13 THEN 'numberlink'
    WHEN ((mh.meta / 16) % 32) = 14 THEN 'sokoban'
    ELSE ''
  END`;
}

export function matchHistoryTimeControlSql(): Sql<unknown> {
  return sql`CASE
    WHEN ((mh.meta / 512) % 1024) = 1 THEN '1+0'
    WHEN ((mh.meta / 512) % 1024) = 2 THEN '2+1'
    WHEN ((mh.meta / 512) % 1024) = 3 THEN '3+0'
    WHEN ((mh.meta / 512) % 1024) = 4 THEN '3+2'
    WHEN ((mh.meta / 512) % 1024) = 5 THEN '5+0'
    WHEN ((mh.meta / 512) % 1024) = 6 THEN '5+3'
    WHEN ((mh.meta / 512) % 1024) = 7 THEN '10+0'
    WHEN ((mh.meta / 512) % 1024) = 8 THEN '10+5'
    WHEN ((mh.meta / 512) % 1024) = 9 THEN '15+10'
    WHEN ((mh.meta / 512) % 1024) = 10 THEN '30+0'
    WHEN ((mh.meta / 512) % 1024) = 11 THEN '30+20'
    WHEN ((mh.meta / 512) % 1024) = 12 THEN '1d'
    WHEN ((mh.meta / 512) % 1024) = 13 THEN '3d'
    WHEN ((mh.meta / 512) % 1024) = 14 THEN '7d'
    ELSE NULL
  END`;
}

export function matchHistoryFinishedPredicate(): Sql<unknown> {
  return sql`((mh.meta / 524288) % 8) IN (1, 2, 3, 4, 5) AND mh.deleted_at IS NULL`;
}

export function matchHistoryOnlinePredicate(): Sql<unknown> {
  return sql`((mh.meta / 268435456) % 2) = 0`;
}

export function matchHistoryFriendPredicate(): Sql<unknown> {
  return sql`((mh.meta / 268435456) % 2) <> 0`;
}

export function decodeUnionSessionGameRow(
  row: Record<string, unknown>
): Record<string, unknown> {
  if (row['mh_m'] === null || row['mh_m'] === undefined) {
    if (!('mh_m' in row)) return row;
    const { mh_m: _m, mh_r: _r, mh_p: _p, ...legacy } = row;
    return legacy;
  }
  return normalizeMatchHistoryRow({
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
  });
}

function matchHistorySeatIdsForMeta(
  row: Readonly<Record<string, unknown>>
): string[] {
  const out: string[] = [];
  for (const key of ['white_id', 'black_id', 'owner_id']) {
    const value = row[key];
    if (typeof value === 'string' && value.length > 0) out.push(value);
  }
  return out;
}

async function spaceMatchTopics(
  row: Readonly<Record<string, unknown>>,
  db?: MutationDb
): Promise<readonly (`room:${string}` | `user:${string}`)[]> {
  const topics = new Set<`room:${string}` | `user:${string}`>();
  if (typeof row['space_id'] === 'string' && row['space_id'].length > 0) {
    topics.add(`room:${row['space_id']}`);
  }
  const matchId = row['match_id'];
  if (db !== undefined && typeof matchId === 'string' && matchId.length > 0) {
    const seats = await db.query(sql<Record<string, unknown>>`
      SELECT mh.white_id, mh.black_id, es.owner_id
      FROM match_history AS mh
      LEFT JOIN match_history_extra_seats AS es ON es.match_id = mh.id
      WHERE mh.id = ${matchId}`);
    for (const seat of seats) {
      for (const person of matchHistorySeatIdsForMeta(seat)) {
        topics.add(`user:${person}`);
      }
    }
  }
  return [...topics];
}

export const MATCH_HISTORY_TOPIC_MAP = {
  match_history: {
    topics: (row) =>
      matchHistorySeatIdsForMeta(row).map((person) => `user:${person}` as const),
    reachesBehindBookmarks: (row) => metaHasErasedSeat(row['meta']),
  },
  match_history_extra_seats: {
    topics: (row) =>
      typeof row['owner_id'] === 'string' && row['owner_id'].length > 0
        ? [`user:${row['owner_id']}` as const]
        : [],
  },
  match_history_spaces: {
    topics: (row, _ctx, db) => spaceMatchTopics(row, db),
  },
} satisfies TopicMap;

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function hydrateReplayFields(
  row: Readonly<Record<string, unknown>>,
  meta: NonNullable<ReturnType<typeof unpackMatchHistoryMeta>>,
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
  meta: NonNullable<ReturnType<typeof unpackMatchHistoryMeta>>
) {
  const erased = erasedSeatsFromFlags(meta.flags);
  const winners = winnersFromFlags(meta.flags);
  const standIns = standInsFromFlags(meta.flags);
  const whiteLabel = seatLabelOrDeleted(
    stringOrNull(row['white_id']),
    erased.includes('white')
  );
  const blackLabel = seatLabelOrDeleted(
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

function buildRatingFields(rawRatings: unknown) {
  const ratings = unpackMatchHistoryRatings(rawRatings);
  return {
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
  const meta = unpackMatchHistoryMeta(row['meta']);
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
    reason: reasonLabelOf(meta.reasonCode),
    time_control: timeControlFromCode(meta.timeControlId),
    stand_ins: seats.standIns,
    rematch_of: row['rematch_of'] ?? null,
    ...buildRatingFields(row['ratings']),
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

async function eraseSeatIds(
  ctx: MutationCtx,
  matchIds: readonly string[],
  seat: 'red' | 'blue',
  iso: string
): Promise<void> {
  if (matchIds.length === 0) return;
  await runSqlChunks(matchIds, 200, async (chunk: readonly string[]) => {
    await ctx.tx.run(
      seat === 'red'
        ? sql`UPDATE match_history
            SET meta = CASE WHEN ((meta / 4294967296) % 2) = 0
              THEN meta + 4294967296 ELSE meta END,
                updated_at = ${iso}
            WHERE id IN (${join(chunk)})`
        : sql`UPDATE match_history
            SET meta = CASE WHEN ((meta / 8589934592) % 2) = 0
              THEN meta + 8589934592 ELSE meta END,
                updated_at = ${iso}
            WHERE id IN (${join(chunk)})`
    );
  });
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
  const extraSeats = await ctx.tx.query(sql<{
    readonly match_id: string;
    readonly seat: number;
  }>`SELECT match_id, seat FROM match_history_extra_seats
    WHERE owner_id = ${actorId}`);
  if (extraSeats.length === 0) return;
  await ctx.tx.run(sql`UPDATE match_history_extra_seats
    SET owner_id = NULL, updated_at = ${iso}
    WHERE owner_id = ${actorId}`);
  const redIds = extraSeats
    .filter((row) => Number(row.seat) === EXTRA_SEAT_NUMBER.red)
    .map((row) => row.match_id);
  const blueIds = extraSeats
    .filter((row) => Number(row.seat) === EXTRA_SEAT_NUMBER.blue)
    .map((row) => row.match_id);
  await eraseSeatIds(ctx, redIds, 'red', iso);
  await eraseSeatIds(ctx, blueIds, 'blue', iso);
}
