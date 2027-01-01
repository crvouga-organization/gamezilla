import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { bumpRequestReadVersion } from '@platform/sql-client-shared/statement-cache';
import sql, { Sql } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { ComputedResult } from '@platform/sync-engine-shared/result-query';
import { isComputedResult } from '@platform/sync-engine-shared/result-query';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import {
  createTurnGames,
  type GameRules,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { PROFILE_KEPT_QUERIES } from '@product/game-matchmaking-shared/profile-kept-games';
import { PROFILE_MATCH_QUERIES } from '@product/game-matchmaking-shared/profile-match-queries';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { countingMatchQueries } from './counting-match-queries';

const chessRules = {
  id: 'game-a',
  recognizes: (fen: string) => fen === 'game-a-fen',
  initial: () => 'game-a-fen',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => false,
  moves: () => [],
} satisfies GameRules;
const chess = {
  rules: chessRules,
  unprefixedNamespace: true,
  capabilities: {
    matchmaking: {
      namespace: '',
      clockChoices: true,
      notice: {
        side: () => '',
        ending: () => undefined,
        timeoutDraw: () => '',
      },
    },
    history: { record: () => '' },
  },
} satisfies RegisteredGame;
const rules = createTurnGames([chess]);

function plain<R>(output: R | ComputedResult<R>): R {
  return isComputedResult(output) ? output.value : output;
}

function rowStatement(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return Sql.retype<Record<string, unknown>>(statement);
}

function ctxFor(db: SqlClient, actorId: string): QueryCtx {
  return {
    db: { query: (statement) => db.query(rowStatement(statement)) },
    env: {
      actorId,
      deviceId: 'device',
      accountId: actorId,
      isAnon: false,
      now: () => new Date(0),
    },
  };
}

async function seed(db: SqlClient) {
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, fen, time_control, white_id, black_id, red_id, blue_id, outcome, deleted_at)
    VALUES
    ('white-win', '2026-10-21', 'game-a-fen', '5+0', 'me', 'b', NULL, NULL, 'white', NULL),
    ('black-draw', '2026-10-22', 'game-a-fen', NULL, 'a', 'me', NULL, NULL, 'draw', NULL),
    ('red-win', '2026-10-23', 'other', NULL, 'a', 'b', 'me', 'd', 'red', NULL),
    ('blue-loss', '2026-10-23', 'game-a-fen', '5+0', 'a', 'b', 'c', 'me', 'black', NULL),
    ('watched', '2026-10-24', 'game-a-fen', '5+0', 'a', 'b', 'c', 'd', 'red', NULL),
    ('aborted', '2026-10-25', 'game-a-fen', '5+0', 'me', 'b', NULL, NULL, 'aborted', NULL),
    ('unfinished', '2026-10-26', 'game-a-fen', '5+0', 'me', 'b', NULL, NULL, 'ongoing', NULL),
    ('removed', '2026-10-27', 'game-a-fen', '5+0', 'me', 'b', NULL, NULL, 'white', '2026-10-28')`);
  await db.run(sql`UPDATE chess_multiplayer_games SET stakes = 'rated'`);
}

async function open() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    syncEngineTopicSeq,
    finishedSessions,
  ]);
  await seed(db);
  const [record, activity, leaderboard] = profileMatchRunners(rules);
  return { db, record, activity, leaderboard };
}

test('the record counts every occupied seat once and excludes watched, unfinished, aborted and deleted games', async () => {
  const { db, record } = await open();
  try {
    expect(await record.run(ctxFor(db, 'me'), { userId: 'me' })).toEqual({
      finished: 4,
      won: 2,
      drawn: 1,
    });
    expect(await record.run(ctxFor(db, 'new'), { userId: 'new' })).toEqual({
      finished: 0,
      won: 0,
      drawn: 0,
    });
  } finally {
    await db.disconnect();
  }
});

test('a person who left a shared draw to a computer player is told they lost it', async () => {
  const { db, record, activity } = await open();
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, fen, time_control, white_id, black_id, red_id, blue_id, outcome, stand_ins, deleted_at)
      VALUES ('left', '2026-10-29', 'game-a-fen', NULL, 'stayed', 'left', 'third', 'fourth', 'draw', 'black', NULL)`);
    expect(await record.run(ctxFor(db, 'left'), { userId: 'left' })).toEqual({
      finished: 1,
      won: 0,
      drawn: 0,
    });
    expect(
      await record.run(ctxFor(db, 'stayed'), { userId: 'stayed' })
    ).toEqual({ finished: 1, won: 0, drawn: 1 });
    expect(
      await activity.run(ctxFor(db, 'left'), { userId: 'left' })
    ).toMatchObject({ recent: [{ id: 'left', result: 'lost' }] });
  } finally {
    await db.disconnect();
  }
});

test('activity lists the latest finishes, newest first with stable ties, mapped to a game when one is recognized', async () => {
  const { db, activity } = await open();
  try {
    const result = await activity.run(ctxFor(db, 'me'), { userId: 'me' });
    expect(result).toEqual({
      recent: [
        {
          id: 'blue-loss',
          gameId: 'game-a',
          result: 'lost',
          startedAt: expect.any(String),
        },
        {
          id: 'red-win',
          gameId: null,
          result: 'won',
          startedAt: expect.any(String),
        },
        {
          id: 'black-draw',
          gameId: 'game-a',
          result: 'draw',
          startedAt: expect.any(String),
        },
        {
          id: 'white-win',
          gameId: 'game-a',
          result: 'won',
          startedAt: expect.any(String),
        },
      ],
    });
  } finally {
    await db.disconnect();
  }
});

test('the leaderboard ranks everyone the viewer played and is empty for a newcomer', async () => {
  const { db, leaderboard } = await open();
  try {
    const mine = plain(
      await leaderboard.run(ctxFor(db, 'me'), { userId: 'me' })
    );
    expect(mine.overall.entries[0]).toEqual({
      person: 'me',
      wins: 2,
      games: 4,
      rank: 1,
    });
    expect(mine.overall.total).toBe(mine.overall.entries.length);
    const none = plain(
      await leaderboard.run(ctxFor(db, 'new'), { userId: 'new' })
    );
    expect(none).toEqual({ overall: { entries: [], total: 0 }, games: [] });
  } finally {
    await db.disconnect();
  }
});

async function queryLeaderboard(
  db: SqlClient,
  filter?: { gameId: string; speed: string }
) {
  return runQuery(
    {
      db,
      registry: queryRegistry([
        ...PROFILE_MATCH_QUERIES,
        ...PROFILE_KEPT_QUERIES,
      ]),
      runners: resultRunnerRegistry(profileMatchRunners(rules)),
      auth: ctxFor(db, 'me').env,
      nextCheckpoint: () => 'cp-1',
    },
    {
      name: 'matchLeaderboard',
      params: { userId: 'me', ...(filter ? { filter } : {}) },
    }
  );
}

test('speed rankings use completed, registered matches and preserve a tied leader and an owner beyond the first 25', async () => {
  const { db } = await open();
  try {
    for (let i = 0; i < 26; i++) {
      await db.run(sql`INSERT INTO chess_multiplayer_games
        (id, created_at, fen, time_control, white_id, black_id, outcome, stakes)
        VALUES (${'rapid-' + i}, '2026-10-29', 'game-a-fen', ${i % 2 ? '10+5' : '15+10'},
          'me', ${'rival-' + i}, 'black','rated')`);
    }
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, fen, time_control, white_id, black_id, outcome)
      VALUES ('legacy', '2026-10-29', 'game-a-fen', 'obsolete/10+5', 'me', 'a', 'white')`);
    expect(await queryLeaderboard(db)).toMatchObject({
      status: 'ok',
      result: {
        value: { games: [{ id: 'game-a', speeds: ['blitz', 'rapid'] }] },
      },
    });
    const rapid = { gameId: 'game-a', speed: 'rapid' };
    expect(await queryLeaderboard(db, rapid)).toMatchObject({
      status: 'ok',
      result: {
        value: {
          filter: rapid,
          games: [],
          overall: {
            total: 27,
            outsideLeaders: { person: 'me', rank: 27, wins: 0, games: 26 },
          },
        },
      },
    });
    const blitz = { gameId: 'game-a', speed: 'blitz' };
    expect(await queryLeaderboard(db, blitz)).toMatchObject({
      status: 'ok',
      result: {
        value: {
          filter: blitz,
          games: [],
          overall: {
            total: 4,
            entries: [
              { person: 'b', rank: 1, wins: 1, games: 2 },
              { person: 'me', rank: 1, wins: 1, games: 2 },
              { person: 'a', rank: 3, wins: 0, games: 1 },
              { person: 'c', rank: 3, wins: 0, games: 1 },
            ],
          },
        },
      },
    });
  } finally {
    await db.disconnect();
  }
});

test('a stranger cannot read a record its owner keeps to themself', async () => {
  const { db, record, leaderboard } = await open();
  try {
    await db.run(sql`INSERT INTO profile_privacy_settings (
      id, owner_id, account_private, profile_visibility, activity_visibility,
      friends_visibility, matches_visibility, stats_visibility,
      presence_visibility, friend_requests_policy, space_invites_policy,
      created_at, updated_at, deleted_at
    ) VALUES (
      'privacy:me', 'me', ${false}, 'everyone', 'everyone', 'everyone',
      'everyone', 'nobody', 'everyone', 'everyone', 'everyone',
      '2026-10-01', '2026-10-01', NULL
    )`);
    expect(
      await record.authorize?.(ctxFor(db, 'stranger'), { userId: 'me' })
    ).toBe(false);
    expect(await record.authorize?.(ctxFor(db, 'me'), { userId: 'me' })).toBe(
      true
    );
    expect(
      await leaderboard.authorize?.(ctxFor(db, 'stranger'), {
        userId: 'me',
        filter: { gameId: 'game-a', speed: 'blitz' },
      })
    ).toBe(false);
  } finally {
    await db.disconnect();
  }
});

async function expectKeptReadLater(
  deps: Parameters<typeof runQuery>[0]
): Promise<void> {
  const [keptRecordRes, keptActivityRes] = await Promise.all([
    runQuery(deps, { name: 'matchKeptRecord', params: { userId: 'me' } }),
    runQuery(deps, { name: 'matchKeptActivity', params: { userId: 'me' } }),
  ]);
  const kept = ['friends_blocks', 'game_finished_sessions'];
  expect(keptRecordRes).toMatchObject({
    status: 'ok',
    result: { sources: kept, value: { finished: 0, won: 0, drawn: 0 } },
  });
  expect(keptActivityRes).toMatchObject({
    status: 'ok',
    result: { sources: kept, value: { recent: [] } },
  });
}

test('record, activity, and leaderboard share one read of each kind of game within a request batch, and kept games read their own', async () => {
  const { db } = await open();
  try {
    const counted = countingMatchQueries(db);
    const deps = {
      db: counted.db,
      registry: queryRegistry([
        ...PROFILE_MATCH_QUERIES,
        ...PROFILE_KEPT_QUERIES,
      ]),
      runners: resultRunnerRegistry(profileMatchRunners(rules)),
      auth: ctxFor(db, 'me').env,
      nextCheckpoint: () => 'cp-1',
    };

    const [recordRes, activityRes, leaderboardRes] = await Promise.all([
      runQuery(deps, { name: 'matchRecord', params: { userId: 'me' } }),
      runQuery(deps, { name: 'matchActivity', params: { userId: 'me' } }),
      runQuery(deps, { name: 'matchLeaderboard', params: { userId: 'me' } }),
    ]);
    expect(counted.matchReads()).toBe(1);
    expect(counted.friendReads()).toBe(0);

    await expectKeptReadLater(deps);
    expect(counted.matchReads()).toBe(1);
    expect(counted.friendReads()).toBe(1);
    const common = [
      'chess_multiplayer_games',
      'friends_blocks',
      'match_history',
      'match_history_extra_seats',
    ];
    const sources = [
      ...common,
      'game_finished_sessions',
      'match_history_spaces',
    ].sort();
    expect(recordRes).toMatchObject({
      status: 'ok',
      result: { sources, value: { finished: 4, won: 2, drawn: 1 } },
    });
    expect(activityRes).toMatchObject({ status: 'ok', result: { sources } });
    expect(leaderboardRes).toMatchObject({
      status: 'ok',
      result: { sources: common },
    });

    bumpRequestReadVersion(counted.db, 'chess_multiplayer_games');
    await runQuery(deps, { name: 'matchRecord', params: { userId: 'me' } });
    expect(counted.matchReads()).toBe(2);
    expect(counted.friendReads()).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('profile match queries reuse chessMultiplayerSession games scan in the same request batch', async () => {
  const { db } = await open();
  try {
    await db.run(
      sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('1','me','b')`
    );
    const counted = countingMatchQueries(db);
    const deps = {
      db: counted.db,
      registry: queryRegistry([
        multiplayerSessionQuery,
        ...PROFILE_MATCH_QUERIES,
        ...PROFILE_KEPT_QUERIES,
      ]),
      runners: resultRunnerRegistry(profileMatchRunners(rules)),
      auth: ctxFor(db, 'me').env,
      nextCheckpoint: () => 'cp-1',
    };

    const [sessionRes, recordRes, activityRes, leaderboardRes] =
      await Promise.all([
        runQuery(deps, { name: 'chessMultiplayerSession', params: {} }),
        runQuery(deps, { name: 'matchRecord', params: { userId: 'me' } }),
        runQuery(deps, { name: 'matchActivity', params: { userId: 'me' } }),
        runQuery(deps, { name: 'matchLeaderboard', params: { userId: 'me' } }),
      ]);

    expect(counted.scans()).toBe(1);
    expect(sessionRes).toMatchObject({ status: 'ok' });
    expect(recordRes).toMatchObject({
      status: 'ok',
      result: { value: { finished: 4, won: 2, drawn: 1 } },
    });
    expect(activityRes).toMatchObject({
      status: 'ok',
      result: {
        value: {
          recent: [
            { id: 'blue-loss', result: 'lost' },
            { id: 'red-win', result: 'won' },
            { id: 'black-draw', result: 'draw' },
            { id: 'white-win', result: 'won' },
          ],
        },
      },
    });
    expect(leaderboardRes).toMatchObject({ status: 'ok' });
    expect(JSON.stringify(leaderboardRes)).not.toContain('"person":"b"');
  } finally {
    await db.disconnect();
  }
});

test('a shared win counts as won for each winner and as lost for the rest', async () => {
  const { db, record, activity } = await open();
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, fen, white_id, black_id, red_id, outcome, winners)
      VALUES ('shared', '2026-10-29', 'game-a-fen', 'ann', 'ben', 'cat', 'draw', 'white,red')`);
    const seen = [];
    for (const userId of ['ann', 'ben', 'cat']) {
      const { won, drawn } = plain(
        await record.run(ctxFor(db, userId), { userId })
      );
      const { recent } = plain(
        await activity.run(ctxFor(db, userId), { userId })
      );
      seen.push([userId, won, drawn, recent[0]?.result]);
    }
    expect(seen).toEqual([
      ['ann', 1, 0, 'won'],
      ['ben', 0, 0, 'lost'],
      ['cat', 1, 0, 'won'],
    ]);
  } finally {
    await db.disconnect();
  }
});

test('with 120 finished games, record, activity, and leaderboard transfer O(1) bytes from SQL', async () => {
  const { db } = await open();
  try {
    const metered = countingMatchQueries(db);
    for (let i = 0; i < 120; i++) {
      const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString();
      await db.run(sql`INSERT INTO chess_multiplayer_games
        (id, created_at, fen, time_control, white_id, black_id, outcome, stakes)
        VALUES (${'hist-' + i}, ${day}, 'game-a-fen', '5+0', 'heavy', ${'rival-' + i}, ${i % 2 === 0 ? 'white' : 'black'},'rated')`);
    }
    const deps = {
      db: metered.db,
      registry: queryRegistry([
        ...PROFILE_MATCH_QUERIES,
        ...PROFILE_KEPT_QUERIES,
      ]),
      runners: resultRunnerRegistry(profileMatchRunners(rules)),
      auth: ctxFor(db, 'heavy').env,
      nextCheckpoint: () => 'cp-1',
    };
    const [recordRes, activityRes, leaderboardRes] = await Promise.all([
      runQuery(deps, { name: 'matchRecord', params: { userId: 'heavy' } }),
      runQuery(deps, { name: 'matchActivity', params: { userId: 'heavy' } }),
      runQuery(deps, { name: 'matchLeaderboard', params: { userId: 'heavy' } }),
    ]);
    expect(recordRes).toMatchObject({
      status: 'ok',
      result: { value: { finished: 120, won: 60, drawn: 0 } },
    });
    expect(activityRes).toMatchObject({ status: 'ok' });
    expect(leaderboardRes).toMatchObject({
      status: 'ok',
      result: { value: { overall: { total: 121 } } },
    });
    expect(metered.bytes()).toBeLessThan(6_000);
  } finally {
    await db.disconnect();
  }
});

test('boards hide both block directions on my profile and another player’s profile', async () => {
  const { db, leaderboard } = await open();
  try {
    await db.run(
      sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('1','me','b'),('2','a','me'),('3','d','c')`
    );
    for (const viewer of ['me', 'd']) {
      for (const filter of [
        undefined,
        { gameId: 'game-a', speed: 'blitz' } as const,
      ]) {
        const result = plain(
          await leaderboard.run(ctxFor(db, viewer), { userId: 'me', filter })
        );
        const people = result.overall.entries.map((e) => e.person);
        expect(people).toContain('me');
        expect(people.includes('c')).toBe(viewer === 'me');
        expect(JSON.stringify(result)).not.toContain('"person":"b"');
        expect(JSON.stringify(result)).not.toContain('"person":"a"');
      }
    }
  } finally {
    await db.disconnect();
  }
});
