import sql, { join, type Sql } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import type { ChessHistoryCodecPort } from './match-history-codec';
import {
  MATCH_HISTORY_META,
  MATCH_HISTORY_META_VERSION,
  META_CODES,
} from './match-history-meta';
import { decodeUnionSessionGameRow } from './match-history-sql';
import {
  matchHistoryFriendPredicate,
  matchHistoryOutcomeSql,
  matchHistoryWinnersSql,
} from './match-history-sql-exprs';
import {
  codecForMatchHistoryRows,
  decodeFriendSessionRow,
} from './match-history-wire';

export { exportMatchHistoryRecord } from './match-history-export';
export { eraseMatchHistory } from './match-history-sql';
export { MATCH_HISTORY_SQL_EXPRS } from './match-history-sql-exprs';

type Row = Record<string, unknown>;

type FriendSessionsCursor = {
  readonly beforeAt: string;
  readonly beforeId: string;
};

function sinceMarkSql(bookmark: Bookmark | undefined) {
  return bookmark === undefined
    ? sql``
    : sql`AND created_at >= ${bookmark.mark}`;
}

function namedGamesSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games
  WHERE id IN (${join([...ids])}) AND ${actor} IN (white_id, black_id, red_id, blue_id)`;
}

const NOT_ARCHIVED = sql`AND NOT EXISTS (SELECT 1 FROM match_history AS mh_arch WHERE mh_arch.id = chess_multiplayer_games.id)`;

function namedGameIdsSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`UNION
  SELECT id FROM chess_multiplayer_games
  WHERE id IN (${join([...ids])}) AND ${actor} IN (white_id, black_id, red_id, blue_id) ${NOT_ARCHIVED}`;
}

const MH_EXTRA_JOINS = sql`LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3`;
const MH_VIEW_COLS = sql`mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id`;
const MH_ONLINE = sql`((mh.meta / 268435456) % 2) = 0`;
const MH_ERASED = sql`((mh.meta / 1073741824) % 16) <> 0`;

function mhViewSql(actor: string, bookmark: Bookmark | undefined) {
  return sql`SELECT ${MH_VIEW_COLS} FROM match_history AS mh ${MH_EXTRA_JOINS} WHERE mh.id IN (${mhIdsSql(actor, bookmark)})`;
}

function mhIdsSql(actor: string, bookmark: Bookmark | undefined) {
  if (bookmark === undefined)
    return sql`SELECT mh.id FROM match_history AS mh WHERE mh.white_id = ${actor} AND ${MH_ONLINE}
  UNION SELECT mh.id FROM match_history AS mh WHERE mh.black_id = ${actor} AND ${MH_ONLINE}
  UNION SELECT mh.id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id WHERE es.owner_id = ${actor} AND ${MH_ONLINE}`;
  return sql`SELECT mh.id FROM match_history AS mh WHERE mh.white_id = ${actor} AND ${MH_ONLINE} AND mh.created_at >= ${bookmark.mark}
  UNION SELECT mh.id FROM match_history AS mh WHERE mh.black_id = ${actor} AND ${MH_ONLINE} AND mh.created_at >= ${bookmark.mark}
  UNION SELECT mh.id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id WHERE es.owner_id = ${actor} AND ${MH_ONLINE} AND es.ended_at >= ${bookmark.mark}`;
}

function mhNamedViewSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`UNION
  SELECT ${MH_VIEW_COLS}
  FROM match_history AS mh ${MH_EXTRA_JOINS}
  WHERE mh.id IN (${join([...ids])}) AND ${MH_ONLINE} AND ${actor} IN (mh.white_id, mh.black_id, es_r.owner_id, es_b.owner_id)`;
}

function mhNamedIdsSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`UNION
  SELECT mh.id FROM match_history AS mh ${MH_EXTRA_JOINS}
  WHERE mh.id IN (${join([...ids])}) AND ${MH_ONLINE} AND ${actor} IN (mh.white_id, mh.black_id, es_r.owner_id, es_b.owner_id)`;
}

function gamesInViewSql(actor: string, bookmark: Bookmark | undefined) {
  return sql`
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE white_id = ${actor} ${sinceMarkSql(bookmark)}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE black_id = ${actor} ${sinceMarkSql(bookmark)}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE red_id = ${actor} ${sinceMarkSql(bookmark)}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE blue_id = ${actor} ${sinceMarkSql(bookmark)}
  ${namedGamesSql(actor, bookmark?.open ?? [])}
  UNION ${mhViewSql(actor, bookmark)}
  ${mhNamedViewSql(actor, bookmark?.open ?? [])}`;
}

function legacyGameIdsSql(actor: string, bookmark: Bookmark | undefined) {
  return sql`
  SELECT id FROM chess_multiplayer_games WHERE white_id = ${actor} ${sinceMarkSql(bookmark)} ${NOT_ARCHIVED}
  UNION
  SELECT id FROM chess_multiplayer_games WHERE black_id = ${actor} ${sinceMarkSql(bookmark)} ${NOT_ARCHIVED}
  UNION
  SELECT id FROM chess_multiplayer_games WHERE red_id = ${actor} ${sinceMarkSql(bookmark)} ${NOT_ARCHIVED}
  UNION
  SELECT id FROM chess_multiplayer_games WHERE blue_id = ${actor} ${sinceMarkSql(bookmark)} ${NOT_ARCHIVED}
  ${namedGameIdsSql(actor, bookmark?.open ?? [])}`;
}

function gameIdsInViewSql(actor: string, bookmark: Bookmark | undefined) {
  return sql`${legacyGameIdsSql(actor, bookmark)}
  UNION ${mhIdsSql(actor, bookmark)}
  ${mhNamedIdsSql(actor, bookmark?.open ?? [])}`;
}

function withDeletedPlayerSql() {
  return sql`AND COALESCE(white_id, '') || ' ' || COALESCE(black_id, '') || ' '
    || COALESCE(red_id, '') || ' ' || COALESCE(blue_id, '') LIKE '%deleted:%'`;
}

function gamesWithDeletedPlayersSql(actor: string) {
  return sql`UNION
  SELECT id FROM chess_multiplayer_games WHERE white_id = ${actor} ${withDeletedPlayerSql()} ${NOT_ARCHIVED}
  UNION
  SELECT id FROM chess_multiplayer_games WHERE black_id = ${actor} ${withDeletedPlayerSql()} ${NOT_ARCHIVED}
  UNION
  SELECT id FROM chess_multiplayer_games WHERE red_id = ${actor} ${withDeletedPlayerSql()} ${NOT_ARCHIVED}
  UNION
  SELECT id FROM chess_multiplayer_games WHERE blue_id = ${actor} ${withDeletedPlayerSql()} ${NOT_ARCHIVED}`;
}

function mhErasedIdsSql(actor: string) {
  return sql`UNION
  SELECT mh.id FROM match_history AS mh WHERE mh.white_id = ${actor} AND ${MH_ONLINE} AND ${MH_ERASED}
  UNION
  SELECT mh.id FROM match_history AS mh WHERE mh.black_id = ${actor} AND ${MH_ONLINE} AND ${MH_ERASED}
  UNION
  SELECT mh.id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id WHERE es.owner_id = ${actor} AND ${MH_ONLINE} AND ${MH_ERASED}`;
}

const OWN_GAMES_COLUMNS = sql`id, created_at, updated_at, deleted_at, match_id, white_id, black_id, red_id, blue_id, fen, pgn, turn_times, revision, turn, outcome, winners, reason, time_control, white_ms, black_ms, red_ms, blue_ms, clock_at_ms, paused_at_ms, draw_offer_by, rematch_offer_by, draw_votes, rematch_votes, rematch_of, white_rating, black_rating, red_rating, blue_rating, white_rating_diff, black_rating_diff, red_rating_diff, blue_rating_diff, setup_ready, turn_due_ms, turn_due_revision, stand_ins, seat_changes, stakes, mh_m, mh_r, mh_p, mh_begun`;

const OWN_GAMES_LEGACY_SELECT = sql`g.id, g.created_at, g.updated_at, g.deleted_at, g.match_id, g.white_id, g.black_id, g.red_id, g.blue_id, g.fen, g.pgn, g.turn_times, g.revision, g.turn, g.outcome, g.winners, g.reason, g.time_control, g.white_ms, g.black_ms, g.red_ms, g.blue_ms, g.clock_at_ms, g.paused_at_ms, g.draw_offer_by, g.rematch_offer_by, g.draw_votes, g.rematch_votes, g.rematch_of, g.white_rating, g.black_rating, g.red_rating, g.blue_rating, g.white_rating_diff, g.black_rating_diff, g.red_rating_diff, g.blue_rating_diff, g.setup_ready, g.turn_due_ms, g.turn_due_revision, g.stand_ins, g.seat_changes, g.stakes, CAST(NULL AS BIGINT) AS mh_m, CAST(NULL AS BIGINT) AS mh_r, CAST(NULL AS TEXT) AS mh_p, CAST(NULL AS BIGINT) AS mh_begun`;

const OWN_GAMES_MH_SELECT = sql`mh.id, COALESCE(begun.created_at, mh.created_at) AS created_at, COALESCE(begun.updated_at, mh.updated_at) AS updated_at, mh.deleted_at, mh.id AS match_id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id, COALESCE(begun.fen, '') AS fen, COALESCE(begun.pgn, '') AS pgn, begun.turn_times, COALESCE(begun.revision, 0) AS revision, COALESCE(begun.turn, '') AS turn, ${matchHistoryOutcomeSql()} AS outcome, begun.winners, COALESCE(begun.reason, '') AS reason, begun.time_control, begun.white_ms, begun.black_ms, begun.red_ms, begun.blue_ms, begun.clock_at_ms, begun.paused_at_ms, COALESCE(begun.draw_offer_by, '') AS draw_offer_by, COALESCE(begun.rematch_offer_by, '') AS rematch_offer_by, begun.draw_votes, begun.rematch_votes, mh.rematch_of, begun.white_rating, begun.black_rating, begun.red_rating, begun.blue_rating, begun.white_rating_diff, begun.black_rating_diff, begun.red_rating_diff, begun.blue_rating_diff, begun.setup_ready, begun.turn_due_ms, begun.turn_due_revision, begun.stand_ins, begun.seat_changes, begun.stakes, mh.meta AS mh_m, mh.ratings AS mh_r, mh.payload AS mh_p, CASE WHEN begun.id IS NULL THEN 0 ELSE 1 END AS mh_begun`;

export function ownGamesSql(actor: string, bookmark?: Bookmark) {
  return sql`
WITH user_games AS (
  ${legacyGameIdsSql(actor, bookmark)}
  ${bookmark?.changedBehind === true ? gamesWithDeletedPlayersSql(actor) : sql``}
),
user_mh AS (
  ${mhIdsSql(actor, bookmark)}
  ${mhNamedIdsSql(actor, bookmark?.open ?? [])}
  ${bookmark?.changedBehind === true ? mhErasedIdsSql(actor) : sql``}
),
combined AS (
  SELECT ${OWN_GAMES_LEGACY_SELECT}
  FROM user_games
  INNER JOIN chess_multiplayer_games AS g ON g.id = user_games.id
  UNION ALL
  SELECT ${OWN_GAMES_MH_SELECT}
  FROM user_mh
  INNER JOIN match_history AS mh ON mh.id = user_mh.id
  LEFT JOIN chess_multiplayer_games AS begun ON begun.id = mh.id
  LEFT JOIN match_history_extra_seats AS es_r
    ON es_r.match_id = mh.id AND es_r.seat = 2
  LEFT JOIN match_history_extra_seats AS es_b
    ON es_b.match_id = mh.id AND es_b.seat = 3
)
SELECT ${OWN_GAMES_COLUMNS} FROM combined
ORDER BY CASE WHEN outcome = 'ongoing' THEN 0 ELSE 1 END,
  created_at DESC NULLS LAST, id ASC`;
}

export function decodeSessionGameRows(
  rows: readonly Row[],
  chessCodec?: ChessHistoryCodecPort
): Row[] {
  return rows.flatMap((row) => {
    const meta = row['mh_m'];
    if (meta != null && MATCH_HISTORY_META.unpack(meta) === null) return [];
    return [decodeUnionSessionGameRow(row, chessCodec)];
  });
}

export async function decodeSessionGameRowsAsync(
  rows: readonly Row[]
): Promise<Row[]> {
  return decodeSessionGameRows(rows, await codecForMatchHistoryRows(rows));
}

export function ownedSessionTablesSql(actor: string, bookmark?: Bookmark) {
  return sql`
WITH pl AS (
  SELECT id, created_at, updated_at, deleted_at, owner_id, game_id
  FROM chess_multiplayer_players WHERE owner_id = ${actor}
),
os AS (
  SELECT id, created_at, updated_at, deleted_at, owner_id,
    space_id, search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, stakes
  FROM chess_opponent_searches WHERE owner_id = ${actor}
),
rt AS (
  SELECT id, created_at, updated_at, deleted_at, owner_id,
    speed, rating, rating_deviation, volatility_micros, games, casual_games
  FROM chess_multiplayer_ratings WHERE owner_id = ${actor}
),
user_games AS (${gameIdsInViewSql(actor, bookmark)}),
st AS (
  SELECT s.id, s.created_at, s.updated_at, s.deleted_at, s.owner_id, s.game_id, s.side, s.setup
  FROM user_games INNER JOIN chess_multiplayer_setups AS s ON s.game_id = user_games.id
  WHERE ${actor} IN (s.owner_id)
),
hn AS (
  SELECT h.id, h.created_at, h.updated_at, h.deleted_at, h.owner_id, h.game_id, h.side, h.hand
  FROM user_games INNER JOIN chess_multiplayer_hands AS h ON h.game_id = user_games.id
  WHERE ${actor} IN (h.owner_id)
),
payload AS (
  SELECT id, 'player' AS row_kind FROM pl
  UNION ALL
  SELECT id, 'search' FROM os
  UNION ALL
  SELECT id, 'rating' FROM rt
  UNION ALL
  SELECT id, 'setup' FROM st
  UNION ALL
  SELECT id, 'hand' FROM hn
)
SELECT
  payload.row_kind,
  payload.id,
  COALESCE(pl.created_at, os.created_at, rt.created_at, st.created_at, hn.created_at) AS created_at,
  COALESCE(pl.updated_at, os.updated_at, rt.updated_at, st.updated_at, hn.updated_at) AS updated_at,
  COALESCE(pl.deleted_at, os.deleted_at, rt.deleted_at, st.deleted_at, hn.deleted_at) AS deleted_at,
  COALESCE(pl.owner_id, os.owner_id, rt.owner_id, st.owner_id, hn.owner_id) AS owner_id,
  COALESCE(pl.game_id, st.game_id, hn.game_id) AS game_id,
  COALESCE(st.side, hn.side) AS side,
  os.space_id, os.search_id, os.standing, os.match_id, os.joined_at_ms, os.observed_at_ms, os.formulas, os.time_control, os.stakes,
  rt.speed, rt.rating, rt.rating_deviation, rt.volatility_micros, rt.games, rt.casual_games,
  st.setup,
  hn.hand
FROM payload
LEFT JOIN pl ON payload.row_kind = 'player' AND pl.id = payload.id
LEFT JOIN os ON payload.row_kind = 'search' AND os.id = payload.id
LEFT JOIN rt ON payload.row_kind = 'rating' AND rt.id = payload.id
LEFT JOIN st ON payload.row_kind = 'setup' AND st.id = payload.id
LEFT JOIN hn ON payload.row_kind = 'hand' AND hn.id = payload.id
ORDER BY payload.row_kind, payload.id
`;
}

export function ownedSessionTableSqls(actor: string, bookmark?: Bookmark) {
  return {
    players: sql`SELECT id, created_at, updated_at, deleted_at, owner_id, game_id
      FROM chess_multiplayer_players WHERE owner_id = ${actor}
      ORDER BY id`,
    searches: sql`SELECT id, created_at, updated_at, deleted_at, owner_id,
        space_id, search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, stakes
      FROM chess_opponent_searches WHERE owner_id = ${actor}
      ORDER BY id`,
    ratings: sql`SELECT id, created_at, updated_at, deleted_at, owner_id,
        speed, rating, rating_deviation, volatility_micros, games, casual_games
      FROM chess_multiplayer_ratings WHERE owner_id = ${actor}
      ORDER BY id`,
    setups: sql`WITH user_games AS (${gameIdsInViewSql(actor, bookmark)})
      SELECT s.id, s.created_at, s.updated_at, s.deleted_at, s.owner_id, s.game_id, s.side, s.setup
      FROM user_games INNER JOIN chess_multiplayer_setups AS s ON s.game_id = user_games.id
      WHERE ${actor} IN (s.owner_id)
      ORDER BY s.id`,
    hands: sql`WITH user_games AS (${gameIdsInViewSql(actor, bookmark)})
      SELECT h.id, h.created_at, h.updated_at, h.deleted_at, h.owner_id, h.game_id, h.side, h.hand
      FROM user_games INNER JOIN chess_multiplayer_hands AS h ON h.game_id = user_games.id
      WHERE ${actor} IN (h.owner_id)
      ORDER BY h.id`,
  };
}

export type OwnedSessionTables = {
  readonly players: Row[];
  readonly searches: Row[];
  readonly ratings: Row[];
  readonly setups: Row[];
  readonly hands: Row[];
};

function pushOwnedSessionRow(
  tables: OwnedSessionTables,
  row: Row,
  parseJson: (value: unknown) => unknown
): void {
  const base = {
    id: row['id'],
    created_at: row['created_at'],
    updated_at: row['updated_at'],
    deleted_at: row['deleted_at'],
    owner_id: row['owner_id'],
  };
  const kind = row['row_kind'];
  if (kind === 'player') {
    tables.players.push({ ...base, game_id: row['game_id'] });
  } else if (kind === 'search') {
    tables.searches.push({
      ...base,
      space_id: row['space_id'],
      search_id: row['search_id'],
      standing: row['standing'],
      match_id: row['match_id'],
      joined_at_ms: row['joined_at_ms'],
      observed_at_ms: row['observed_at_ms'],
      formulas: parseJson(row['formulas']),
      time_control: row['time_control'],
      stakes: row['stakes'],
    });
  } else if (kind === 'rating') {
    tables.ratings.push({
      ...base,
      speed: row['speed'],
      rating: row['rating'],
      rating_deviation: row['rating_deviation'],
      volatility_micros: row['volatility_micros'],
      games: row['games'],
      casual_games: row['casual_games'],
    });
  } else if (kind === 'setup') {
    tables.setups.push({
      ...base,
      game_id: row['game_id'],
      side: row['side'],
      setup: row['setup'],
    });
  } else if (kind === 'hand') {
    tables.hands.push({
      ...base,
      game_id: row['game_id'],
      side: row['side'],
      hand: row['hand'],
    });
  }
}

export function splitOwnedSessionRows(
  rows: readonly Row[],
  parseJson: (value: unknown) => unknown
): OwnedSessionTables {
  const tables: OwnedSessionTables = {
    players: [],
    searches: [],
    ratings: [],
    setups: [],
    hands: [],
  };
  for (const row of rows) pushOwnedSessionRow(tables, row, parseJson);
  return tables;
}

export function readOwnedSessionTables(
  db: { readonly query: (q: ReturnType<typeof sql>) => Promise<Row[]> },
  actor: string,
  bookmark: Bookmark | undefined,
  parseJson: (value: unknown) => unknown
): Promise<OwnedSessionTables> {
  if ('dbScope' in db && db.dbScope !== undefined) {
    const queries = ownedSessionTableSqls(actor, bookmark);
    return Promise.all([
      db.query(queries.players),
      db.query(queries.searches),
      db.query(queries.ratings),
      db.query(queries.setups),
      db.query(queries.hands),
    ]).then(([players, searches, ratings, setups, hands]) => ({
      players,
      searches: searches.map((row) => ({
        ...row,
        formulas: parseJson(row['formulas']),
      })),
      ratings,
      setups,
      hands,
    }));
  }
  return db
    .query(ownedSessionTablesSql(actor, bookmark))
    .then((rows) => splitOwnedSessionRows(rows, parseJson));
}

export function participantProfilesSql(actor: string, bookmark?: Bookmark) {
  const among = bookmark?.changedBehind === true ? undefined : bookmark;
  return sql`
WITH user_games AS (
  ${gamesInViewSql(actor, among)}
),
met AS (
  SELECT white_id AS id FROM user_games WHERE white_id <> ''
  UNION
  SELECT black_id AS id FROM user_games WHERE black_id <> ''
  UNION
  SELECT red_id AS id FROM user_games WHERE red_id <> ''
  UNION
  SELECT blue_id AS id FROM user_games WHERE blue_id <> ''
)
SELECT p.id, p.created_at, p.updated_at,
  CASE WHEN p.deleted_at IS NULL THEN p.username ELSE '' END AS username,
  CASE WHEN p.deleted_at IS NULL THEN p.username_norm ELSE NULL END AS username_norm,
  CASE WHEN p.deleted_at IS NULL THEN p.avatar_config ELSE NULL END AS avatar_config,
  CASE WHEN p.deleted_at IS NULL THEN p.account_kind ELSE NULL END AS account_kind,
  p.username_changed_at, p.deleted_at
FROM profile AS p
INNER JOIN met ON met.id = p.id
ORDER BY p.id
`;
}

export function ongoingGamesSql(actor: string) {
  return sql`
SELECT id FROM chess_multiplayer_games
WHERE (outcome = 'ongoing' OR rematch_offer_by <> '' OR rematch_votes IS NOT NULL)
  AND (white_id = ${actor} OR black_id = ${actor}
  OR red_id = ${actor} OR blue_id = ${actor})
ORDER BY id ASC`;
}

const LEGACY_SESSION_COLS = sql`id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, started_at, ended_at, record, created_at, updated_at, deleted_at`;
const LEGACY_SESSION_UNION_COLS = sql`${LEGACY_SESSION_COLS}, CAST(NULL AS BIGINT) AS mh_m`;

const MH_FRIEND_JOINS = sql`INNER JOIN match_history_spaces AS sp ON sp.match_id = mh.id LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3`;

const MH_FRIEND_TAIL = sql`mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id, ${matchHistoryOutcomeSql()} AS outcome, ${matchHistoryWinnersSql()} AS winners, mh.created_at AS started_at, mh.created_at AS ended_at, mh.payload AS record, mh.created_at, mh.updated_at, mh.deleted_at, mh.meta AS mh_m`;

const MH_FRIEND_PRED = sql`(mh.meta % 16) = ${MATCH_HISTORY_META_VERSION} AND ${matchHistoryFriendPredicate()}`;

export function friendSessionsPageSql(
  person: string,
  gameId: string,
  cursor: FriendSessionsCursor
): Sql<Row> {
  const code = META_CODES.gameKind(gameId) || -1;
  return sql<Row>`WITH played AS (
        SELECT ${LEGACY_SESSION_UNION_COLS}
        FROM game_finished_sessions WHERE white_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT ${LEGACY_SESSION_UNION_COLS}
        FROM game_finished_sessions WHERE black_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT ${LEGACY_SESSION_UNION_COLS}
        FROM game_finished_sessions WHERE red_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT ${LEGACY_SESSION_UNION_COLS}
        FROM game_finished_sessions WHERE blue_id = ${person} AND game_id = ${gameId} AND ended_at <= ${cursor.beforeAt} AND (ended_at < ${cursor.beforeAt} OR (ended_at = ${cursor.beforeAt} AND id < ${cursor.beforeId}))
        UNION ALL
        SELECT mh.id, sp.space_id, CAST(${gameId} AS TEXT) AS game_id, ${MH_FRIEND_TAIL}
        FROM match_history AS mh ${MH_FRIEND_JOINS}
        WHERE mh.white_id = ${person} AND ${MH_FRIEND_PRED} AND ((mh.meta / 16) % 32) = ${code} AND mh.created_at <= ${cursor.beforeAt} AND (mh.created_at < ${cursor.beforeAt} OR (mh.created_at = ${cursor.beforeAt} AND mh.id < ${cursor.beforeId}))
        UNION ALL
        SELECT mh.id, sp.space_id, CAST(${gameId} AS TEXT) AS game_id, ${MH_FRIEND_TAIL}
        FROM match_history AS mh ${MH_FRIEND_JOINS}
        WHERE mh.black_id = ${person} AND ${MH_FRIEND_PRED} AND ((mh.meta / 16) % 32) = ${code} AND mh.created_at <= ${cursor.beforeAt} AND (mh.created_at < ${cursor.beforeAt} OR (mh.created_at = ${cursor.beforeAt} AND mh.id < ${cursor.beforeId}))
        UNION ALL
        SELECT mh.id, sp.space_id, CAST(${gameId} AS TEXT) AS game_id, ${MH_FRIEND_TAIL}
        FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id ${MH_FRIEND_JOINS}
        WHERE es.owner_id = ${person} AND ${MH_FRIEND_PRED} AND ((mh.meta / 16) % 32) = ${code} AND es.ended_at <= ${cursor.beforeAt} AND mh.created_at <= ${cursor.beforeAt} AND (mh.created_at < ${cursor.beforeAt} OR (mh.created_at = ${cursor.beforeAt} AND mh.id < ${cursor.beforeId}))
      )
      SELECT ${LEGACY_SESSION_COLS}, mh_m
      FROM played ORDER BY ended_at DESC, id DESC`;
}

export async function decodeFriendSessionRowsAsync(
  rows: readonly Row[]
): Promise<Row[]> {
  const codec = await codecForMatchHistoryRows(rows);
  return rows.flatMap((row) => {
    const decoded = decodeFriendSessionRow(row, codec);
    return decoded === null ? [] : [decoded];
  });
}
