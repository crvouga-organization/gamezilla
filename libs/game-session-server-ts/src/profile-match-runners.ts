import {
  MULTIPLAYER_SESSION_GAMES_LIMIT,
  readSharedUserMultiplayerGames,
} from '@libs/game-matchmaking-shared-ts/multiplayer-session-query';
import {
  matchActivity,
  matchLeaderboard,
  matchRecord,
  PROFILE_ACTIVITY_LIMIT,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import {
  boardOf,
  finishedMatchOf,
  gameBoardsOf,
  matchGameIdOf,
  matchResultFor,
  matchSpeedOf,
} from '@libs/game-matchmaking-shared-ts/profile-match-standings';
import {
  type PersonScope,
  readPersonScope,
} from '@libs/permissions-shared-ts/access-scope';
import { scopedDeciderForActor } from '@libs/permissions-shared-ts/decide-for-actor';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  wireCount,
  wireInstant,
} from '@pkgs/sync-engine-results-shared-ts/result-values';
import { implementQuery } from '@pkgs/sync-engine-server-ts/implement-query';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type {
  LazyMatchRulesSource,
  MatchControlCatalog,
} from './match-control-catalog';

type OwnParams = { readonly userId: string };

async function canViewUserMatchData(
  ctx: QueryCtx,
  params: OwnParams,
  key: typeof PERMISSION.profileViewMatches | typeof PERMISSION.profileViewStats
): Promise<boolean> {
  const nowMs = ctx.env.now().getTime();
  const isSelf = ctx.env.actorId === params.userId;
  if (!isSelf && getRequestReadScope(ctx.db) !== undefined) {
    void readFinishedGames(ctx.db, params.userId).catch(() => undefined);
  }
  const [person, decide] = await Promise.all([
    isSelf
      ? Promise.resolve<PersonScope>({
          relation: 'self',
          friendInCommon: false,
        })
      : readPersonScope(ctx.db, {
          viewerId: ctx.env.actorId,
          targetId: params.userId,
        }),
    scopedDeciderForActor(ctx.db, {
      identity: ctx.env,
      nowMs,
      clientAtMs: nowMs,
    }),
  ]);
  return (
    decide(key, { person }).allowed &&
    decide(PERMISSION.matchmakingView).allowed
  );
}

const authorizeMatches = (ctx: QueryCtx, params: OwnParams) =>
  canViewUserMatchData(ctx, params, PERMISSION.profileViewMatches);

const authorizeStats = (ctx: QueryCtx, params: OwnParams) =>
  canViewUserMatchData(ctx, params, PERMISSION.profileViewStats);

const FINISHED = sql`outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL`;

function userFinishedGamesCte(viewer: string) {
  return sql`
    user_games AS (
      SELECT id, fen, time_control, outcome, created_at, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE white_id = ${viewer} AND ${FINISHED}
      UNION
      SELECT id, fen, time_control, outcome, created_at, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE black_id = ${viewer} AND ${FINISHED}
      UNION
      SELECT id, fen, time_control, outcome, created_at, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE red_id = ${viewer} AND ${FINISHED}
      UNION
      SELECT id, fen, time_control, outcome, created_at, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE blue_id = ${viewer} AND ${FINISHED}
    )
  `;
}

const FINISHED_GAMES_CACHE_KEY = 'chess_multiplayer_games';

type FinishedGameRow = Record<string, unknown>;

type FinishedGamesCacheEntry = {
  readonly version: number;
  readonly byUser: Map<string, Promise<readonly FinishedGameRow[]>>;
};

const finishedGamesCaches = new WeakMap<
  RequestReadScope,
  FinishedGamesCacheEntry
>();

function finishedGamesBucketFor(
  scope: RequestReadScope,
  version: number
): Map<string, Promise<readonly FinishedGameRow[]>> {
  const existing = finishedGamesCaches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.byUser;
  }
  const fresh: FinishedGamesCacheEntry = { version, byUser: new Map() };
  finishedGamesCaches.set(scope, fresh);
  return fresh.byUser;
}

function queryFinishedGames(
  db: QueryCtx['db'],
  userId: string
): Promise<readonly FinishedGameRow[]> {
  return db.query(sql`
    WITH ${userFinishedGamesCte(userId)}
    SELECT id, fen, time_control, outcome, created_at,
      white_id, black_id, red_id, blue_id
    FROM user_games
    ORDER BY created_at DESC, id ASC
  `);
}

const FINISHED_OUTCOMES = new Set<unknown>([
  'white',
  'black',
  'red',
  'blue',
  'draw',
]);

function createdAtIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : '';
}

function compareFinishedGame(a: FinishedGameRow, b: FinishedGameRow): number {
  const ca = createdAtIso(a['created_at']);
  const cb = createdAtIso(b['created_at']);
  if (ca !== cb) return ca > cb ? -1 : 1;
  const ia = String(a['id'] ?? '');
  const ib = String(b['id'] ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

function finishedGamesFromSession(
  rows: readonly FinishedGameRow[]
): readonly FinishedGameRow[] {
  return rows
    .filter(
      (row) =>
        (row['deleted_at'] === null || row['deleted_at'] === undefined) &&
        FINISHED_OUTCOMES.has(row['outcome'])
    )
    .sort(compareFinishedGame);
}

async function resolveFinishedGames(
  db: QueryCtx['db'],
  userId: string
): Promise<readonly FinishedGameRow[]> {
  const sessionGames = readSharedUserMultiplayerGames(db, userId);
  if (sessionGames !== undefined) {
    const shared = await sessionGames;
    if (shared.length <= MULTIPLAYER_SESSION_GAMES_LIMIT) {
      return finishedGamesFromSession(shared);
    }
  }
  return queryFinishedGames(db, userId);
}

function readFinishedGames(
  db: QueryCtx['db'],
  userId: string
): Promise<readonly FinishedGameRow[]> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return queryFinishedGames(db, userId);
  const byUser = finishedGamesBucketFor(
    scope,
    requestReadVersion(scope, FINISHED_GAMES_CACHE_KEY)
  );
  const cached = byUser.get(userId);
  if (cached !== undefined) return cached;
  const promise = resolveFinishedGames(db, userId).catch((error: unknown) => {
    if (byUser.get(userId) === promise) byUser.delete(userId);
    throw error;
  });
  byUser.set(userId, promise);
  return promise;
}

function wonByUser(row: FinishedGameRow, userId: string): boolean {
  const outcome = row['outcome'];
  return (
    (outcome === 'white' && row['white_id'] === userId) ||
    (outcome === 'black' && row['black_id'] === userId) ||
    (outcome === 'red' && row['red_id'] === userId) ||
    (outcome === 'blue' && row['blue_id'] === userId)
  );
}

const matchRecordRunner = implementQuery(matchRecord, {
  singleStatement: true,
  authorize: authorizeStats,
  async run({ db }, { userId }) {
    const rows = await readFinishedGames(db, userId);
    let won = 0;
    let drawn = 0;
    for (const row of rows) {
      if (row['outcome'] === 'draw') drawn += 1;
      else if (wonByUser(row, userId)) won += 1;
    }
    return {
      finished: wireCount(rows.length),
      won: wireCount(won),
      drawn: wireCount(drawn),
    };
  },
});

function activityRunner(rules: TurnGames) {
  const gameOf = matchGameIdOf(rules);
  return implementQuery(matchActivity, {
    singleStatement: true,
    authorize: authorizeMatches,
    async run({ db }, { userId }) {
      const rows = (await readFinishedGames(db, userId)).slice(
        0,
        PROFILE_ACTIVITY_LIMIT
      );
      return {
        recent: rows.map((row) => {
          const match = finishedMatchOf(row);
          return {
            id: String(row['id']),
            gameId: gameOf(match),
            result: matchResultFor(match, userId),
            startedAt: wireInstant(row['created_at']),
          };
        }),
      };
    },
  });
}

function leaderboardRunner(rules: TurnGames) {
  const gameOf = matchGameIdOf(rules);
  const speedOf = matchSpeedOf(rules);
  return implementQuery(matchLeaderboard, {
    singleStatement: true,
    authorize: authorizeStats,
    async run({ db }, { userId, filter }) {
      const rows = await readFinishedGames(db, userId);
      const matches = rows.map(finishedMatchOf);
      if (filter) {
        const selected = matches.filter(
          (match) =>
            speedOf(match) === filter.speed && gameOf(match) === filter.gameId
        );
        return { filter, overall: boardOf(selected, userId), games: [] };
      }
      return {
        overall: boardOf(matches, userId),
        games: gameBoardsOf(matches, gameOf, userId, speedOf),
      };
    },
  });
}

function needsProfileFenFallback(
  matches: readonly ReturnType<typeof finishedMatchOf>[],
  catalog: MatchControlCatalog
): boolean {
  return matches.some(
    (match) =>
      catalog.offeredGameIdForControl(match.time_control) === null &&
      match.fen.length > 0
  );
}

function lazyActivityRunner(source: LazyMatchRulesSource) {
  return implementQuery(matchActivity, {
    singleStatement: true,
    authorize: authorizeMatches,
    async run({ db }, { userId }) {
      const rows = (await readFinishedGames(db, userId)).slice(
        0,
        PROFILE_ACTIVITY_LIMIT
      );
      const matches = rows.map(finishedMatchOf);
      const gameOf = needsProfileFenFallback(matches, source.catalog)
        ? matchGameIdOf(await source.loadRules())
        : (match: Pick<ReturnType<typeof finishedMatchOf>, 'time_control'>) =>
            source.catalog.offeredGameIdForControl(match.time_control);
      return {
        recent: rows.map((row, index) => {
          const match = matches[index] ?? finishedMatchOf(row);
          return {
            id: String(row['id']),
            gameId: gameOf(match),
            result: matchResultFor(match, userId),
            startedAt: wireInstant(row['created_at']),
          };
        }),
      };
    },
  });
}

function lazyLeaderboardRunner(source: LazyMatchRulesSource) {
  return implementQuery(matchLeaderboard, {
    singleStatement: true,
    authorize: authorizeStats,
    async run({ db }, { userId, filter }) {
      const rows = await readFinishedGames(db, userId);
      const matches = rows.map(finishedMatchOf);
      const fallbackRules = needsProfileFenFallback(matches, source.catalog)
        ? await source.loadRules()
        : null;
      const gameOf =
        fallbackRules !== null
          ? matchGameIdOf(fallbackRules)
          : (match: ReturnType<typeof finishedMatchOf>) =>
              source.catalog.offeredGameIdForControl(match.time_control);
      const speedOf =
        fallbackRules !== null
          ? matchSpeedOf(fallbackRules)
          : (match: ReturnType<typeof finishedMatchOf>) =>
              source.catalog.speedForControl(match.time_control);
      if (filter) {
        const selected = matches.filter(
          (match) =>
            speedOf(match) === filter.speed && gameOf(match) === filter.gameId
        );
        return { filter, overall: boardOf(selected, userId), games: [] };
      }
      return {
        overall: boardOf(matches, userId),
        games: gameBoardsOf(matches, gameOf, userId, speedOf),
      };
    },
  });
}

export function profileMatchRunners(rules: TurnGames) {
  return [
    matchRecordRunner,
    activityRunner(rules),
    leaderboardRunner(rules),
  ] as const;
}

export function lazyProfileMatchRunners(source: LazyMatchRulesSource) {
  return [
    matchRecordRunner,
    lazyActivityRunner(source),
    lazyLeaderboardRunner(source),
  ] as const;
}
