import sql, { join, raw, type Sql } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import {
  type ChessHistoryCodecPort,
  decodeMatchHistoryPayload,
  formatMatchHistoryPgn,
} from './match-history-codec';
import {
  erasedSeatsFromFlags,
  EXTRA_SEAT_NUMBER,
  MATCH_HISTORY_GAME_KINDS,
  META_ERASED_BLACK_SQL,
  META_ERASED_BLUE_SQL,
  META_ERASED_MASK_SQL,
  META_ERASED_RED_SQL,
  META_ERASED_WHITE_SQL,
  META_FLAG,
  META_FRIEND_SPACE_BIT,
  META_OUTCOME_FINISHED_SQL,
  META_OUTCOME_MASK_SQL,
  metaHasErasedSeat,
  reasonLabelOf,
  seatLabelOrDeleted,
  standInsFromFlags,
  timeControlFromCode,
  unpackMatchHistoryMeta,
  unpackMatchHistoryRatings,
  winnersFromFlags,
} from './match-history-meta';
import { TIME_CONTROLS } from './time-control';

export function matchHistoryOutcomeSql(alias = 'mh'): Sql<unknown> {
  const col = raw(`${alias}.meta`);
  return sql`CASE (${col} & ${raw(META_OUTCOME_MASK_SQL)})
    WHEN ${raw(String(1n << 19n))} THEN 'white'
    WHEN ${raw(String(2n << 19n))} THEN 'black'
    WHEN ${raw(String(3n << 19n))} THEN 'red'
    WHEN ${raw(String(4n << 19n))} THEN 'blue'
    WHEN ${raw(String(5n << 19n))} THEN 'draw'
    WHEN ${raw(String(6n << 19n))} THEN 'unscored'
    ELSE 'aborted'
  END`;
}

function flagListSql(
  alias: string,
  entries: readonly (readonly [number, string])[]
): Sql<unknown> {
  const col = raw(`${alias}.meta`);
  const parts = entries.map(([flag, name]) => {
    const bit = raw(String(BigInt(flag) << 27n));
    return sql`CASE WHEN (${col} & ${bit}) <> 0 THEN '${raw(name)},' ELSE '' END`;
  });
  return sql`(${join(parts, ' || ')})`;
}

export function matchHistoryWinnersSql(alias = 'mh'): Sql<unknown> {
  return flagListSql(alias, [
    [META_FLAG.winnerWhite, 'white'],
    [META_FLAG.winnerBlack, 'black'],
    [META_FLAG.winnerRed, 'red'],
    [META_FLAG.winnerBlue, 'blue'],
  ]);
}

export function matchHistoryStandInsSql(alias = 'mh'): Sql<unknown> {
  return flagListSql(alias, [
    [META_FLAG.standInWhite, 'white'],
    [META_FLAG.standInBlack, 'black'],
    [META_FLAG.standInRed, 'red'],
    [META_FLAG.standInBlue, 'blue'],
  ]);
}

export function matchHistoryGameKindSql(alias = 'mh'): Sql<unknown> {
  const col = raw(`${alias}.meta`);
  const branches = MATCH_HISTORY_GAME_KINDS.flatMap((kind, index) =>
    index === 0 || kind === 'custom'
      ? []
      : [sql`WHEN ${raw(String(index << 4))} THEN '${raw(kind)}'`]
  );
  return sql`CASE (${col} & 496) ${join(branches, ' ')} ELSE '' END`;
}

export function matchHistoryTimeControlSql(alias = 'mh'): Sql<unknown> {
  const col = raw(`${alias}.meta`);
  const branches = TIME_CONTROLS.map(
    (entry, index) =>
      sql`WHEN ${raw(String((index + 1) << 9))} THEN '${raw(entry.id)}'`
  );
  return sql`CASE (${col} & 523776) ${join(branches, ' ')} ELSE NULL END`;
}

export function matchHistoryFinishedPredicate(alias = ''): Sql<unknown> {
  const col = alias ? raw(`${alias}.meta`) : raw('meta');
  const del = alias ? raw(`${alias}.deleted_at`) : raw('deleted_at');
  return sql`(${col} & ${raw(META_OUTCOME_MASK_SQL)}) IN (${raw(META_OUTCOME_FINISHED_SQL)}) AND ${del} IS NULL`;
}

export function matchHistoryOnlinePredicate(alias = ''): Sql<unknown> {
  const col = alias ? raw(`${alias}.meta`) : raw('meta');
  return sql`(${col} & ${raw(META_FRIEND_SPACE_BIT)}) = 0`;
}

export function matchHistoryErasedPredicate(alias = ''): Sql<unknown> {
  const col = alias ? raw(`${alias}.meta`) : raw('meta');
  return sql`(${col} & ${raw(META_ERASED_MASK_SQL)}) <> 0`;
}

const EXTRA_SEAT_JOINS = sql`
  LEFT JOIN match_history_extra_seats AS es_r
    ON es_r.match_id = mh.id AND es_r.seat = 2
  LEFT JOIN match_history_extra_seats AS es_b
    ON es_b.match_id = mh.id AND es_b.seat = 3`;

export function matchHistoryOnlineViewSql(
  actor: string,
  sinceMark?: string,
  openIds: readonly string[] = []
): Sql<unknown> {
  const sinceMh =
    sinceMark === undefined ? sql`` : sql`AND mh.created_at >= ${sinceMark}`;
  const sinceEs =
    sinceMark === undefined ? sql`` : sql`AND es.ended_at >= ${sinceMark}`;
  const online = matchHistoryOnlinePredicate('mh');
  const named =
    openIds.length === 0
      ? sql``
      : sql`UNION
        SELECT mh.id, mh.white_id, mh.black_id,
          es_r.owner_id AS red_id, es_b.owner_id AS blue_id
        FROM match_history AS mh ${EXTRA_SEAT_JOINS}
        WHERE mh.id IN (${join([...openIds])}) AND ${online}
          AND ${actor} IN (mh.white_id, mh.black_id, es_r.owner_id, es_b.owner_id)`;
  const cols = sql`SELECT mh.id, mh.white_id, mh.black_id,
    es_r.owner_id AS red_id, es_b.owner_id AS blue_id`;
  return sql`
    ${cols} FROM match_history AS mh ${EXTRA_SEAT_JOINS}
    WHERE mh.white_id = ${actor} AND ${online} ${sinceMh}
    UNION
    ${cols} FROM match_history AS mh ${EXTRA_SEAT_JOINS}
    WHERE mh.black_id = ${actor} AND ${online} ${sinceMh}
    UNION
    ${cols} FROM match_history_extra_seats AS es
    INNER JOIN match_history AS mh ON mh.id = es.match_id ${EXTRA_SEAT_JOINS}
    WHERE es.owner_id = ${actor} AND ${online} ${sinceEs}
    ${named}`;
}

export function matchHistoryOnlineErasedViewSql(actor: string): Sql<unknown> {
  const erased = matchHistoryErasedPredicate('mh');
  const online = matchHistoryOnlinePredicate('mh');
  const cols = sql`SELECT mh.id, mh.white_id, mh.black_id,
    es_r.owner_id AS red_id, es_b.owner_id AS blue_id`;
  return sql`UNION
    ${cols} FROM match_history AS mh ${EXTRA_SEAT_JOINS}
    WHERE mh.white_id = ${actor} AND ${online} AND ${erased}
    UNION
    ${cols} FROM match_history AS mh ${EXTRA_SEAT_JOINS}
    WHERE mh.black_id = ${actor} AND ${online} AND ${erased}
    UNION
    ${cols} FROM match_history_extra_seats AS es
    INNER JOIN match_history AS mh ON mh.id = es.match_id ${EXTRA_SEAT_JOINS}
    WHERE es.owner_id = ${actor} AND ${online} AND ${erased}`;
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

export function matchHistoryPlayerMatchIdsSql(
  person: string,
  sinceMark?: string
): Sql<unknown> {
  const markMh =
    sinceMark === undefined ? sql`` : sql`AND created_at >= ${sinceMark}`;
  const markEs =
    sinceMark === undefined ? sql`` : sql`AND ended_at >= ${sinceMark}`;
  return sql`
    SELECT id FROM match_history WHERE white_id = ${person} ${markMh}
    UNION
    SELECT id FROM match_history WHERE black_id = ${person} ${markMh}
    UNION
    SELECT match_id AS id FROM match_history_extra_seats
    WHERE owner_id = ${person} ${markEs}`;
}

export function matchHistorySeatIdsForMeta(
  row: Readonly<Record<string, unknown>>
): string[] {
  const out: string[] = [];
  for (const key of ['white_id', 'black_id', 'owner_id']) {
    const value = row[key];
    if (typeof value === 'string' && value.length > 0) out.push(value);
  }
  return out;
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
    topics: (row) =>
      typeof row['space_id'] === 'string' && row['space_id'].length > 0
        ? [`room:${row['space_id']}` as const]
        : [],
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
  bitSql: string,
  iso: string
): Promise<void> {
  if (matchIds.length === 0) return;
  await runSqlChunks(matchIds, 200, async (chunk) => {
    await ctx.tx.run(sql`UPDATE match_history
      SET meta = meta | ${raw(bitSql)}, updated_at = ${iso}
      WHERE id IN (${join(chunk)})`);
  });
}

// Single-player erasure: clears the player's seat column to NULL and sets the
// seat's erased bit in match_history.meta. Never DELETEs (NO_HARD_DELETE).
export async function eraseMatchHistory(ctx: MutationCtx): Promise<void> {
  const actorId = ctx.env.actorId;
  const iso = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
  await ctx.tx.run(sql`UPDATE match_history
    SET white_id = NULL,
        meta = meta | ${raw(META_ERASED_WHITE_SQL)},
        updated_at = ${iso}
    WHERE white_id = ${actorId}`);
  await ctx.tx.run(sql`UPDATE match_history
    SET black_id = NULL,
        meta = meta | ${raw(META_ERASED_BLACK_SQL)},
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
  await eraseSeatIds(ctx, redIds, META_ERASED_RED_SQL, iso);
  await eraseSeatIds(ctx, blueIds, META_ERASED_BLUE_SQL, iso);
}
