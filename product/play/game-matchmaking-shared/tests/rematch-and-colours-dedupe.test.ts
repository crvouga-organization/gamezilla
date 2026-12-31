import { expect, test } from 'bun:test';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import sql, { bulk } from '@platform/sql-shared/sql';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  acceptMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from '@product/game-matchmaking-shared/multiplayer-rematch';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import { ACTION, ROLE } from '@product/permissions-shared/permission-catalog';
import {
  buildPermissionPolicy,
  DEFAULT_PERMISSION_POLICY,
} from '@product/permissions-shared/permission-policy';
import {
  openConformanceDb,
  seedAccess,
  uniformTestLimit,
} from '@product/permissions-shared/world';
import { deviceControlFixture, OLD_CONTROL } from './device-control-fixture';

async function seedFinishedRematchFixture() {
  const f = await deviceControlFixture();
  await f.db.run(
    sql`UPDATE chess_multiplayer_games SET outcome = 'white', revision = 28`
  );
  await f.db.run(
    sql`INSERT INTO chess_multiplayer_players (id, owner_id, game_id)
      VALUES ('p2','bob','four-people'), ('p3','carol','four-people'), ('p4','dave','four-people')`
  );
  const baseArgs = {
    spaceId: 'own-space',
    gameId: 'four-people',
    requestId: 'rematch-req',
    spaceControl: OLD_CONTROL,
  };
  return { f, baseArgs };
}

test('matchmakingFacts caps colour balance at 20 finished games per side for both <=8 and >8 owner batches', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const whiteIndices = Array.from({ length: 25 }, (_, i) => i);
    const blackIndices = Array.from({ length: 3 }, (_, i) => i);
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, red_id, blue_id, outcome, deleted_at, created_at)
      VALUES ${bulk(
        whiteIndices.map((i) => [
          `w-${String(i)}`,
          'alice',
          `opp-${String(i)}`,
          null,
          null,
          'draw',
          null,
          new Date(CASE_NOW_MS + i * 1000).toISOString(),
        ])
      )}`);
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, red_id, blue_id, outcome, deleted_at, created_at)
      VALUES ${bulk(
        blackIndices.map((i) => [
          `b-${String(i)}`,
          `opp-${String(i)}`,
          'alice',
          null,
          null,
          'draw',
          null,
          new Date(CASE_NOW_MS + i * 1000).toISOString(),
        ])
      )}`);
    const repo = new MultiplayerGameRepository(db);
    expect(
      (await repo.matchmakingFacts(['alice', 'opp-0'])).get('alice')
        ?.colourBalance
    ).toBe(17);

    const nineOwners = [
      'alice',
      'opp-0',
      'opp-1',
      'opp-2',
      'opp-3',
      'opp-4',
      'opp-5',
      'opp-6',
      'opp-7',
    ];
    const large = await repo.matchmakingFacts(nineOwners);
    expect(large.size).toBe(9);
    expect(large.get('alice')?.colourBalance).toBe(17);
    expect(large.get('opp-0')?.colourBalance).toBe(0);
  } finally {
    await db.disconnect();
  }
});

async function seedDailyMatchedLimit(
  f: Awaited<ReturnType<typeof deviceControlFixture>>,
  limit: number
) {
  await seedAccess(f.db, {
    input: { [DMN_INPUT.who]: 'account without a subscription' },
    nowMs: f.env.now().getTime(),
    policy: buildPermissionPolicy({
      usageLimits: { matchedGames: uniformTestLimit(limit) },
    }),
  });
}

test('multiplayer rematch refuses looking and blocked opponents with block precedence', async () => {
  const { f, baseArgs } = await seedFinishedRematchFixture();
  try {
    await f.db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id, formulas, joined_at)
      VALUES ('w-bob', 'bob', '[]', ${f.env.now().getTime()})`);
    await f.db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
      VALUES ('bob', 'w-bob', ${true})`);
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        ...baseArgs,
        requestId: 'r-look',
      })
    ).rejects.toMatchObject({ code: 'CHESS_OPPONENT_LOOKING' });

    await f.db.run(sql`INSERT INTO friends_blocks (id, blocker_id, blocked_id)
      VALUES ('blk', 'bob', ${f.env.actorId})`);
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        ...baseArgs,
        requestId: 'r-blk',
      })
    ).rejects.toMatchObject({ code: 'CHESS_REMATCH_ENDED' });
  } finally {
    await f.db.disconnect();
  }
});

test('multiplayer rematch refuses playing and allowance-exhausted opponents', async () => {
  const { f, baseArgs } = await seedFinishedRematchFixture();
  try {
    await f.db.run(
      sql`UPDATE chess_multiplayer_players SET game_id = 'other-game' WHERE owner_id = 'carol'`
    );
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        ...baseArgs,
        requestId: 'r-play',
      })
    ).rejects.toMatchObject({ code: 'CHESS_OPPONENT_PLAYING' });
    await f.db.run(
      sql`UPDATE chess_multiplayer_players SET game_id = 'four-people' WHERE owner_id = 'carol'`
    );

    await seedDailyMatchedLimit(f, 20);
    const todayIso = new Date(f.env.now().getTime()).toISOString();
    const indices = Array.from({ length: 20 }, (_, i) => i);
    await f.db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, outcome, created_at) VALUES ${bulk(
        indices.map((i) => [
          `cap-${String(i)}`,
          'dave',
          'someone',
          'draw',
          todayIso,
        ])
      )}`);
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        ...baseArgs,
        requestId: 'r-cap',
      })
    ).rejects.toMatchObject({ code: 'CHESS_OPPONENT_NO_MATCHED_GAMES_LEFT' });
  } finally {
    await f.db.disconnect();
  }
});

test('multiplayer rematch batches waiting, current-game, and begun-game checks into one query each', async () => {
  const { f, baseArgs } = await seedFinishedRematchFixture();
  try {
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET rematch_offer_by = 'bob' WHERE id = 'four-people'`
    );
    const statements: string[] = [];
    const trackingTx = attachRequestReadScope(
      propagateRequestMeta(f.db, {
        query: (q) => {
          statements.push(q.sql.replace(/\s+/g, ' ').trim());
          return f.db.query(q);
        },
        run: (q) => {
          statements.push(q.sql.replace(/\s+/g, ' ').trim());
          return f.db.run(q);
        },
      } satisfies SqlTx)
    );
    await acceptMultiplayerRematchMutation.run(
      { tx: trackingTx, env: f.env },
      { ...baseArgs, requestId: 'r-ok' }
    );
    expect(
      statements.filter((s) => s.includes('FROM matchmaking_waiting'))
    ).toHaveLength(1);
    expect(
      statements.filter((s) => s.includes('FROM chess_multiplayer_players'))
    ).toHaveLength(1);
    expect(statements.filter((s) => s.includes('white_id IN ('))).toHaveLength(
      1
    );
  } finally {
    await f.db.disconnect();
  }
});

test('multiplayer rematch falls back to begunAt when policy window precedes UTC midnight', async () => {
  const { f, baseArgs } = await seedFinishedRematchFixture();
  try {
    const accountRole = DEFAULT_PERMISSION_POLICY.roles[ROLE.account];
    if (accountRole === undefined) throw new Error('missing account role');
    const weeklyPolicy = {
      ...DEFAULT_PERMISSION_POLICY,
      version: 'weekly-rematch',
      roles: {
        ...DEFAULT_PERMISSION_POLICY.roles,
        [ROLE.account]: {
          ...accountRole,
          quotas: {
            ...accountRole.quotas,
            [ACTION.matchedGameStart]: { limit: 5, window: 'week' as const },
          },
        },
      },
    };
    await seedAccess(f.db, {
      input: { [DMN_INPUT.who]: 'account without a subscription' },
      nowMs: f.env.now().getTime(),
      policy: weeklyPolicy,
    });
    const statements: string[] = [];
    await f.db.transaction((tx) =>
      offerMultiplayerRematchMutation.run(
        {
          tx: {
            query: (q) => {
              statements.push(q.sql.replace(/\s+/g, ' ').trim());
              return tx.query(q);
            },
            run: (q) => tx.run(q),
          },
          env: f.env,
        },
        { ...baseArgs, requestId: 'r-week' }
      )
    );
    expect(
      statements.some(
        (s) =>
          s.includes('SELECT created_at, outcome, white_id') &&
          s.includes('created_at >=')
      )
    ).toBe(true);
  } finally {
    await f.db.disconnect();
  }
});

test('multiplayer rematch propagates actor quota denial and opponent check failures', async () => {
  const { f, baseArgs } = await seedFinishedRematchFixture();
  try {
    await seedDailyMatchedLimit(f, 1);
    const todayIso = new Date(f.env.now().getTime()).toISOString();
    await f.db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, outcome, created_at)
      VALUES ('actor-today', ${f.env.actorId}, 'someone', 'draw', ${todayIso})`);
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        ...baseArgs,
        requestId: 'r-actor-cap',
      })
    ).rejects.toMatchObject({ code: 'quota_exhausted' });
    await f.db.run(
      sql`DELETE FROM chess_multiplayer_games WHERE chess_multiplayer_games.id = 'actor-today'`
    );

    const failingTx: SqlTx = {
      query: (q) =>
        q.sql.includes('auth_users')
          ? Promise.reject(new Error('auth lookup unavailable'))
          : f.db.query(q),
      run: (q) => f.db.run(q),
    };
    await expect(
      offerMultiplayerRematchMutation.run(
        { tx: failingTx, env: f.env },
        { ...baseArgs, requestId: 'r-opp-err' }
      )
    ).rejects.toThrow('auth lookup unavailable');
  } finally {
    await f.db.disconnect();
  }
});
