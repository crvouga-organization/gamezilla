import { parseJsonValue } from '@platform/matchmaking-sql-shared/matchmaker-internals';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import sql, { join } from '@platform/sql-shared/sql';
import {
  type Bookmark,
  markBefore,
} from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { decodeUnionSessionGameRow } from '@product/match-history-shared/match-history-sql';
import { matchHistoryOutcomeSql } from '@product/match-history-shared/match-history-sql-exprs';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';

type Row = Record<string, unknown>;

const MULTIPLAYER_GAMES_CACHE_KEY = 'chess_multiplayer_games';
export const MULTIPLAYER_SESSION_GAMES_LIMIT = 1_000;
export const MULTIPLAYER_SESSION_ROWS_LIMIT = 5_000;
const FINISHED_GAMES_IN_VIEW = 1;

type UserGamesCacheEntry = {
  readonly version: number;
  readonly byUser: Map<string, Promise<readonly Row[]>>;
};

const userMultiplayerGamesCaches = new WeakMap<
  RequestReadScope,
  UserGamesCacheEntry
>();

const sessionInScope = new WeakMap<RequestReadScope, Set<string>>();

function markSessionInScope(db: object, actor: string): void {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return;
  let actors = sessionInScope.get(scope);
  if (actors === undefined) {
    actors = new Set();
    sessionInScope.set(scope, actors);
  }
  actors.add(actor);
}

function userGamesBucketFor(
  scope: RequestReadScope,
  version: number
): Map<string, Promise<readonly Row[]>> {
  const existing = userMultiplayerGamesCaches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.byUser;
  }
  const fresh: UserGamesCacheEntry = { version, byUser: new Map() };
  userMultiplayerGamesCaches.set(scope, fresh);
  return fresh.byUser;
}

export function readSharedUserMultiplayerGames(
  db: { readonly query: (q: ReturnType<typeof sql>) => Promise<Row[]> },
  userId: string
): Promise<readonly Row[]> | undefined {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return undefined;
  const byUser = userGamesBucketFor(
    scope,
    requestReadVersion(scope, MULTIPLAYER_GAMES_CACHE_KEY)
  );
  const existing = byUser.get(userId);
  if (existing !== undefined) return existing;
  if (!sessionInScope.get(scope)?.has(userId)) return undefined;
  return queryUserGames(db, userId);
}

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

function mhViewSql(actor: string, bookmark: Bookmark | undefined) {
  if (bookmark === undefined)
    return sql`SELECT mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id FROM match_history AS mh LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 WHERE mh.white_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0
  UNION
  SELECT mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id FROM match_history AS mh LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 WHERE mh.black_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0
  UNION
  SELECT mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 WHERE es.owner_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0`;
  return sql`SELECT mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id FROM match_history AS mh LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 WHERE mh.white_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND mh.created_at >= ${bookmark.mark}
  UNION
  SELECT mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id FROM match_history AS mh LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 WHERE mh.black_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND mh.created_at >= ${bookmark.mark}
  UNION
  SELECT mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 WHERE es.owner_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND es.ended_at >= ${bookmark.mark}`;
}

function mhIdsSql(actor: string, bookmark: Bookmark | undefined) {
  if (bookmark === undefined)
    return sql`SELECT mh.id FROM match_history AS mh WHERE mh.white_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0
  UNION SELECT mh.id FROM match_history AS mh WHERE mh.black_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0
  UNION SELECT mh.id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id WHERE es.owner_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0`;
  return sql`SELECT mh.id FROM match_history AS mh WHERE mh.white_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND mh.created_at >= ${bookmark.mark}
  UNION SELECT mh.id FROM match_history AS mh WHERE mh.black_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND mh.created_at >= ${bookmark.mark}
  UNION SELECT mh.id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id WHERE es.owner_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND es.ended_at >= ${bookmark.mark}`;
}

function mhNamedViewSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`UNION
  SELECT mh.id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id
  FROM match_history AS mh LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3
  WHERE mh.id IN (${join([...ids])}) AND ((mh.meta / 268435456) % 2) = 0 AND ${actor} IN (mh.white_id, mh.black_id, es_r.owner_id, es_b.owner_id)`;
}

function mhNamedIdsSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`UNION
  SELECT mh.id FROM match_history AS mh LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3
  WHERE mh.id IN (${join([...ids])}) AND ((mh.meta / 268435456) % 2) = 0 AND ${actor} IN (mh.white_id, mh.black_id, es_r.owner_id, es_b.owner_id)`;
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

function withDeletedPlayerSql() {
  return sql`AND COALESCE(white_id, '') || ' ' || COALESCE(black_id, '') || ' '
    || COALESCE(red_id, '') || ' ' || COALESCE(blue_id, '') LIKE '%deleted:%'`;
}

function gamesWithDeletedPlayersSql(actor: string) {
  return sql`UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE white_id = ${actor} ${withDeletedPlayerSql()}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE black_id = ${actor} ${withDeletedPlayerSql()}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE red_id = ${actor} ${withDeletedPlayerSql()}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE blue_id = ${actor} ${withDeletedPlayerSql()}`;
}

function mhErasedIdsSql(actor: string) {
  return sql`UNION
  SELECT mh.id FROM match_history AS mh WHERE mh.white_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND ((mh.meta / 1073741824) % 16) <> 0
  UNION
  SELECT mh.id FROM match_history AS mh WHERE mh.black_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND ((mh.meta / 1073741824) % 16) <> 0
  UNION
  SELECT mh.id FROM match_history_extra_seats AS es INNER JOIN match_history AS mh ON mh.id = es.match_id WHERE es.owner_id = ${actor} AND ((mh.meta / 268435456) % 2) = 0 AND ((mh.meta / 1073741824) % 16) <> 0`;
}

const OWN_GAMES_COLUMNS = sql`id, created_at, updated_at, deleted_at, match_id, white_id, black_id, red_id, blue_id, fen, pgn, turn_times, revision, turn, outcome, winners, reason, time_control, white_ms, black_ms, red_ms, blue_ms, clock_at_ms, paused_at_ms, draw_offer_by, rematch_offer_by, draw_votes, rematch_votes, rematch_of, white_rating, black_rating, red_rating, blue_rating, white_rating_diff, black_rating_diff, red_rating_diff, blue_rating_diff, setup_ready, turn_due_ms, turn_due_revision, stand_ins, seat_changes, stakes, mh_m, mh_r, mh_p`;

const OWN_GAMES_LEGACY_SELECT = sql`g.id, g.created_at, g.updated_at, g.deleted_at, g.match_id, g.white_id, g.black_id, g.red_id, g.blue_id, g.fen, g.pgn, g.turn_times, g.revision, g.turn, g.outcome, g.winners, g.reason, g.time_control, g.white_ms, g.black_ms, g.red_ms, g.blue_ms, g.clock_at_ms, g.paused_at_ms, g.draw_offer_by, g.rematch_offer_by, g.draw_votes, g.rematch_votes, g.rematch_of, g.white_rating, g.black_rating, g.red_rating, g.blue_rating, g.white_rating_diff, g.black_rating_diff, g.red_rating_diff, g.blue_rating_diff, g.setup_ready, g.turn_due_ms, g.turn_due_revision, g.stand_ins, g.seat_changes, g.stakes, CAST(NULL AS BIGINT) AS mh_m, CAST(NULL AS BIGINT) AS mh_r, CAST(NULL AS TEXT) AS mh_p`;

const OWN_GAMES_MH_SELECT = sql`mh.id, mh.created_at, mh.updated_at, mh.deleted_at, mh.id AS match_id, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id, '' AS fen, '' AS pgn, CAST(NULL AS TEXT) AS turn_times, CAST(0 AS BIGINT) AS revision, '' AS turn, ${matchHistoryOutcomeSql()} AS outcome, CAST(NULL AS TEXT) AS winners, '' AS reason, CAST(NULL AS TEXT) AS time_control, CAST(NULL AS BIGINT) AS white_ms, CAST(NULL AS BIGINT) AS black_ms, CAST(NULL AS BIGINT) AS red_ms, CAST(NULL AS BIGINT) AS blue_ms, CAST(NULL AS BIGINT) AS clock_at_ms, CAST(NULL AS BIGINT) AS paused_at_ms, '' AS draw_offer_by, '' AS rematch_offer_by, CAST(NULL AS TEXT) AS draw_votes, CAST(NULL AS TEXT) AS rematch_votes, mh.rematch_of, CAST(NULL AS TEXT) AS white_rating, CAST(NULL AS TEXT) AS black_rating, CAST(NULL AS TEXT) AS red_rating, CAST(NULL AS TEXT) AS blue_rating, CAST(NULL AS BIGINT) AS white_rating_diff, CAST(NULL AS BIGINT) AS black_rating_diff, CAST(NULL AS BIGINT) AS red_rating_diff, CAST(NULL AS BIGINT) AS blue_rating_diff, CAST(NULL AS TEXT) AS setup_ready, CAST(NULL AS BIGINT) AS turn_due_ms, CAST(NULL AS BIGINT) AS turn_due_revision, CAST(NULL AS TEXT) AS stand_ins, CAST(NULL AS BIGINT) AS seat_changes, CAST(NULL AS TEXT) AS stakes, mh.meta AS mh_m, mh.ratings AS mh_r, mh.payload AS mh_p`;

function ownGamesSql(actor: string, bookmark?: Bookmark) {
  return sql`
WITH user_games AS (
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE white_id = ${actor} ${sinceMarkSql(bookmark)}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE black_id = ${actor} ${sinceMarkSql(bookmark)}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE red_id = ${actor} ${sinceMarkSql(bookmark)}
  UNION
  SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE blue_id = ${actor} ${sinceMarkSql(bookmark)}
  ${namedGamesSql(actor, bookmark?.open ?? [])}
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
  LEFT JOIN match_history_extra_seats AS es_r
    ON es_r.match_id = mh.id AND es_r.seat = 2
  LEFT JOIN match_history_extra_seats AS es_b
    ON es_b.match_id = mh.id AND es_b.seat = 3
)
SELECT ${OWN_GAMES_COLUMNS} FROM combined
ORDER BY CASE WHEN outcome = 'ongoing' THEN 0 ELSE 1 END,
  created_at DESC NULLS LAST, id ASC`;
}

function decodeSessionGameRows(rows: readonly Row[]): Row[] {
  return rows.map(decodeUnionSessionGameRow);
}

function queryUserGames(
  db: { readonly query: (q: ReturnType<typeof sql>) => Promise<Row[]> },
  actor: string
): Promise<readonly Row[]> {
  const statement = ownGamesSql(actor);
  const scope = getRequestReadScope(db);
  if (scope === undefined)
    return db.query(statement).then(decodeSessionGameRows);
  const byUser = userGamesBucketFor(
    scope,
    requestReadVersion(scope, MULTIPLAYER_GAMES_CACHE_KEY)
  );
  const cached = byUser.get(actor);
  if (cached !== undefined) return cached;
  const pending = requestReadSharing
    .shareRows(
      db,
      MULTIPLAYER_GAMES_CACHE_KEY,
      `${MULTIPLAYER_GAMES_CACHE_KEY}:${actor}`,
      () => db.query(statement).then(decodeSessionGameRows)
    )
    .catch((error: unknown) => {
      if (byUser.get(actor) === pending) byUser.delete(actor);
      throw error;
    });
  byUser.set(actor, pending);
  return pending;
}

function ownedSessionTablesSql(actor: string, bookmark?: Bookmark) {
  return sql`
WITH pl AS (
  SELECT id, created_at, updated_at, deleted_at, owner_id, game_id
  FROM chess_multiplayer_players WHERE owner_id = ${actor}
),
os AS (
  SELECT id, created_at, updated_at, deleted_at, owner_id,
    search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control
  FROM chess_opponent_searches WHERE owner_id = ${actor}
),
rt AS (
  SELECT id, created_at, updated_at, deleted_at, owner_id,
    speed, rating, rating_deviation, volatility_micros, games
  FROM chess_multiplayer_ratings WHERE owner_id = ${actor}
),
user_games AS (${gamesInViewSql(actor, bookmark)}),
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
  os.search_id, os.standing, os.match_id, os.joined_at_ms, os.observed_at_ms, os.formulas, os.time_control,
  rt.speed, rt.rating, rt.rating_deviation, rt.volatility_micros, rt.games,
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

type OwnedSessionTables = {
  readonly players: Row[];
  readonly searches: Row[];
  readonly ratings: Row[];
  readonly setups: Row[];
  readonly hands: Row[];
};

function splitOwnedSessionRows(rows: readonly Row[]): OwnedSessionTables {
  const players: Row[] = [];
  const searches: Row[] = [];
  const ratings: Row[] = [];
  const setups: Row[] = [];
  const hands: Row[] = [];
  for (const row of rows) {
    const base = {
      id: row['id'],
      created_at: row['created_at'],
      updated_at: row['updated_at'],
      deleted_at: row['deleted_at'],
      owner_id: row['owner_id'],
    };
    const kind = row['row_kind'];
    if (kind === 'player') {
      players.push({ ...base, game_id: row['game_id'] });
    } else if (kind === 'search') {
      searches.push({
        ...base,
        search_id: row['search_id'],
        standing: row['standing'],
        match_id: row['match_id'],
        joined_at_ms: row['joined_at_ms'],
        observed_at_ms: row['observed_at_ms'],
        formulas: parseJsonValue(row['formulas']),
        time_control: row['time_control'],
      });
    } else if (kind === 'rating') {
      ratings.push({
        ...base,
        speed: row['speed'],
        rating: row['rating'],
        rating_deviation: row['rating_deviation'],
        volatility_micros: row['volatility_micros'],
        games: row['games'],
      });
    } else if (kind === 'setup') {
      setups.push({
        ...base,
        game_id: row['game_id'],
        side: row['side'],
        setup: row['setup'],
      });
    } else if (kind === 'hand') {
      hands.push({
        ...base,
        game_id: row['game_id'],
        side: row['side'],
        hand: row['hand'],
      });
    }
  }
  return { players, searches, ratings, setups, hands };
}

function participantProfilesSql(actor: string, bookmark?: Bookmark) {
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

type Session = {
  readonly profiles: readonly Row[];
  readonly games: readonly Row[];
  readonly setups: readonly Row[];
  readonly hands: readonly Row[];
};

function newestGamesOnly(session: Session): Session {
  if (session.games.length <= MULTIPLAYER_SESSION_GAMES_LIMIT) return session;
  const games = session.games.slice(0, MULTIPLAYER_SESSION_GAMES_LIMIT);
  const listed = new Set(games.map((game) => game['id']));
  return {
    games,
    profiles: session.profiles,
    setups: session.setups.filter((row) => listed.has(row['game_id'])),
    hands: session.hands.filter((row) => listed.has(row['game_id'])),
  };
}

function peopleInView(
  { games, profiles }: Session,
  bookmark: Bookmark | undefined
): Row[] {
  const seated = new Set(
    games.flatMap((game) => [
      game['white_id'],
      game['black_id'],
      game['red_id'],
      game['blue_id'],
    ])
  );
  return profiles.filter(
    (person) =>
      seated.has(person['id']) ||
      (bookmark?.changedBehind === true && person['deleted_at'] !== null)
  );
}

const authorizeMatchmakingView = queryRequires(PERMISSION.matchmakingView);

function ongoingGamesSql(actor: string) {
  return sql`
SELECT id FROM chess_multiplayer_games
WHERE (outcome = 'ongoing' OR rematch_offer_by <> '' OR rematch_votes IS NOT NULL)
  AND (white_id = ${actor} OR black_id = ${actor}
  OR red_id = ${actor} OR blue_id = ${actor})
ORDER BY id ASC`;
}

export const multiplayerSessionQuery = defineQuery({
  hydrates: [
    'chess_multiplayer_games',
    'chess_multiplayer_hands',
    'chess_multiplayer_players',
    'chess_multiplayer_ratings',
    'chess_multiplayer_setups',
    'chess_opponent_searches',
    'profile',
  ],
  name: 'chessMultiplayerSession',
  changesWith: 'owner',
  limit: MULTIPLAYER_SESSION_ROWS_LIMIT,
  bookmark: {
    next: ({ chess_multiplayer_games: games = [] }, isWhole) =>
      isWhole
        ? markBefore({
            settled: games.filter((game) => game['outcome'] !== 'ongoing'),
            keep: FINISHED_GAMES_IN_VIEW,
          })
        : null,
    async open({ db, env }) {
      const games = await db.query(ongoingGamesSql(env.actorId));
      return games.map((game) => String(game['id']));
    },
  },
  authorize(ctx) {
    if (ctx.bookmark === undefined) markSessionInScope(ctx.db, ctx.env.actorId);
    return authorizeMatchmakingView(ctx);
  },
  async run({ db, env, bookmark }) {
    const actor = env.actorId;
    const [owned, games, profiles] = await Promise.all([
      db.query(ownedSessionTablesSql(actor, bookmark)),
      bookmark === undefined
        ? queryUserGames(db, actor)
        : db.query(ownGamesSql(actor, bookmark)).then(decodeSessionGameRows),
      db.query(participantProfilesSql(actor, bookmark)),
    ]);
    const { hands, players, ratings, searches, setups } =
      splitOwnedSessionRows(owned);
    const session = newestGamesOnly({ games, hands, profiles, setups });
    return {
      profile: peopleInView(session, bookmark),
      chess_multiplayer_ratings: ratings,
      chess_multiplayer_setups: session.setups,
      chess_multiplayer_hands: session.hands,
      chess_multiplayer_players: players,
      chess_multiplayer_games: session.games,
      chess_opponent_searches: searches,
    };
  },
});
