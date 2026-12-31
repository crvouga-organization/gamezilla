import { getRequestReadScope } from '@platform/sql-client-shared/statement-cache';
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
  matchKeptActivity,
  matchKeptRecord,
} from '@product/game-matchmaking-shared/profile-kept-games';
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
import { filteredBoardSql, gamesTogetherSql } from './finished-game-sql';
import {
  boardFromRankedRows,
  compareRecentItems,
  countsFromRawRows,
  type FinishedRecord,
  finishedGamesFromSession,
  type GameOf,
  type GamesOf,
  gameBoardsFromSql,
  type Row,
  recentFromRaw,
  summarizeHeadToHead,
} from './finished-game-summary';
import type {
  LazyMatchRulesSource,
  MatchControlCatalog,
  OfferedMatchControl,
} from './match-control-catalog';
import {
  hiddenPlayers,
  readFinishedRecord,
  readFinishedSummary,
  readKeptSummary,
} from './profile-match-reads';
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

function offeredControlIds(
  controls: readonly OfferedMatchControl[]
): ReadonlySet<string> {
  return new Set(controls.map((entry) => entry.control));
}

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

type FinishedRead = (ctx: QueryCtx, userId: string) => Promise<unknown>;

async function canViewUserMatchData(
  ctx: QueryCtx,
  params: OwnParams,
  key:
    | typeof PERMISSION.profileViewMatches
    | typeof PERMISSION.profileViewStats,
  prefetch: FinishedRead
): Promise<boolean> {
  const nowMs = ctx.env.now().getTime();
  const isSelf = ctx.env.actorId === params.userId;
  if (!isSelf && getRequestReadScope(ctx.db) !== undefined) {
    void prefetch(ctx, params.userId).catch(() => undefined);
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
  (offered: ReadonlySet<string>) => (ctx: QueryCtx, params: OwnParams) =>
    canViewUserMatchData(ctx, params, PERMISSION.profileViewMatches, (c, id) =>
      readFinishedRecord(c.db, id, offered)
    );

const authorizeKeptActivity = (ctx: QueryCtx, params: OwnParams) => {
  startKeptGamesWhileAuthorizing(ctx, params);
  return canViewUserMatchData(
    ctx,
    params,
    PERMISSION.profileViewMatches,
    (c, userId) => readKeptSummary(c.db, userId)
  );
};

const authorizeKeptRecord = (ctx: QueryCtx, params: OwnParams) => {
  startKeptGamesWhileAuthorizing(ctx, params);
  return canViewUserMatchData(
    ctx,
    params,
    PERMISSION.profileViewStats,
    (c, userId) => readKeptSummary(c.db, userId)
  );
};

const makeAuthorizeStats =
  (controls: readonly OfferedMatchControl[]) =>
  (ctx: QueryCtx, params: OwnParams) =>
    canViewUserMatchData(ctx, params, PERMISSION.profileViewStats, (c, id) =>
      readFinishedSummary(c, id, controls)
    );

const makeAuthorizeRecord =
  (offered: ReadonlySet<string>) => (ctx: QueryCtx, params: OwnParams) =>
    canViewUserMatchData(ctx, params, PERMISSION.profileViewStats, (c, id) =>
      readFinishedRecord(c.db, id, offered)
    );

function wireCounts(
  summary: FinishedRecord,
  userId: string
): { finished: number; won: number; drawn: number } {
  const counts =
    summary.kind === 'sql'
      ? summary.counts
      : countsFromRawRows(summary.rows, userId);
  return {
    finished: wireCount(counts.finished),
    won: wireCount(counts.won),
    drawn: wireCount(counts.drawn),
  };
}

function makeRecordRunner(offered: ReadonlySet<string>) {
  return implementQuery(matchRecord, {
    singleStatement: true,
    authorize: makeAuthorizeRecord(offered),
    async run({ db }, { userId }) {
      return wireCounts(await readFinishedRecord(db, userId, offered), userId);
    },
  });
}

function keptRecordRunner() {
  return implementQuery(matchKeptRecord, {
    singleStatement: true,
    authorize: authorizeKeptRecord,
    async run({ db }, { userId }) {
      return wireCounts(await readKeptSummary(db, userId), userId);
    },
  });
}

async function wireRecent(
  summary: FinishedRecord,
  userId: string,
  gamesOf: GamesOf
) {
  const items = (
    summary.kind === 'sql'
      ? [...summary.recent]
      : recentFromRaw(summary.rows, userId)
  )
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
}

function keptActivityRunner(gamesOf: GamesOf) {
  return implementQuery(matchKeptActivity, {
    singleStatement: true,
    authorize: authorizeKeptActivity,
    async run({ db }, { userId }) {
      return wireRecent(await readKeptSummary(db, userId), userId, gamesOf);
    },
  });
}

function makeActivityRunner(gamesOf: GamesOf, offered: ReadonlySet<string>) {
  return implementQuery(matchActivity, {
    singleStatement: true,
    authorize: makeAuthorizeActivity(offered),
    async run({ db }, { userId }) {
      return wireRecent(
        await readFinishedRecord(db, userId, offered),
        userId,
        gamesOf
      );
    },
  });
}

async function filterRawRows(
  ctx: QueryCtx,
  source: LeaderboardSource,
  rows: readonly Row[],
  { filter, userId }: { filter: BoardFilter; userId: string }
) {
  const matches = rows.map(finishedMatchOf);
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
    const matches = summary.rows.map(finishedMatchOf);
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
    makeRecordRunner(offeredControlIds(controls)),
    makeActivityRunner(gamesOf, offeredControlIds(controls)),
    makeLeaderboardRunner(boardSource),
    headToHeadRunner(gamesOf),
    ratingLeaderboardRunner(async () => rules),
    keptRecordRunner(),
    keptActivityRunner(gamesOf),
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
    makeRecordRunner(offeredControlIds(controls)),
    makeActivityRunner(gamesOf, offeredControlIds(controls)),
    makeLeaderboardRunner(boardSource),
    headToHeadRunner(gamesOf),
    ratingLeaderboardRunner(source.loadRules),
    keptRecordRunner(),
    keptActivityRunner(gamesOf),
  ] as const;
}
