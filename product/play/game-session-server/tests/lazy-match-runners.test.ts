import { expect, test } from 'bun:test';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import {
  createTurnGames,
  type GameRules,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import {
  createMatchControlCatalog,
  type LazyMatchRulesSource,
  type MatchControlEntry,
} from '@product/game-session-server/match-control-catalog';
import { lazyMatchmakingStatsRunner } from '@product/game-session-server/matchmaking-stats-runner';
import { lazyProfileMatchRunners } from '@product/game-session-server/profile-match-runners';

const gameARules: GameRules = {
  id: 'game-a',
  recognizes: (fen) => fen.startsWith('game-a:'),
  initial: () => 'game-a:start',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => false,
  moves: () => [],
};

const gameBRules: GameRules = {
  id: 'game-b',
  recognizes: (fen) => fen.startsWith('game-b:'),
  initial: () => 'game-b:start',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => false,
  moves: () => [],
};

const gameCRules: GameRules = {
  id: 'game-c',
  recognizes: (fen) => fen.startsWith('game-c:'),
  initial: () => 'game-c:start',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => false,
  moves: () => [],
};

const notice = {
  side: () => '',
  ending: () => undefined,
  timeoutDraw: () => '',
};

const testRules = createTurnGames([
  {
    rules: gameARules,
    unprefixedNamespace: true,
    capabilities: {
      matchmaking: {
        namespace: '',
        clockChoices: true,
        customIncrement: true,
        notice,
      },
      history: { record: () => '' },
    },
  } satisfies RegisteredGame,
  {
    rules: gameBRules,
    capabilities: {
      matchmaking: {
        namespace: 'game-b/',
        clockChoices: true,
        presets: [{ id: 'quick/3+2', name: 'Quick', position: 'game-b:quick' }],
        notice,
      },
      history: { record: () => '' },
    },
  } satisfies RegisteredGame,
  {
    rules: gameCRules,
    capabilities: {
      matchmaking: { namespace: 'game-c/', notice },
      history: { record: () => '' },
    },
  } satisfies RegisteredGame,
]);

const TEST_ENTRIES: readonly MatchControlEntry[] = [
  { id: 'game-a', namespace: '', clockChoices: true, customIncrement: true },
  {
    id: 'game-b',
    namespace: 'game-b/',
    clockChoices: true,
    presetIds: ['quick/3+2'],
  },
  { id: 'game-c', namespace: 'game-c/' },
];

const TEST_ENV: QueryCtx['env'] = {
  actorId: 'alice',
  deviceId: 'dev-1',
  accountId: 'alice',
  isAnon: false,
  now: () => new Date('2026-12-21T08:00:00.000Z'),
};

function makeCtx(rows: Record<string, unknown>[]): QueryCtx {
  return {
    db: {
      query: async ({ sql }) =>
        sql.includes('game_finished_sessions') ? [] : rows,
    },
    env: TEST_ENV,
  };
}

function makeSource() {
  let loads = 0;
  const source: LazyMatchRulesSource = {
    catalog: createMatchControlCatalog(TEST_ENTRIES),
    loadRules: async () => {
      loads += 1;
      return testRules;
    },
  };
  return { source, loads: () => loads };
}

test('createMatchControlCatalog routes controls, presets, non-clocked games, speeds, and blanks', () => {
  const catalog = createMatchControlCatalog(TEST_ENTRIES);
  expect(catalog.gameIdForControl('5+0')).toBe('game-a');
  expect(catalog.gameIdForControl('5+7')).toBe('game-a');
  expect(catalog.offeredGameIdForControl('5+7')).toBe('game-a');
  expect(catalog.speedForControl('5+0')).toBe('blitz');
  expect(catalog.gameIdForControl('game-b/quick/3+2')).toBe('game-b');
  expect(catalog.offeredGameIdForControl('game-b/quick/3+2')).toBe('game-b');
  expect(catalog.speedForControl('game-b/quick/3+2')).toBe('blitz');
  expect(catalog.gameIdForControl('game-c/play')).toBe('game-c');
  expect(catalog.offeredGameIdForControl('game-c/play')).toBe('game-c');
  expect(catalog.speedForControl('game-c/play')).toBeUndefined();
  expect(catalog.gameIdForControl(null)).toBeNull();
  expect(catalog.gameIdForControl('')).toBeNull();
  expect(catalog.gameIdForControl('unknown/5+0')).toBeNull();
  expect(catalog.offeredGameIdForControl(null)).toBeNull();
  expect(catalog.offeredGameIdForControl('')).toBeNull();
  expect(catalog.offeredGameIdForControl('unknown/5+0')).toBeNull();
  expect(catalog.speedForControl(null)).toBeUndefined();
  expect(catalog.speedForControl('')).toBeUndefined();
});

const RECOGNIZED_STATS_ROWS = [
  {
    row_kind: 'live',
    online_players: 3,
    standing: '',
    time_control: '',
    joined_at_ms: 0,
    observed_at_ms: 0,
    fen: '',
  },
  {
    row_kind: 'game',
    online_players: 0,
    standing: '',
    time_control: 'game-b/5+0',
    joined_at_ms: 0,
    observed_at_ms: 0,
    fen: 'game-b:start',
  },
  {
    row_kind: 'search',
    online_players: 0,
    standing: 'waiting',
    time_control: 'game-b/5+0',
    joined_at_ms: 0,
    observed_at_ms: 0,
    fen: '',
  },
];

const FEN_ONLY_STATS_ROWS = [
  {
    row_kind: 'game',
    online_players: 0,
    standing: '',
    time_control: '',
    joined_at_ms: 0,
    observed_at_ms: 0,
    fen: 'game-a:start',
  },
];

test('lazyMatchmakingStatsRunner uses catalog without loading rules and falls back on FEN-only games', async () => {
  const { source, loads } = makeSource();
  const runner = lazyMatchmakingStatsRunner(source);
  expect(
    await runner.run?.(makeCtx(RECOGNIZED_STATS_ROWS), {
      gameId: 'game-b',
      timeControl: 'game-b/5+0',
    })
  ).toEqual({
    onlinePlayers: 3,
    searchingInGame: 1,
    searchingAt: [{ timeControl: 'game-b/5+0', searching: 1 }],
    activeGames: 1,
    typicalWaitSeconds: null,
  });
  expect(loads()).toBe(0);

  expect(
    await runner.run?.(makeCtx(FEN_ONLY_STATS_ROWS), {
      gameId: 'game-a',
      timeControl: null,
    })
  ).toEqual({
    onlinePlayers: 0,
    searchingInGame: 0,
    searchingAt: [],
    activeGames: 1,
    typicalWaitSeconds: null,
  });
  expect(loads()).toBe(1);
});

const RECOGNIZED_PROFILE_ROWS = [
  {
    id: 'm-1',
    fen: 'game-b:start',
    time_control: 'game-b/5+0',
    outcome: 'white',
    created_at: '2026-12-21T07:00:00.000Z',
    white_id: 'alice',
    black_id: 'bob',
    stakes: 'rated',
    red_id: null,
    blue_id: null,
  },
  {
    id: 'm-2',
    fen: 'game-c:start',
    time_control: 'game-c/play',
    outcome: 'draw',
    created_at: '2026-12-21T06:00:00.000Z',
    white_id: 'alice',
    black_id: 'bob',
    stakes: 'rated',
    red_id: null,
    blue_id: null,
  },
];

const LEGACY_PROFILE_ROWS = [
  {
    id: 'm-legacy',
    fen: 'game-a:start',
    time_control: null,
    outcome: 'white',
    created_at: '2026-12-21T05:00:00.000Z',
    white_id: 'alice',
    black_id: 'bob',
    stakes: 'rated',
    red_id: null,
    blue_id: null,
  },
];

test('lazyProfileMatchRunners serve known controls without loading rules', async () => {
  const { source, loads } = makeSource();
  const [record, activity, leaderboard] = lazyProfileMatchRunners(source);

  expect(
    await record.run?.(makeCtx(RECOGNIZED_PROFILE_ROWS), { userId: 'alice' })
  ).toEqual({
    finished: 2,
    won: 1,
    drawn: 1,
  });
  expect(
    await activity.run?.(makeCtx(RECOGNIZED_PROFILE_ROWS), { userId: 'alice' })
  ).toEqual({
    recent: [
      {
        id: 'm-1',
        gameId: 'game-b',
        result: 'won',
        startedAt: '2026-12-21T07:00:00.000Z',
      },
      {
        id: 'm-2',
        gameId: 'game-c',
        result: 'draw',
        startedAt: '2026-12-21T06:00:00.000Z',
      },
    ],
  });
  expect(
    await leaderboard.run?.(makeCtx(RECOGNIZED_PROFILE_ROWS), {
      userId: 'alice',
    })
  ).toMatchObject({ overall: { total: 2 } });
  expect(
    await leaderboard.run?.(makeCtx(RECOGNIZED_PROFILE_ROWS), {
      userId: 'alice',
      filter: { gameId: 'game-b', speed: 'blitz' },
    })
  ).toMatchObject({
    filter: { gameId: 'game-b', speed: 'blitz' },
    overall: { total: 2 },
    games: [],
  });
  expect(loads()).toBe(0);
});

test('lazyProfileMatchRunners fall back to rules for FEN-only rows', async () => {
  const { source, loads } = makeSource();
  const [, activity, leaderboard] = lazyProfileMatchRunners(source);

  expect(
    await activity.run?.(makeCtx(LEGACY_PROFILE_ROWS), { userId: 'alice' })
  ).toEqual({
    recent: [
      {
        id: 'm-legacy',
        gameId: 'game-a',
        result: 'won',
        startedAt: '2026-12-21T05:00:00.000Z',
      },
    ],
  });
  expect(
    await leaderboard.run?.(makeCtx(LEGACY_PROFILE_ROWS), {
      userId: 'alice',
      filter: { gameId: 'game-a', speed: 'blitz' },
    })
  ).toMatchObject({
    overall: { total: 0 },
    games: [],
  });
  expect(loads()).toBe(2);
});

test('lazyProfileMatchRunners resolve SQL summary game boards without rules and fall back for FEN rows', async () => {
  const { source, loads } = makeSource();
  const [, , leaderboard] = lazyProfileMatchRunners(source);

  const directRows = [
    { k: 's', n: 2, w: 1, d: 0 },
    { k: 'o', p: 'alice', w: 1, n: 2, d: 1, t: 2 },
    { k: 'p', g: 'game-b', f: '', sp: 'blitz' },
    { k: 'p', g: 'game-b', f: '', sp: 'rapid' },
    { k: 'g', g: 'game-b', f: '', p: 'alice', w: 1, n: 2, d: 1, t: 2 },
  ];
  expect(
    await leaderboard.run?.(makeCtx(directRows), { userId: 'alice' })
  ).toMatchObject({
    overall: { total: 2 },
    games: [{ id: 'game-b', speeds: ['blitz', 'rapid'] }],
  });
  expect(loads()).toBe(0);

  const fallbackRows = [
    { k: 's', n: 2, w: 2, d: 0 },
    { k: 'o', p: 'alice', w: 2, n: 2, d: 1, t: 1 },
    { k: 'p', g: '', f: 'game-a:start', sp: 'blitz' },
    { k: 'p', g: '', f: 'game-a:start', sp: 'rapid' },
    { k: 'g', g: '', f: 'game-a:start', p: 'alice', w: 2, n: 2, d: 1, t: 1 },
  ];
  expect(
    await leaderboard.run?.(makeCtx(fallbackRows), { userId: 'alice' })
  ).toMatchObject({
    overall: { total: 1 },
    games: [{ id: 'game-a', speeds: ['blitz', 'rapid'] }],
  });
  expect(loads()).toBe(1);
});
