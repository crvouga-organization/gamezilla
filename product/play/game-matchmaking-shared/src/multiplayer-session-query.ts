import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { DEFAULT_QUERY_LIMIT } from '@platform/sync-engine-shared/queries-types';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';

type Row = Record<string, unknown>;

const MULTIPLAYER_GAMES_CACHE_KEY = 'chess_multiplayer_games';
export const MULTIPLAYER_SESSION_GAMES_LIMIT = DEFAULT_QUERY_LIMIT;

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

function queryUserGames(
  db: { readonly query: (q: ReturnType<typeof sql>) => Promise<Row[]> },
  actor: string
): Promise<readonly Row[]> {
  const statement = sql`
      WITH user_games AS (
        SELECT * FROM chess_multiplayer_games WHERE white_id = ${actor}
        UNION
        SELECT * FROM chess_multiplayer_games WHERE black_id = ${actor}
        UNION
        SELECT * FROM chess_multiplayer_games WHERE red_id = ${actor}
        UNION
        SELECT * FROM chess_multiplayer_games WHERE blue_id = ${actor}
      )
      SELECT * FROM user_games
      ORDER BY created_at DESC NULLS LAST, id ASC`;
  const scope = getRequestReadScope(db);
  if (scope === undefined) return db.query(statement);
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
      () => db.query(statement)
    )
    .catch((error: unknown) => {
      if (byUser.get(actor) === pending) byUser.delete(actor);
      throw error;
    });
  byUser.set(actor, pending);
  return pending;
}

function ownedSessionTablesSql(actor: string) {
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
    st AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, game_id, side, setup
      FROM chess_multiplayer_setups WHERE owner_id = ${actor}
    ),
    hn AS (
      SELECT id, created_at, updated_at, deleted_at, owner_id, game_id, side, hand
      FROM chess_multiplayer_hands WHERE owner_id = ${actor}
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
        formulas: row['formulas'],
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

async function queryOwnedSessionTables(
  db: { readonly query: (q: ReturnType<typeof sql>) => Promise<Row[]> },
  actor: string
): Promise<OwnedSessionTables> {
  const combined = await db.query(ownedSessionTablesSql(actor));
  if (combined.length <= DEFAULT_QUERY_LIMIT) {
    return splitOwnedSessionRows(combined);
  }
  const [players, searches, ratings, setups, hands] = await Promise.all([
    db.query(
      sql`SELECT * FROM chess_multiplayer_players WHERE owner_id = ${actor} ORDER BY id`
    ),
    db.query(
      sql`SELECT * FROM chess_opponent_searches WHERE owner_id = ${actor} ORDER BY id`
    ),
    db.query(
      sql`SELECT * FROM chess_multiplayer_ratings WHERE owner_id = ${actor} ORDER BY id`
    ),
    db.query(
      sql`SELECT * FROM chess_multiplayer_setups WHERE owner_id = ${actor} ORDER BY id`
    ),
    db.query(
      sql`SELECT * FROM chess_multiplayer_hands WHERE owner_id = ${actor} ORDER BY id`
    ),
  ]);
  return { players, searches, ratings, setups, hands };
}

function participantProfilesSql(actor: string) {
  return sql`
    WITH user_games AS (
      SELECT white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE white_id = ${actor}
      UNION ALL
      SELECT white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE black_id = ${actor}
      UNION ALL
      SELECT white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE red_id = ${actor}
      UNION ALL
      SELECT white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE blue_id = ${actor}
    ),
    participant_ids AS (
      SELECT white_id AS id FROM user_games WHERE white_id IS NOT NULL AND white_id <> ''
      UNION
      SELECT black_id AS id FROM user_games WHERE black_id IS NOT NULL AND black_id <> ''
      UNION
      SELECT red_id AS id FROM user_games WHERE red_id IS NOT NULL AND red_id <> ''
      UNION
      SELECT blue_id AS id FROM user_games WHERE blue_id IS NOT NULL AND blue_id <> ''
    )
    SELECT p.id, p.created_at, p.updated_at,
      CASE WHEN p.deleted_at IS NULL THEN p.username ELSE '' END AS username,
      CASE WHEN p.deleted_at IS NULL THEN p.username_norm ELSE NULL END AS username_norm,
      CASE WHEN p.deleted_at IS NULL THEN p.avatar_config ELSE NULL END AS avatar_config,
      CASE WHEN p.deleted_at IS NULL THEN p.account_kind ELSE NULL END AS account_kind,
      p.username_changed_at, p.deleted_at
    FROM profile AS p
    INNER JOIN participant_ids AS pid ON pid.id = p.id
    ORDER BY p.id
  `;
}

const authorizeMatchmakingView = queryRequires(PERMISSION.matchmakingView);

export const multiplayerSessionQuery = defineQuery({
  name: 'chessMultiplayerSession',
  changesWith: 'owner',
  authorize(ctx) {
    markSessionInScope(ctx.db, ctx.env.actorId);
    return authorizeMatchmakingView(ctx);
  },
  async run(ctx) {
    const actor = ctx.env.actorId;
    const [owned, games, profiles] = await Promise.all([
      queryOwnedSessionTables(ctx.db, actor),
      queryUserGames(ctx.db, actor),
      ctx.db.query(participantProfilesSql(actor)),
    ]);
    return {
      profile: profiles,
      chess_multiplayer_ratings: owned.ratings,
      chess_multiplayer_setups: owned.setups,
      chess_multiplayer_hands: owned.hands,
      chess_multiplayer_players: owned.players,
      chess_multiplayer_games: games,
      chess_opponent_searches: owned.searches,
    };
  },
});
