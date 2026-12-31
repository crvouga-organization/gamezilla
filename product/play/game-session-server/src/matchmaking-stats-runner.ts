import sql from '@platform/sql-shared/sql';
import { wireCount } from '@platform/sync-engine-results-shared/result-values';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  askedStakes,
  type PlayStakes,
} from '@product/game-matchmaking-shared/match-choice';
import {
  MATCHMAKING_ONLINE_COUNT_LIMIT,
  type MatchmakingStatsResult,
  matchmakingStats,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { LIVE_ONLINE_WINDOW_MS } from '@product/observatory-shared/live-reporting';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import type {
  LazyMatchRulesSource,
  MatchControlCatalog,
} from './match-control-catalog';

const RECENT_MATCH_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_SEARCH_SAMPLE = 200;
const MAX_ACTIVE_GAMES_SAMPLE = 200;
const MAX_ONLINE_SAMPLE = 2 * MATCHMAKING_ONLINE_COUNT_LIMIT;

type StatsRow = Record<string, unknown>;

function asInt(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function medianWaitSeconds(
  durationsMs: readonly number[]
): number | null {
  const valid = durationsMs
    .filter((ms) => Number.isFinite(ms) && ms >= 0)
    .sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const middle = Math.floor(valid.length / 2);
  const medianMs =
    valid.length % 2 === 1
      ? (valid[middle] ?? 0)
      : ((valid[middle - 1] ?? 0) + (valid[middle] ?? 0)) / 2;
  return wireCount(Math.round(medianMs / 1000));
}

function gameIdOfControl(
  rules: TurnGames,
  control: string | null
): string | null {
  if (!control) return null;
  try {
    return rules.forControl(control).id;
  } catch {
    return null;
  }
}

function gameIdOfFen(rules: TurnGames, fen: string | null): string | null {
  if (!fen) return null;
  try {
    return rules.forPosition(fen).id;
  } catch {
    return null;
  }
}

type StatsAccumulator = {
  onlinePlayers: number;
  searchingInGame: number;
  otherStakesSearching: number;
  activeGames: number;
  readonly searchingAt: Map<string, number>;
  readonly poolWaits: number[];
  readonly gameWaits: number[];
};

type StatsClassifier = {
  readonly gameIdOfControl: (control: string | null) => string | null;
  readonly gameIdOfFen: (fen: string | null) => string | null;
};

type StatsTarget = {
  readonly classifier: StatsClassifier;
  readonly stakes: PlayStakes;
  readonly gameId: string;
  readonly timeControl: string | null;
};

function recordWait(
  acc: StatsAccumulator,
  row: StatsRow,
  atClock: boolean
): void {
  const joined = asInt(row['joined_at_ms']);
  const matched = asInt(row['observed_at_ms']);
  if (joined <= 0 || matched < joined) return;
  const wait = matched - joined;
  acc.gameWaits.push(wait);
  if (atClock) acc.poolWaits.push(wait);
}

function recordSearchRow(
  acc: StatsAccumulator,
  row: StatsRow,
  target: StatsTarget
): void {
  const control = asText(row['time_control']);
  if (target.classifier.gameIdOfControl(control) !== target.gameId) return;
  const standing = asText(row['standing']);
  if (askedStakes(row['stakes']) !== target.stakes) {
    if (standing === 'waiting' && control === target.timeControl)
      acc.otherStakesSearching += 1;
    return;
  }
  if (standing === 'waiting') {
    acc.searchingInGame += 1;
    if (control !== null)
      acc.searchingAt.set(control, (acc.searchingAt.get(control) ?? 0) + 1);
    return;
  }
  recordWait(acc, row, control !== null && control === target.timeControl);
}

function summarizeStatsRows(
  rows: readonly StatsRow[],
  target: StatsTarget
): MatchmakingStatsResult {
  const acc: StatsAccumulator = {
    onlinePlayers: 0,
    searchingInGame: 0,
    otherStakesSearching: 0,
    activeGames: 0,
    searchingAt: new Map(),
    poolWaits: [],
    gameWaits: [],
  };
  for (const row of rows) {
    const kind = asText(row['row_kind']);
    if (kind === 'live') {
      acc.onlinePlayers = wireCount(
        Math.min(asInt(row['online_players']), MATCHMAKING_ONLINE_COUNT_LIMIT)
      );
    } else if (kind === 'game') {
      const id =
        target.classifier.gameIdOfControl(asText(row['time_control'])) ??
        target.classifier.gameIdOfFen(asText(row['fen']));
      if (id === target.gameId) acc.activeGames += 1;
    } else if (kind === 'search') {
      recordSearchRow(acc, row, target);
    }
  }
  return {
    onlinePlayers: acc.onlinePlayers,
    searchingInGame: wireCount(acc.searchingInGame),
    ...(acc.otherStakesSearching
      ? { otherStakesSearching: wireCount(acc.otherStakesSearching) }
      : {}),
    activeGames: wireCount(acc.activeGames),
    typicalWaitSeconds: medianWaitSeconds(
      acc.poolWaits.length > 0 ? acc.poolWaits : acc.gameWaits
    ),
    searchingAt: [...acc.searchingAt]
      .map(([timeControl, searching]) => ({
        timeControl,
        searching: wireCount(searching),
      }))
      .toSorted((a, b) => (a.timeControl < b.timeControl ? -1 : 1)),
  };
}

function classifierFromRules(rules: TurnGames): StatsClassifier {
  return {
    gameIdOfControl: (control) => gameIdOfControl(rules, control),
    gameIdOfFen: (fen) => gameIdOfFen(rules, fen),
  };
}

function classifierFromCatalog(catalog: MatchControlCatalog): StatsClassifier {
  return {
    gameIdOfControl: catalog.gameIdForControl,
    gameIdOfFen: () => null,
  };
}

function needsFenFallback(
  rows: readonly StatsRow[],
  catalog: MatchControlCatalog
): boolean {
  return rows.some(
    (row) =>
      asText(row['row_kind']) === 'game' &&
      catalog.gameIdForControl(asText(row['time_control'])) === null &&
      asText(row['fen']) !== null
  );
}

const authorizeMatchmakingStats = queryRequires(PERMISSION.matchmakingView);

function matchmakingStatsSql(onlineCutoff: string, recentSinceMs: number) {
  return sql<StatsRow>`
    WITH live AS (
      SELECT COUNT(DISTINCT account_id) AS online_players
      FROM (
        SELECT account_id
        FROM population_live_sessions
        WHERE deleted_at IS NULL AND heartbeat_at > ${onlineCutoff}
        LIMIT ${MAX_ONLINE_SAMPLE}
      ) AS recent
    ),
    waiting AS (
      SELECT id, standing, stakes, time_control, joined_at_ms, observed_at_ms
      FROM chess_opponent_searches
      WHERE deleted_at IS NULL AND standing = ${'waiting'}
      ORDER BY observed_at_ms DESC, id ASC
      LIMIT ${MAX_SEARCH_SAMPLE}
    ),
    matched AS (
      SELECT id, standing, stakes, time_control, joined_at_ms, observed_at_ms
      FROM chess_opponent_searches
      WHERE deleted_at IS NULL
        AND standing = ${'matched'}
        AND observed_at_ms >= ${recentSinceMs}
        AND joined_at_ms IS NOT NULL
      ORDER BY observed_at_ms DESC, id ASC
      LIMIT ${MAX_SEARCH_SAMPLE}
    ),
    searches AS (
      SELECT id, standing, stakes, time_control, joined_at_ms, observed_at_ms FROM waiting
      UNION
      SELECT id, standing, stakes, time_control, joined_at_ms, observed_at_ms FROM matched
    ),
    active AS (
      SELECT time_control, fen
      FROM chess_multiplayer_games
      WHERE deleted_at IS NULL AND outcome = ${'ongoing'}
      ORDER BY updated_at DESC, id ASC
      LIMIT ${MAX_ACTIVE_GAMES_SAMPLE}
    )
    SELECT 'live' AS row_kind, online_players, '' AS standing, '' AS stakes, '' AS time_control, 0 AS joined_at_ms, 0 AS observed_at_ms, '' AS fen FROM live
    UNION ALL
    SELECT 'search' AS row_kind, 0 AS online_players, standing, stakes, COALESCE(time_control, '') AS time_control, COALESCE(joined_at_ms, 0) AS joined_at_ms, COALESCE(observed_at_ms, 0) AS observed_at_ms, '' AS fen FROM searches
    UNION ALL
    SELECT 'game' AS row_kind, 0 AS online_players, '' AS standing, '' AS stakes, COALESCE(time_control, '') AS time_control, 0 AS joined_at_ms, 0 AS observed_at_ms, COALESCE(fen, '') AS fen FROM active
  `;
}

export function matchmakingStatsRunner(rules: TurnGames) {
  const classifier = classifierFromRules(rules);
  return implementQuery(matchmakingStats, {
    singleStatement: true,
    authorize: authorizeMatchmakingStats,
    async run({ db, env }, { gameId, timeControl, stakes }) {
      const nowMs = env.now().getTime();
      const onlineCutoff = new Date(
        nowMs - LIVE_ONLINE_WINDOW_MS
      ).toISOString();
      const recentSinceMs = nowMs - RECENT_MATCH_WINDOW_MS;
      const rows = await db.query(
        matchmakingStatsSql(onlineCutoff, recentSinceMs)
      );
      return summarizeStatsRows(rows, {
        classifier,
        gameId,
        timeControl,
        stakes: askedStakes(stakes),
      });
    },
  });
}

export function lazyMatchmakingStatsRunner(source: LazyMatchRulesSource) {
  const fastClassifier = classifierFromCatalog(source.catalog);
  return implementQuery(matchmakingStats, {
    singleStatement: true,
    authorize: authorizeMatchmakingStats,
    async run({ db, env }, { gameId, timeControl, stakes }) {
      const nowMs = env.now().getTime();
      const onlineCutoff = new Date(
        nowMs - LIVE_ONLINE_WINDOW_MS
      ).toISOString();
      const recentSinceMs = nowMs - RECENT_MATCH_WINDOW_MS;
      const rows = await db.query(
        matchmakingStatsSql(onlineCutoff, recentSinceMs)
      );
      const classifier = needsFenFallback(rows, source.catalog)
        ? classifierFromRules(await source.loadRules())
        : fastClassifier;
      return summarizeStatsRows(rows, {
        classifier,
        gameId,
        timeControl,
        stakes: askedStakes(stakes),
      });
    },
  });
}
