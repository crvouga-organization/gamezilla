import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { DEFAULT_QUERY_LIMIT } from '@pkgs/sync-engine-shared-ts/queries-types';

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
  const pending = db.query(statement).catch((error: unknown) => {
    if (byUser.get(actor) === pending) byUser.delete(actor);
    throw error;
  });
  byUser.set(actor, pending);
  return pending;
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
  authorize(ctx) {
    markSessionInScope(ctx.db, ctx.env.actorId);
    return authorizeMatchmakingView(ctx);
  },
  async run(ctx) {
    const actor = ctx.env.actorId;
    const [players, games, searches, ratings, setups, hands, profiles] =
      await Promise.all([
        ctx.db.query(
          sql`SELECT * FROM chess_multiplayer_players WHERE owner_id = ${actor} ORDER BY id`
        ),
        queryUserGames(ctx.db, actor),
        ctx.db.query(
          sql`SELECT * FROM chess_opponent_searches WHERE owner_id = ${actor} ORDER BY id`
        ),
        ctx.db.query(
          sql`SELECT * FROM chess_multiplayer_ratings WHERE owner_id = ${actor} ORDER BY id`
        ),
        ctx.db.query(
          sql`SELECT * FROM chess_multiplayer_setups WHERE owner_id = ${actor} ORDER BY id`
        ),
        ctx.db.query(
          sql`SELECT * FROM chess_multiplayer_hands WHERE owner_id = ${actor} ORDER BY id`
        ),
        ctx.db.query(participantProfilesSql(actor)),
      ]);
    return {
      profile: profiles,
      chess_multiplayer_ratings: ratings,
      chess_multiplayer_setups: setups,
      chess_multiplayer_hands: hands,
      chess_multiplayer_players: players,
      chess_multiplayer_games: games,
      chess_opponent_searches: searches,
    };
  },
});
