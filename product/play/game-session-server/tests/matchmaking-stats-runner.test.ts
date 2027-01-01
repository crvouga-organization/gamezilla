import { expect, test } from 'bun:test';
import sql, { bulk, Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import {
  createTurnGames,
  type GameRules,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MATCHMAKING_ONLINE_COUNT_LIMIT } from '@product/game-matchmaking-shared/profile-match-queries';
import {
  matchmakingStatsRunner,
  medianWaitSeconds,
} from '@product/game-session-server/matchmaking-stats-runner';
import { LIVE_ONLINE_WINDOW_MS } from '@product/observatory-shared/live-reporting';
import { openConformanceDb } from '@product/permissions-shared/world';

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

const notice = {
  side: () => '',
  ending: () => undefined,
  timeoutDraw: () => '',
};

const rules = createTurnGames([
  {
    rules: gameARules,
    unprefixedNamespace: true,
    capabilities: {
      matchmaking: { namespace: '', clockChoices: true, notice },
      history: { record: () => '' },
    },
  } satisfies RegisteredGame,
  {
    rules: gameBRules,
    capabilities: {
      matchmaking: { namespace: 'game-b/', notice },
      history: { record: () => '' },
    },
  } satisfies RegisteredGame,
]);

function rowStatement(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return Sql.retype<Record<string, unknown>>(statement);
}

const NOW_MS = Date.parse('2026-12-21T08:00:00.000Z');

async function open() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...BILLING_TABLES,
  ]);
  await db.run(sql`CREATE TABLE population_live_sessions (
    id TEXT PRIMARY KEY,
    account_id TEXT,
    device_id TEXT,
    place TEXT,
    activity TEXT,
    game TEXT,
    heartbeat_at TEXT,
    frame TEXT,
    frame_at TEXT,
    created_at TEXT,
    updated_at TEXT,
    deleted_at TEXT
  )`);
  const ctx: QueryCtx = {
    db: { query: (statement) => db.query(rowStatement(statement)) },
    env: {
      actorId: 'alice',
      deviceId: 'device-1',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(NOW_MS),
    },
  };
  const runner = matchmakingStatsRunner(rules);
  return { db, ctx, runner };
}

test('medianWaitSeconds computes exact median and ignores empty or invalid durations', () => {
  expect(medianWaitSeconds([])).toBeNull();
  expect(medianWaitSeconds([-100])).toBeNull();
  expect(medianWaitSeconds([8_000])).toBe(8);
  expect(medianWaitSeconds([4_000, 12_000, 30_000])).toBe(12);
  expect(medianWaitSeconds([10_000, 20_000])).toBe(15);
});

async function seedStatsWorld(db: Awaited<ReturnType<typeof open>>['db']) {
  const fresh = new Date(NOW_MS - 10_000).toISOString();
  const stale = new Date(NOW_MS - LIVE_ONLINE_WINDOW_MS - 1).toISOString();

  await db.run(sql`INSERT INTO population_live_sessions
    (id, account_id, device_id, place, activity, game, heartbeat_at, deleted_at)
    VALUES
    ('s1', 'alice', 'd1', 'space', 'looking', 'Game A', ${fresh}, NULL),
    ('s2', 'alice', 'd2', 'space', 'looking', 'Game A', ${fresh}, NULL),
    ('s3', 'bob', 'd3', 'space', 'playing', 'Game A', ${fresh}, NULL),
    ('s4', 'carol', 'd4', 'spaces', 'browsing', NULL, ${fresh}, NULL),
    ('s5', 'stale-user', 'd5', 'spaces', 'browsing', NULL, ${stale}, NULL),
    ('s6', 'gone', 'd6', 'spaces', 'browsing', NULL, ${fresh}, ${fresh})`);

  await db.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, standing, time_control, joined_at_ms, observed_at_ms, deleted_at)
    VALUES
    ('w1', 'alice', 'w1', 'waiting', '5+0', ${NOW_MS - 5_000}, ${NOW_MS - 5_000}, NULL),
    ('w2', 'bob', 'w2', 'waiting', '3+2', ${NOW_MS - 8_000}, ${NOW_MS - 8_000}, NULL),
    ('w3', 'carol', 'w3', 'waiting', 'game-b/match', ${NOW_MS - 3_000}, ${NOW_MS - 3_000}, NULL),
    ('m1', 'p1', 'm1', 'matched', '5+0', ${NOW_MS - 100_000}, ${NOW_MS - 90_000}, NULL),
    ('m2', 'p2', 'm2', 'matched', '5+0', ${NOW_MS - 200_000}, ${NOW_MS - 180_000}, NULL),
    ('m3', 'p3', 'm3', 'matched', '5+0', ${NOW_MS - 300_000}, ${NOW_MS - 240_000}, NULL),
    ('m4', 'p4', 'm4', 'matched', '3+2', ${NOW_MS - 150_000}, ${NOW_MS - 145_000}, NULL),
    ('m5', 'p5', 'm5', 'matched', 'game-b/match', ${NOW_MS - 150_000}, ${NOW_MS - 138_000}, NULL)`);

  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, fen, time_control, outcome, deleted_at)
    VALUES
    ('g1', 'game-a:start', '5+0', 'ongoing', NULL),
    ('g2', 'game-a:start', '3+2', 'ongoing', NULL),
    ('g3', 'game-a:start', '5+0', 'white', NULL),
    ('g4', 'game-b:start', 'game-b/match', 'ongoing', NULL)`);
}

test('matchmakingStats aggregates online players, queue depth, active games, and pool median wait', async () => {
  const { db, ctx, runner } = await open();
  try {
    await seedStatsWorld(db);
    const gameABlitz = await runner.run(ctx, {
      gameId: 'game-a',
      timeControl: '5+0',
    });
    expect(gameABlitz).toEqual({
      onlinePlayers: 3,
      searchingInGame: 2,
      activeGames: 2,
      typicalWaitSeconds: 20,
      searchingAt: [
        { timeControl: '3+2', searching: 1 },
        { timeControl: '5+0', searching: 1 },
      ],
    });

    const gameARapid = await runner.run(ctx, {
      gameId: 'game-a',
      timeControl: '10+0',
    });
    expect(gameARapid).toEqual({
      onlinePlayers: 3,
      searchingInGame: 2,
      activeGames: 2,
      typicalWaitSeconds: 15,
      searchingAt: [
        { timeControl: '3+2', searching: 1 },
        { timeControl: '5+0', searching: 1 },
      ],
    });

    const gameB = await runner.run(ctx, {
      gameId: 'game-b',
      timeControl: null,
    });
    expect(gameB).toEqual({
      onlinePlayers: 3,
      searchingInGame: 1,
      activeGames: 1,
      typicalWaitSeconds: 12,
      searchingAt: [{ timeControl: 'game-b/match', searching: 1 }],
    });
  } finally {
    await db.disconnect();
  }
});

test('matchmakingStats still counts everyone waiting when many matches were just made', async () => {
  const { db, ctx, runner } = await open();
  try {
    await db.run(sql`INSERT INTO chess_opponent_searches
      (id, owner_id, search_id, standing, time_control, joined_at_ms, observed_at_ms)
      VALUES ('w1', 'alice', 'w1', 'waiting', '5+0', ${NOW_MS - 60_000}, ${NOW_MS - 60_000})`);
    const ids = Array.from({ length: 250 }, (_, i) => String(i));
    await db.run(sql`INSERT INTO chess_opponent_searches
      (id, owner_id, search_id, standing, time_control, joined_at_ms, observed_at_ms)
      VALUES ${bulk(ids.map((id) => [`m${id}`, `p${id}`, `m${id}`, 'matched', '5+0', NOW_MS - 20_000, NOW_MS - 10_000]))}`);
    const stats = await runner.run(ctx, {
      gameId: 'game-a',
      timeControl: '5+0',
    });
    expect(stats).toMatchObject({ searchingInGame: 1, typicalWaitSeconds: 10 });
  } finally {
    await db.disconnect();
  }
});

test('matchmakingStats stops counting online players at its limit', async () => {
  const { db, ctx, runner } = await open();
  try {
    const fresh = new Date(NOW_MS - 10_000).toISOString();
    const ids = Array.from(
      { length: MATCHMAKING_ONLINE_COUNT_LIMIT + 5 },
      (_, i) => String(i)
    );
    await db.run(sql`INSERT INTO population_live_sessions
      (id, account_id, device_id, heartbeat_at) VALUES ${bulk(ids.map((id) => [`s${id}`, `p${id}`, `d${id}`, fresh]))}`);
    const stats = await runner.run(ctx, {
      gameId: 'game-a',
      timeControl: null,
    });
    expect(stats).toMatchObject({
      onlinePlayers: MATCHMAKING_ONLINE_COUNT_LIMIT,
    });
  } finally {
    await db.disconnect();
  }
});

test('matchmakingStats returns null typicalWaitSeconds when no recent matches exist', async () => {
  const { db, ctx, runner } = await open();
  try {
    const empty = await runner.run(ctx, {
      gameId: 'game-a',
      timeControl: '5+0',
    });
    expect(empty).toEqual({
      onlinePlayers: 0,
      searchingInGame: 0,
      activeGames: 0,
      typicalWaitSeconds: null,
      searchingAt: [],
    });
  } finally {
    await db.disconnect();
  }
});

test('matchmakingStats resolves games by FEN fallback and ignores unknown controls or invalid match timestamps', async () => {
  const strictRules = createTurnGames([
    {
      rules: gameBRules,
      capabilities: {
        matchmaking: { namespace: 'game-b/', notice },
        history: { record: () => '' },
      },
    } satisfies RegisteredGame,
  ]);
  const { db, ctx } = await open();
  const strictRunner = matchmakingStatsRunner(strictRules);
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, fen, time_control, outcome, deleted_at)
      VALUES
      ('g-fen', 'game-b:start', NULL, 'ongoing', NULL),
      ('g-unknown-fen', 'unknown:pos', NULL, 'ongoing', NULL),
      ('g-empty', NULL, NULL, 'ongoing', NULL),
      ('g-bad-ctrl', 'unknown:pos', 'unknown/5+0', 'ongoing', NULL)`);

    await db.run(sql`INSERT INTO chess_opponent_searches
      (id, owner_id, search_id, standing, time_control, joined_at_ms, observed_at_ms, deleted_at)
      VALUES
      ('s-bad-ctrl', 'p1', 's-bad-ctrl', 'waiting', 'unknown/5+0', ${NOW_MS - 5_000}, ${NOW_MS - 5_000}, NULL),
      ('s-bad-wait', 'p2', 's-bad-wait', 'matched', 'game-b/match', ${NOW_MS - 1_000}, ${NOW_MS - 5_000}, NULL),
      ('s-zero-join', 'p3', 's-zero-join', 'matched', 'game-b/match', 0, ${NOW_MS - 2_000}, NULL),
      ('s-good-wait', 'p4', 's-good-wait', 'matched', 'game-b/match', ${NOW_MS - 15_000}, ${NOW_MS - 5_000}, NULL)`);

    const stats = await strictRunner.run(ctx, {
      gameId: 'game-b',
      timeControl: 'game-b/match',
    });
    expect(stats).toEqual({
      onlinePlayers: 0,
      searchingInGame: 0,
      activeGames: 1,
      typicalWaitSeconds: 10,
      searchingAt: [],
    });
  } finally {
    await db.disconnect();
  }
});

test('search guidance counts only compatible stakes and reports interest at the same clock separately', async () => {
  const { db, ctx, runner } = await open();
  try {
    await seedStatsWorld(db);
    await db.run(
      sql`UPDATE chess_opponent_searches SET stakes='rated' WHERE id IN ('w1','m1')`
    );
    const params = { gameId: 'game-a', timeControl: '5+0' };
    expect(await runner.run(ctx, { ...params, stakes: 'rated' })).toMatchObject(
      {
        searchingInGame: 1,
        searchingAt: [{ timeControl: '5+0', searching: 1 }],
        typicalWaitSeconds: 10,
      }
    );
    expect(
      await runner.run(ctx, { ...params, stakes: 'casual' })
    ).toMatchObject({
      searchingInGame: 1,
      searchingAt: [{ timeControl: '3+2', searching: 1 }],
      typicalWaitSeconds: 40,
      otherStakesSearching: 1,
    });
  } finally {
    await db.disconnect();
  }
});

test('busy pools return counts and preserve individual wait samples after limiting each group', async () => {
  const { db, ctx, runner } = await open();
  try {
    const ids = Array.from({ length: 201 }, (_, i) => String(i));
    for (const standing of ['waiting', 'matched']) {
      await db.run(sql`INSERT INTO chess_opponent_searches
        (id, owner_id, search_id, standing, time_control, joined_at_ms, observed_at_ms)
        VALUES ${bulk(ids.map((id) => [standing + id, standing + id, standing + id, standing, '5+0', NOW_MS - 210_000, NOW_MS - Number(id) * 1000]))}`);
    }
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, fen, time_control, outcome)
      VALUES ${bulk(ids.map((id) => [id, 'game-a:start-' + id, '5+0', 'ongoing']))}`);
    const lengths: number[] = [];
    const result = await runner.run(
      {
        ...ctx,
        db: {
          query: async (statement) => {
            const rows = await ctx.db.query(statement);
            lengths.push(rows.length);
            console.log('sample', rows.length, JSON.stringify(rows).length);
            return rows;
          },
        },
      },
      { gameId: 'game-a', timeControl: '5+0' }
    );
    expect(result).toMatchObject({
      searchingInGame: 200,
      activeGames: 200,
      typicalWaitSeconds: 111,
      searchingAt: [{ timeControl: '5+0', searching: 200 }],
    });
    expect(lengths).toEqual([203]);
  } finally {
    await db.disconnect();
  }
});
