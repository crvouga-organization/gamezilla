import { parseJsonValue } from '@platform/matchmaking-sql-shared/matchmaker-internals';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import type sql from '@platform/sql-shared/sql';
import {
  type Bookmark,
  markBefore,
} from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';

export { registerChessHistoryCodecLoader } from '@product/match-history-shared/match-history-codec-registry';

type Row = Record<string, unknown>;

const MULTIPLAYER_GAMES_CACHE_KEY = 'chess_multiplayer_games';
export const MULTIPLAYER_SESSION_GAMES_LIMIT = 1_000;
export const MULTIPLAYER_SESSION_ROWS_LIMIT = 5_000;
const FINISHED_GAMES_IN_VIEW = 1;

const loadSessionSql = () =>
  import('@product/match-history-shared/match-history-query-sql');

export async function preloadMatchHistoryQuerySql(): Promise<void> {
  await loadSessionSql();
}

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
  userId: string,
  mode: 'load' | 'cached' = 'load'
): Promise<readonly Row[]> | undefined {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return undefined;
  const byUser = userGamesBucketFor(
    scope,
    requestReadVersion(scope, MULTIPLAYER_GAMES_CACHE_KEY)
  );
  const existing = byUser.get(userId);
  if (existing !== undefined) return existing;
  if (mode === 'cached' || !sessionInScope.get(scope)?.has(userId))
    return undefined;
  return queryUserGames(db, userId);
}

function queryUserGames(
  db: { readonly query: (q: ReturnType<typeof sql>) => Promise<Row[]> },
  actor: string,
  loadingSql?: ReturnType<typeof loadSessionSql>
): Promise<readonly Row[]> {
  const scope = getRequestReadScope(db);
  const load = async () => {
    const { decodeSessionGameRowsAsync, ownGamesSql } = await (loadingSql ??
      loadSessionSql());
    return db.query(ownGamesSql(actor)).then(decodeSessionGameRowsAsync);
  };
  if (scope === undefined) return load();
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
      load
    )
    .catch((error: unknown) => {
      if (byUser.get(actor) === pending) byUser.delete(actor);
      throw error;
    });
  byUser.set(actor, pending);
  return pending;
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
  noticesLater: ['match_history', 'match_history_extra_seats'],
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
      const { ongoingGamesSql } = await loadSessionSql();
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
    const loadingSql = loadSessionSql();
    const sharedGames =
      bookmark === undefined
        ? queryUserGames(db, actor, loadingSql)
        : undefined;
    const sessionSql = await loadingSql;
    const ownedP = sessionSql.readOwnedSessionTables(
      db,
      actor,
      bookmark,
      parseJsonValue
    );
    const gamesP =
      sharedGames ??
      db
        .query(sessionSql.ownGamesSql(actor, bookmark))
        .then(sessionSql.decodeSessionGameRowsAsync);
    const profilesP = db.query(
      sessionSql.participantProfilesSql(actor, bookmark)
    );
    const [{ hands, players, ratings, searches, setups }, games, profiles] =
      await Promise.all([ownedP, gamesP, profilesP]);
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
