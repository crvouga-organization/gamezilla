import { expect, test } from 'bun:test';
import { multiplayerSessionQuery } from '@libs/game-matchmaking-shared-ts/multiplayer-session-query';
import { multiplayerSpaceQuery } from '@libs/game-matchmaking-shared-ts/multiplayer-space-query';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';

function createWaveCountingCtx(options?: {
  readonly onQuery?: (db: QueryCtx['db'], q: Sql<unknown>) => void;
}) {
  let waves = 0;
  let inFlight = 0;
  let statementCount = 0;
  const db: QueryCtx['db'] = attachRequestReadScope({
    query: async (q: Sql<unknown>) => {
      options?.onQuery?.(db, q);
      statementCount += 1;
      if (inFlight === 0) waves += 1;
      inFlight += 1;
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      return [];
    },
  });
  const ctx: QueryCtx = {
    db,
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'device-1',
      isAnon: false,
      now: () => new Date('2026-12-09T00:00:00.000Z'),
    },
  };
  return {
    ctx,
    getWaves: () => waves,
    getStatementCount: () => statementCount,
  };
}

test('chessMultiplayerSession runs all statements including participant profiles in a single wave', async () => {
  const tracker = createWaveCountingCtx();
  await multiplayerSessionQuery.run(tracker.ctx, {});
  expect(tracker.getStatementCount()).toBe(3);
  expect(tracker.getWaves()).toBe(1);
});

test('chessMultiplayerSpace runs all statements in a single wave', async () => {
  const tracker = createWaveCountingCtx();
  await multiplayerSpaceQuery.run(tracker.ctx, { spaceId: 'space-1' });
  expect(tracker.getWaves()).toBe(1);
});

test('chessMultiplayerSpace authorize preserves request read scope for permission caching', async () => {
  let clientConfigCalls = 0;
  const scopedDb: QueryCtx['db'] = attachRequestReadScope({
    query: async (q: Sql<unknown>) => {
      if (q.sql.includes('client_config')) clientConfigCalls += 1;
      return [];
    },
  });
  const ctx: QueryCtx = {
    db: scopedDb,
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'device-1',
      isAnon: false,
      now: () => new Date('2026-12-09T00:00:00.000Z'),
    },
  };
  await multiplayerSpaceQuery.authorize?.(ctx, { spaceId: 'space-1' });
  await multiplayerSpaceQuery.authorize?.(ctx, { spaceId: 'space-2' });
  expect(clientConfigCalls).toBe(1);
});

const SESSION_STAMP = '2026-12-18T00:00:00.000Z';

async function seedMultiplayerSessionDb() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
  ]);
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ('alice', 'alice', 'alice', ${SESSION_STAMP}, ${SESSION_STAMP}),
      ('bob', 'bob', 'bob', ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (id, match_id, white_id, black_id, created_at, updated_at)
    VALUES ('game-1', 'match-1', 'alice', 'bob', ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, owner_id, game_id, created_at, updated_at)
    VALUES ('player-1', 'alice', 'game-1', ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_opponent_searches (id, owner_id, search_id, standing, joined_at_ms, created_at, updated_at)
    VALUES ('search-1', 'alice', 's-1', 'waiting', ${100}, ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_ratings (id, owner_id, speed, rating, rating_deviation, volatility_micros, games, created_at, updated_at)
    VALUES ('rating-1', 'alice', 'blitz', ${1500}, ${120}, ${60000}, ${3}, ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_setups (id, owner_id, game_id, side, setup, created_at, updated_at, deleted_at)
    VALUES ('setup-1', 'alice', 'game-1', 'white', 'kqr', ${SESSION_STAMP}, ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_hands (id, owner_id, game_id, side, hand, created_at, updated_at)
    VALUES ('hand-1', 'alice', 'game-1', 'white', 'abc', ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  return db;
}

test('chessMultiplayerSession returns all five owner tables from one combined statement including tombstones', async () => {
  const db = await seedMultiplayerSessionDb();
  let statements = 0;
  try {
    const tables = await multiplayerSessionQuery.run(
      {
        db: attachRequestReadScope({
          query: (q) => {
            statements += 1;
            return db.query(sql<Record<string, unknown>>`${q}`);
          },
        }),
        env: {
          actorId: 'alice',
          accountId: 'alice',
          deviceId: 'device-1',
          isAnon: false,
          now: () => new Date(SESSION_STAMP),
        },
      },
      {}
    );
    expect(statements).toBe(3);
    expect(tables['chess_multiplayer_players']).toMatchObject([
      { id: 'player-1', owner_id: 'alice', game_id: 'game-1' },
    ]);
    expect(tables['chess_opponent_searches']).toMatchObject([
      {
        id: 'search-1',
        owner_id: 'alice',
        search_id: 's-1',
        joined_at_ms: 100,
      },
    ]);
    expect(tables['chess_multiplayer_ratings']).toMatchObject([
      { id: 'rating-1', owner_id: 'alice', speed: 'blitz', rating: 1500 },
    ]);
    expect(tables['chess_multiplayer_setups']).toMatchObject([
      { id: 'setup-1', side: 'white', setup: 'kqr', deleted_at: SESSION_STAMP },
    ]);
    expect(tables['chess_multiplayer_hands']).toMatchObject([
      { id: 'hand-1', side: 'white', hand: 'abc', deleted_at: null },
    ]);
    expect(tables['chess_multiplayer_games']).toHaveLength(1);
    expect(tables['profile']).toHaveLength(2);
  } finally {
    await db.disconnect();
  }
});

function makeScopedSpaceCtx(allowPresence: boolean) {
  let playerReads = 0;
  const db: QueryCtx['db'] = attachRequestReadScope({
    query: async (q: Sql<unknown>) => {
      if (q.sql.includes('FROM spaces')) {
        return allowPresence
          ? [
              {
                host_id: 'alice',
                host_member_id: 'alice',
                host_account_id: 'alice',
                joined_id: 'space-1:alice',
              },
            ]
          : [];
      }
      if (q.sql.includes('SELECT p.* FROM chess_multiplayer_players')) {
        playerReads += 1;
        return [{ id: 'player-1' }];
      }
      return [];
    },
  });
  const ctx: QueryCtx = {
    db,
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'device-1',
      isAnon: false,
      now: () => new Date('2026-12-09T00:00:00.000Z'),
    },
  };
  return { ctx, getPlayerReads: () => playerReads };
}

test('chessMultiplayerSpace prefetches space tables on request read scope and reuses or discards by permission', async () => {
  const allowedCase = makeScopedSpaceCtx(true);
  expect(
    await multiplayerSpaceQuery.authorize?.(allowedCase.ctx, {
      spaceId: 'space-1',
    })
  ).toBe(true);
  expect(allowedCase.getPlayerReads()).toBe(1);
  const firstRun = await multiplayerSpaceQuery.run(allowedCase.ctx, {
    spaceId: 'space-1',
  });
  expect(firstRun['chess_multiplayer_players']).toMatchObject([
    { id: 'player-1' },
  ]);
  expect(allowedCase.getPlayerReads()).toBe(1);

  const deniedCase = makeScopedSpaceCtx(false);
  expect(
    await multiplayerSpaceQuery.authorize?.(deniedCase.ctx, {
      spaceId: 'space-2',
    })
  ).toBe(false);
  expect(deniedCase.getPlayerReads()).toBe(1);
  await multiplayerSpaceQuery.run(deniedCase.ctx, { spaceId: 'space-2' });
  expect(deniedCase.getPlayerReads()).toBe(2);
});
