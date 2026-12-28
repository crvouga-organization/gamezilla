import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import sql, { ident, join, type Sql } from '@platform/sql-shared/sql';
import {
  wireCount,
  wireInstant,
} from '@platform/sync-engine-results-shared/result-values';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import {
  GAME_SIDES,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import {
  MULTIPLAYER_SESSION_GAMES_LIMIT,
  readSharedUserMultiplayerGames,
} from '@product/game-matchmaking-shared/multiplayer-session-query';
import {
  type HeadToHeadGame,
  headToHead,
  matchActivity,
  matchLeaderboard,
  matchRecord,
  PROFILE_ACTIVITY_LIMIT,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  boardOf,
  type FinishedMatch,
  finishedMatchOf,
  gameBoardsOf,
  matchGameIdOf,
  matchResultFor,
  matchSpeedOf,
  withGameBetween,
} from '@product/game-matchmaking-shared/profile-match-standings';
import {
  type PersonScope,
  readPersonScope,
} from '@product/permissions-shared/access-scope';
import { scopedDeciderForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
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

function startKeptGamesWhileAuthorizing(
  { db }: QueryCtx,
  { userId }: OwnParams
): void {
  if (getRequestReadScope(db) === undefined) return;
  void readKeptGames(db, userId).catch(() => undefined);
}

const authorizeActivity = (ctx: QueryCtx, params: OwnParams) => {
  startKeptGamesWhileAuthorizing(ctx, params);
  return canViewUserMatchData(ctx, params, PERMISSION.profileViewMatches);
};

const authorizeStats = (ctx: QueryCtx, params: OwnParams) =>
  canViewUserMatchData(ctx, params, PERMISSION.profileViewStats);

const authorizeRecord = (ctx: QueryCtx, params: OwnParams) => {
  startKeptGamesWhileAuthorizing(ctx, params);
  return authorizeStats(ctx, params);
};

const FINISHED = sql`outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL`;

function userFinishedGamesCte(viewer: string) {
  return sql`
    user_games AS (
      SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
      FROM chess_multiplayer_games
      WHERE white_id = ${viewer} AND ${FINISHED}
      UNION
      SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
      FROM chess_multiplayer_games
      WHERE black_id = ${viewer} AND ${FINISHED}
      UNION
      SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
      FROM chess_multiplayer_games
      WHERE red_id = ${viewer} AND ${FINISHED}
      UNION
      SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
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
    SELECT id, fen, time_control, outcome, winners, created_at,
      white_id, black_id, red_id, blue_id, stand_ins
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

function fromEachSeat(
  select: (seat: Sql<unknown>) => Sql<unknown>
): Sql<unknown> {
  return join(
    GAME_SIDES.map((side) => select(ident(`${side}_id`))),
    ' UNION ALL '
  );
}

const KEPT_GAMES = 'game_finished_sessions';

function readKeptGames(
  db: QueryCtx['db'],
  userId: string
): Promise<readonly FinishedGameRow[]> {
  return requestReadSharing.shareRows(
    db,
    KEPT_GAMES,
    `${KEPT_GAMES}:${userId}`,
    () =>
      db.query(
        fromEachSeat(
          (seat) => sql`SELECT id, space_id, game_id, started_at AS created_at,
              outcome, winners, white_id, black_id, red_id, blue_id
            FROM game_finished_sessions
            WHERE ${seat} = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL`
        )
      )
  );
}

async function readPlayedGames(
  db: QueryCtx['db'],
  userId: string
): Promise<readonly FinishedGameRow[]> {
  const games = await Promise.all([
    readFinishedGames(db, userId),
    readKeptGames(db, userId),
  ]);
  return games.flat().sort(compareFinishedGame);
}

const matchRecordRunner = implementQuery(matchRecord, {
  singleStatement: true,
  authorize: authorizeRecord,
  async run({ db }, { userId }) {
    const rows = await readPlayedGames(db, userId);
    let won = 0;
    let drawn = 0;
    for (const row of rows) {
      const result = matchResultFor(finishedMatchOf(row), userId);
      if (result === 'draw') drawn += 1;
      else if (result === 'won') won += 1;
    }
    return {
      finished: wireCount(rows.length),
      won: wireCount(won),
      drawn: wireCount(drawn),
    };
  },
});

type GameOf = (
  match: Pick<FinishedMatch, 'time_control' | 'fen'>
) => string | null;
type GamesOf = (matches: readonly FinishedMatch[]) => Promise<GameOf>;

function playedGameOf(row: FinishedGameRow, gameOf: GameOf): string | null {
  const known = row['game_id'];
  return typeof known === 'string' ? known : gameOf(finishedMatchOf(row));
}

function idWithoutSpaceOf(row: FinishedGameRow): string {
  const id = String(row['id']);
  const space = row['space_id'];
  return typeof space === 'string' ? id.slice(`${space}:`.length) : id;
}

function activityRunner(gamesOf: GamesOf) {
  return implementQuery(matchActivity, {
    singleStatement: true,
    authorize: authorizeActivity,
    async run({ db }, { userId }) {
      const rows = (await readPlayedGames(db, userId)).slice(
        0,
        PROFILE_ACTIVITY_LIMIT
      );
      const gameOf = await gamesOf(rows.map(finishedMatchOf));
      return {
        recent: rows.map((row) => ({
          id: idWithoutSpaceOf(row),
          gameId: playedGameOf(row, gameOf),
          result: matchResultFor(finishedMatchOf(row), userId),
          startedAt: wireInstant(row['created_at']),
        })),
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
  matches: readonly FinishedMatch[],
  catalog: MatchControlCatalog
): boolean {
  return matches.some(
    (match) =>
      catalog.offeredGameIdForControl(match.time_control) === null &&
      match.fen.length > 0
  );
}

async function lazyGameOf(
  source: LazyMatchRulesSource,
  matches: readonly FinishedMatch[]
): Promise<GameOf> {
  return needsProfileFenFallback(matches, source.catalog)
    ? matchGameIdOf(await source.loadRules())
    : (match) => source.catalog.offeredGameIdForControl(match.time_control);
}

function queryGamesTogether(
  db: QueryCtx['db'],
  one: string,
  other: string
): Promise<readonly FinishedGameRow[]> {
  const together = (seat: Sql<unknown>) =>
    sql`${seat} = ${one} AND ${other} IN (white_id, black_id, red_id, blue_id)`;
  const inSpaces = fromEachSeat(
    (seat) => sql`SELECT game_id, ended_at,
        '' AS fen, NULL AS time_control, NULL AS stand_ins,
        outcome, winners, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions WHERE ${together(seat)} AND deleted_at IS NULL`
  );
  const matched = fromEachSeat(
    (seat) => sql`SELECT NULL AS game_id, updated_at AS ended_at,
        fen, time_control, stand_ins,
        outcome, winners, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games WHERE ${together(seat)} AND ${FINISHED}`
  );
  return db.query(sql`${inSpaces} UNION ALL ${matched}`);
}

function countedUntil(rows: readonly FinishedGameRow[]): string | null {
  const ends = rows.flatMap((row) =>
    row['game_id'] === null ? [] : [wireInstant(row['ended_at'])]
  );
  return ends.sort().at(-1) ?? null;
}

const NOTHING_PLAYED = { played: 0, won: 0, lost: 0, drawn: 0 } as const;

function talliedGames(
  rows: readonly FinishedGameRow[],
  gameOf: GameOf,
  one: string,
  other: string
): HeadToHeadGame[] {
  const games = new Map<string | null, HeadToHeadGame>();
  for (const row of rows) {
    const gameId = playedGameOf(row, gameOf);
    const score = games.get(gameId) ?? NOTHING_PLAYED;
    games.set(gameId, {
      gameId,
      ...withGameBetween(score, finishedMatchOf(row), one, other),
    });
  }
  return [...games.values()].sort(
    (a, b) =>
      b.played - a.played ||
      String(a.gameId).localeCompare(String(b.gameId), 'en')
  );
}

function headToHeadRunner(gamesOf: GamesOf) {
  return implementQuery(headToHead, {
    singleStatement: true,
    async run({ db, env }, { userId }) {
      if (userId === env.actorId) return { countedUntil: null, games: [] };
      const rows = await queryGamesTogether(db, env.actorId, userId);
      const gameOf = await gamesOf(rows.map(finishedMatchOf));
      return {
        countedUntil: countedUntil(rows),
        games: talliedGames(rows, gameOf, env.actorId, userId),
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
  const gameOf = matchGameIdOf(rules);
  const gamesOf = async () => gameOf;
  return [
    matchRecordRunner,
    activityRunner(gamesOf),
    leaderboardRunner(rules),
    headToHeadRunner(gamesOf),
  ] as const;
}

export function lazyProfileMatchRunners(source: LazyMatchRulesSource) {
  const gamesOf: GamesOf = (matches) => lazyGameOf(source, matches);
  return [
    matchRecordRunner,
    activityRunner(gamesOf),
    lazyLeaderboardRunner(source),
    headToHeadRunner(gamesOf),
  ] as const;
}
