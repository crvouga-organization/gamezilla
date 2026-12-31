import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import { wireCount } from '@platform/sync-engine-results-shared/result-values';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { offeredMatchChoices } from '@product/game-matchmaking-shared/match-choice';
import {
  MULTIPLAYER_SESSION_ROWS_LIMIT,
  readSharedUserMultiplayerGames,
} from '@product/game-matchmaking-shared/multiplayer-session-query';
import {
  headToHead,
  type MatchBoard,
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
  matchSpeedOf,
} from '@product/game-matchmaking-shared/profile-match-standings';
import {
  type ClockSpeed,
  MULTIPLAYER_SPEEDS,
} from '@product/game-matchmaking-shared/time-control';
import {
  type PersonScope,
  readPersonScope,
} from '@product/permissions-shared/access-scope';
import { scopedDeciderForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  filteredBoardSql,
  finishedSummarySql,
  gamesTogetherSql,
  KEPT_GAMES,
  keptSummarySql,
} from './finished-game-sql';
import {
  boardFromRankedRows,
  compareRecentItems,
  countsFromRawRows,
  type FinishedSummary,
  finishedGamesFromSession,
  type GameOf,
  type GamesOf,
  gameBoardsFromSql,
  hiddenPlayers,
  type KeptSummary,
  parseFinishedSummary,
  parseKeptSummary,
  type Row,
  recentFromRaw,
  summarizeHeadToHead,
} from './finished-game-summary';
import type {
  LazyMatchRulesSource,
  MatchControlCatalog,
  OfferedMatchControl,
} from './match-control-catalog';
import { ratingLeaderboardRunner } from './rating-leaderboard';

type OwnParams = { readonly userId: string };
type BoardFilter = { readonly gameId: string; readonly speed: ClockSpeed };
type MatchResolvers = {
  readonly gameOf: GameOf;
  readonly speedOf: (match: FinishedMatch) => ClockSpeed | undefined;
};
type LeaderboardSource = {
  readonly controls: readonly OfferedMatchControl[];
  readonly loadResolvers: (
    matches: readonly FinishedMatch[]
  ) => Promise<MatchResolvers>;
  readonly loadUnfilteredGameOf: (speedRows: readonly Row[]) => Promise<GameOf>;
};

const EMPTY_BOARD: MatchBoard = { entries: [], total: 0 };
const FINISHED_GAMES_CACHE_KEY = 'chess_multiplayer_games';

function offeredControlsFromRules(
  rules: TurnGames
): readonly OfferedMatchControl[] {
  return offeredMatchChoices(rules).map((choice) => {
    const suffix = choice.ratingPool.split(':').at(-1);
    const speed = MULTIPLAYER_SPEEDS.find((value) => value === suffix);
    return {
      control: choice.id,
      gameId: rules.forControl(choice.id).id,
      speed,
    };
  });
}

async function canViewUserMatchData(
  ctx: QueryCtx,
  params: OwnParams,
  key:
    | typeof PERMISSION.profileViewMatches
    | typeof PERMISSION.profileViewStats,
  controls: readonly OfferedMatchControl[]
): Promise<boolean> {
  const nowMs = ctx.env.now().getTime();
  const isSelf = ctx.env.actorId === params.userId;
  if (!isSelf && getRequestReadScope(ctx.db) !== undefined) {
    void readFinishedSummary(ctx, params.userId, controls).catch(
      () => undefined
    );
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
  void readKeptSummary(db, userId).catch(() => undefined);
}

const makeAuthorizeActivity =
  (controls: readonly OfferedMatchControl[]) =>
  (ctx: QueryCtx, params: OwnParams) => {
    startKeptGamesWhileAuthorizing(ctx, params);
    return canViewUserMatchData(
      ctx,
      params,
      PERMISSION.profileViewMatches,
      controls
    );
  };

const makeAuthorizeStats =
  (controls: readonly OfferedMatchControl[]) =>
  (ctx: QueryCtx, params: OwnParams) =>
    canViewUserMatchData(ctx, params, PERMISSION.profileViewStats, controls);

const makeAuthorizeRecord =
  (controls: readonly OfferedMatchControl[]) =>
  (ctx: QueryCtx, params: OwnParams) => {
    startKeptGamesWhileAuthorizing(ctx, params);
    return canViewUserMatchData(
      ctx,
      params,
      PERMISSION.profileViewStats,
      controls
    );
  };

type FinishedSummaryCacheEntry = {
  readonly version: string;
  readonly byUser: Map<string, Promise<FinishedSummary>>;
};

const finishedGamesCaches = new WeakMap<
  RequestReadScope,
  FinishedSummaryCacheEntry
>();

function finishedGamesBucketFor(
  scope: RequestReadScope,
  version: string
): Map<string, Promise<FinishedSummary>> {
  const existing = finishedGamesCaches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.byUser;
  }
  const fresh: FinishedSummaryCacheEntry = { version, byUser: new Map() };
  finishedGamesCaches.set(scope, fresh);
  return fresh.byUser;
}

async function queryFinishedSummary(
  ctx: QueryCtx,
  userId: string,
  controls: readonly OfferedMatchControl[]
): Promise<FinishedSummary> {
  return parseFinishedSummary(
    await ctx.db.query(
      await finishedSummarySql(userId, ctx.env.actorId, controls)
    ),
    userId
  );
}

async function resolveFinishedSummary(
  ctx: QueryCtx,
  userId: string,
  controls: readonly OfferedMatchControl[]
): Promise<FinishedSummary> {
  const sessionGames = readSharedUserMultiplayerGames(ctx.db, userId, 'cached');
  if (sessionGames !== undefined) {
    const shared = await sessionGames;
    if (shared.length <= MULTIPLAYER_SESSION_ROWS_LIMIT) {
      return { kind: 'raw', rows: finishedGamesFromSession(shared) };
    }
  }
  return queryFinishedSummary(ctx, userId, controls);
}

function readFinishedSummary(
  ctx: QueryCtx,
  userId: string,
  controls: readonly OfferedMatchControl[]
): Promise<FinishedSummary> {
  const scope = getRequestReadScope(ctx.db);
  if (scope === undefined) return queryFinishedSummary(ctx, userId, controls);
  const byUser = finishedGamesBucketFor(
    scope,
    JSON.stringify([
      ctx.env.actorId,
      requestReadVersion(scope, FINISHED_GAMES_CACHE_KEY),
      requestReadVersion(scope, 'friends_blocks'),
    ])
  );
  const cached = byUser.get(userId);
  if (cached !== undefined) return cached;
  const promise = resolveFinishedSummary(ctx, userId, controls).catch(
    (error: unknown) => {
      if (byUser.get(userId) === promise) byUser.delete(userId);
      throw error;
    }
  );
  byUser.set(userId, promise);
  return promise;
}

async function readKeptSummary(
  db: QueryCtx['db'],
  userId: string
): Promise<KeptSummary> {
  const raw = requestReadSharing.getRows(
    db,
    KEPT_GAMES,
    `${KEPT_GAMES}:${userId}`
  );
  if (raw !== undefined) return { kind: 'raw', rows: await raw };
  const rows = await requestReadSharing.shareRows(
    db,
    KEPT_GAMES,
    `${KEPT_GAMES}_summary:${userId}`,
    async () => db.query(await keptSummarySql(userId))
  );
  return parseKeptSummary(rows);
}

function makeRecordRunner(controls: readonly OfferedMatchControl[]) {
  return implementQuery(matchRecord, {
    singleStatement: true,
    authorize: makeAuthorizeRecord(controls),
    async run(ctx, { userId }) {
      const [finished, kept] = await Promise.all([
        readFinishedSummary(ctx, userId, controls),
        readKeptSummary(ctx.db, userId),
      ]);
      const a =
        finished.kind === 'sql'
          ? finished.counts
          : countsFromRawRows(finished.rows, userId);
      const b =
        kept.kind === 'sql'
          ? kept.counts
          : countsFromRawRows(kept.rows, userId);
      return {
        finished: wireCount(a.finished + b.finished),
        won: wireCount(a.won + b.won),
        drawn: wireCount(a.drawn + b.drawn),
      };
    },
  });
}

function makeActivityRunner(
  gamesOf: GamesOf,
  controls: readonly OfferedMatchControl[]
) {
  return implementQuery(matchActivity, {
    singleStatement: true,
    authorize: makeAuthorizeActivity(controls),
    async run(ctx, { userId }) {
      const [finished, kept] = await Promise.all([
        readFinishedSummary(ctx, userId, controls),
        readKeptSummary(ctx.db, userId),
      ]);
      const items = [
        ...(finished.kind === 'sql'
          ? finished.recent
          : recentFromRaw(finished.rows, userId)),
        ...(kept.kind === 'sql'
          ? kept.recent
          : recentFromRaw(kept.rows, userId)),
      ]
        .sort(compareRecentItems)
        .slice(0, PROFILE_ACTIVITY_LIMIT);
      const gameOf = await gamesOf(
        items
          .filter((item) => item.gameId === null)
          .map((item) => ({
            white_id: '',
            black_id: '',
            outcome: '',
            time_control: item.timeControl,
            fen: item.fen,
          }))
      );
      return {
        recent: items.map((item) => ({
          id: item.id,
          gameId:
            item.gameId ??
            gameOf({ time_control: item.timeControl, fen: item.fen }),
          result: item.result,
          startedAt: item.startedAt,
        })),
      };
    },
  });
}

function ratedMatches(rows: readonly Row[]) {
  return rows.filter((row) => row['stakes'] === 'rated').map(finishedMatchOf);
}

async function filterRawRows(
  ctx: QueryCtx,
  source: LeaderboardSource,
  rows: readonly Row[],
  { filter, userId }: { filter: BoardFilter; userId: string }
) {
  const matches = ratedMatches(rows);
  const { gameOf, speedOf } = await source.loadResolvers(matches);
  const selected = matches.filter(
    (match) =>
      speedOf(match) === filter.speed && gameOf(match) === filter.gameId
  );
  return {
    filter,
    overall: boardOf(selected, userId, await hiddenPlayers(ctx, userId, rows)),
    games: [],
  };
}

async function runFilteredBoard(
  source: LeaderboardSource,
  ctx: QueryCtx,
  userId: string,
  filter: BoardFilter
) {
  const sessionGames = readSharedUserMultiplayerGames(ctx.db, userId, 'cached');
  if (sessionGames !== undefined) {
    const shared = await sessionGames;
    if (shared.length <= MULTIPLAYER_SESSION_ROWS_LIMIT) {
      return filterRawRows(ctx, source, finishedGamesFromSession(shared), {
        filter,
        userId,
      });
    }
  }
  const matchingControls = source.controls
    .filter((c) => c.gameId === filter.gameId && c.speed === filter.speed)
    .map((c) => c.control);
  if (matchingControls.length === 0) {
    return { filter, overall: EMPTY_BOARD, games: [] };
  }
  const rows = await ctx.db.query(
    await filteredBoardSql(userId, ctx.env.actorId, matchingControls)
  );
  if (rows.length > 0 && !('p' in (rows[0] ?? {}))) {
    return filterRawRows(ctx, source, rows, { filter, userId });
  }
  return { filter, overall: boardFromRankedRows(rows, userId), games: [] };
}

async function runUnfilteredBoard(
  source: LeaderboardSource,
  ctx: QueryCtx,
  userId: string
) {
  const summary = await readFinishedSummary(ctx, userId, source.controls);
  if (summary.kind === 'raw') {
    const hidden = await hiddenPlayers(ctx, userId, summary.rows);
    const matches = ratedMatches(summary.rows);
    const { gameOf, speedOf } = await source.loadResolvers(matches);
    return {
      overall: boardOf(matches, userId, hidden),
      games: gameBoardsOf(matches, gameOf, userId, { speedOf, hidden }),
    };
  }
  const gameOf = await source.loadUnfilteredGameOf(summary.speedRows);
  return {
    overall: summary.overall,
    games: gameBoardsFromSql(summary, gameOf, userId),
  };
}

function makeLeaderboardRunner(source: LeaderboardSource) {
  return implementQuery(matchLeaderboard, {
    singleStatement: true,
    authorize: makeAuthorizeStats(source.controls),
    run: (ctx, { userId, filter }) =>
      filter
        ? runFilteredBoard(source, ctx, userId, filter)
        : runUnfilteredBoard(source, ctx, userId),
  });
}

function needsProfileFenFallback(
  matches: readonly Pick<FinishedMatch, 'time_control' | 'fen'>[],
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
  matches: readonly Pick<FinishedMatch, 'time_control' | 'fen'>[]
): Promise<GameOf> {
  return needsProfileFenFallback(matches, source.catalog)
    ? matchGameIdOf(await source.loadRules())
    : (match) => source.catalog.offeredGameIdForControl(match.time_control);
}

function headToHeadRunner(gamesOf: GamesOf) {
  return implementQuery(headToHead, {
    singleStatement: true,
    async run({ db, env }, { userId }) {
      if (userId === env.actorId) return { countedUntil: null, games: [] };
      const rows = await db.query(await gamesTogetherSql(env.actorId, userId));
      const gameOf = await gamesOf(rows.map(finishedMatchOf));
      return summarizeHeadToHead({
        rows,
        gameOf,
        one: env.actorId,
        other: userId,
      });
    },
  });
}

export function profileMatchRunners(rules: TurnGames) {
  const controls = offeredControlsFromRules(rules);
  const gameOf = matchGameIdOf(rules);
  const speedOf = matchSpeedOf(rules);
  const gamesOf = async () => gameOf;
  const boardSource: LeaderboardSource = {
    controls,
    loadResolvers: async () => ({ gameOf, speedOf }),
    loadUnfilteredGameOf: async () => gameOf,
  };
  return [
    makeRecordRunner(controls),
    makeActivityRunner(gamesOf, controls),
    makeLeaderboardRunner(boardSource),
    headToHeadRunner(gamesOf),
    ratingLeaderboardRunner(async () => rules),
  ] as const;
}

export function lazyProfileMatchRunners(source: LazyMatchRulesSource) {
  const controls = source.catalog.offeredControls;
  const gamesOf: GamesOf = (matches) => lazyGameOf(source, matches);
  const boardSource: LeaderboardSource = {
    controls,
    loadResolvers: async (matches) => {
      const rules = needsProfileFenFallback(matches, source.catalog)
        ? await source.loadRules()
        : null;
      return rules !== null
        ? { gameOf: matchGameIdOf(rules), speedOf: matchSpeedOf(rules) }
        : {
            gameOf: (m) =>
              source.catalog.offeredGameIdForControl(m.time_control),
            speedOf: (m) => source.catalog.speedForControl(m.time_control),
          };
    },
    loadUnfilteredGameOf: async (speedRows) => {
      const needsRules = speedRows.some(
        (row) =>
          String(row['g'] ?? '') === '' && String(row['f'] ?? '').length > 0
      );
      return needsRules
        ? matchGameIdOf(await source.loadRules())
        : (m) => source.catalog.offeredGameIdForControl(m.time_control);
    },
  };
  return [
    makeRecordRunner(controls),
    makeActivityRunner(gamesOf, controls),
    makeLeaderboardRunner(boardSource),
    headToHeadRunner(gamesOf),
    ratingLeaderboardRunner(source.loadRules),
  ] as const;
}
