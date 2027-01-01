import { expect, test } from 'bun:test';
import { deliverPartsThrough } from '@platform/async-shared/deferred';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { readOwnedSessionTables } from '@product/match-history-shared/match-history-query-sql';
import {
  multiplayerSessionQuery,
  readSharedUserMultiplayerGames,
} from '@product/match-projection-shared/multiplayer-session-query';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { billing } from './find-local-fixture';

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

test('a spectator refreshes on both room updates and their own block changes', () => {
  const { entryChannel } = multiplayerSpaceQuery;
  if (!entryChannel) throw new Error('Missing spectator channels');
  expect(entryChannel({ spaceId: 'space-1' }, { actorId: 'alice' })).toEqual([
    'room:space-1',
    'user:alice',
  ]);
});

test('readSharedUserMultiplayerGames loads via fallback and shares the promise per user', async () => {
  let gameQueries = 0;
  const tracker = createWaveCountingCtx({
    onQuery: (_db, q) => {
      if (q.sql.includes('chess_multiplayer_games')) gameQueries += 1;
    },
  });
  await multiplayerSessionQuery.authorize?.(tracker.ctx, {});
  const first = readSharedUserMultiplayerGames(tracker.ctx.db, 'alice');
  const second = readSharedUserMultiplayerGames(tracker.ctx.db, 'alice');
  expect(first).toBeDefined();
  expect(second).toBe(first);
  expect(await first).toEqual([]);
  expect(gameQueries).toBe(1);
});

test('server space reads finish even when the client cannot download app files', async () => {
  const restore = deliverPartsThrough({
    bring: () => Promise.reject(new Error('client offline')),
  });
  try {
    const tracker = createWaveCountingCtx();
    await multiplayerSpaceQuery.run(tracker.ctx, { spaceId: 'space-1' });
    expect(tracker.getStatementCount()).toBe(4);
  } finally {
    restore();
  }
});

test('chessMultiplayerSpace runs all statements in a single wave', async () => {
  const tracker = createWaveCountingCtx();
  await multiplayerSpaceQuery.run(tracker.ctx, { spaceId: 'space-1' });
  expect(tracker.getStatementCount()).toBe(4);
  expect(tracker.getWaves()).toBe(1);
});

test('a warm space snapshot joins the current batch of reads', async () => {
  const params = { spaceId: 'space-1' };
  await multiplayerSpaceQuery.run(createWaveCountingCtx().ctx, params);
  const tracker = createWaveCountingCtx();
  await Promise.all([
    tracker.ctx.db.query(sql`SELECT 1`),
    multiplayerSpaceQuery.run(tracker.ctx, params),
  ]);
  expect(tracker.getStatementCount()).toBe(5);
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
    ...SPACES_TABLES,
    ...FRIENDS_TABLES,
    billing,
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
    INSERT INTO chess_opponent_searches (id, owner_id, space_id, search_id, standing, joined_at_ms, lease_until_ms, stakes, formulas, created_at, updated_at)
    VALUES ('search-1', 'alice', 'first', 's-1', 'waiting', ${100}, ${30_100}, 'rated',
      ${'[{"numeric": [{"path": "player/rating", "weight": 1}]}]'}, ${SESSION_STAMP}, ${SESSION_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_ratings (id, owner_id, speed, rating, rating_deviation, volatility_micros, games, casual_games, created_at, updated_at)
    VALUES ('rating-1', 'alice', 'blitz', ${1500}, ${120}, ${60000}, ${3}, ${2}, ${SESSION_STAMP}, ${SESSION_STAMP})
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

test('the Postgres session read shares visibility without mixing private hands, setups or bookmarks', async () => {
  const db = await seedMultiplayerSessionDb();
  try {
    await db.run(sql`
      INSERT INTO chess_multiplayer_hands (id, owner_id, game_id, side, hand, created_at, updated_at)
      VALUES ('hand-2', 'bob', 'game-1', 'black', 'secret', ${SESSION_STAMP}, ${SESSION_STAMP}),
        ('hand-3', 'alice', 'unseen', 'black', 'hidden', ${SESSION_STAMP}, ${SESSION_STAMP})
    `);
    const statements: string[] = [];
    const scoped = {
      dbScope: { schema: 'public' },
      query: (q: ReturnType<typeof sql>) => {
        statements.push(q.sql);
        return db.query(sql<Record<string, unknown>>`${q}`);
      },
    };
    const read = (open: string[]) =>
      readOwnedSessionTables(
        scoped,
        'alice',
        { mark: '2026-12-19T00:00:00.000Z', open, changedBehind: false },
        (value) => value
      );
    const visible = await read(['game-1', 'unseen']);
    expect(visible.searches).toMatchObject([
      { id: 'search-1', lease_until_ms: 30_100 },
    ]);
    expect(statements).toHaveLength(4);
    expect(
      statements.filter((q) => q.includes('WITH user_games'))
    ).toHaveLength(1);
    expect(visible.hands).toMatchObject([{ id: 'hand-1', hand: 'abc' }]);
    expect(visible.hands[0]).not.toHaveProperty('kind');
    expect(visible.setups).toMatchObject([
      { id: 'setup-1', setup: 'kqr', deleted_at: SESSION_STAMP },
    ]);
    expect(visible.setups[0]).not.toHaveProperty('value');
    const past = await read([]);
    expect(past.hands).toEqual([]);
    expect(past.setups).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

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
        space_id: 'first',
        search_id: 's-1',
        joined_at_ms: 100,
        lease_until_ms: 30_100,
        stakes: 'rated',
        formulas: [{ numeric: [{ path: 'player/rating', weight: 1 }] }],
      },
    ]);
    expect(tables['chess_multiplayer_ratings']).toMatchObject([
      {
        id: 'rating-1',
        owner_id: 'alice',
        speed: 'blitz',
        rating: 1500,
        casual_games: 2,
      },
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

test('only the waiting space sees a live search, but both spaces receive its tombstone', async () => {
  const db = await seedMultiplayerSessionDb();
  try {
    await db.run(sql`INSERT INTO spaces (id, host_id, host_member_id)
      VALUES ('first', 'alice', 'alice'), ('second', 'alice', 'alice')`);
    const ctx: QueryCtx = {
      env: createWaveCountingCtx().ctx.env,
      db: attachRequestReadScope({
        query: (q) => db.query(sql<Record<string, unknown>>`${q}`),
      }),
    };
    const searches = async (spaceId: string) =>
      (await multiplayerSpaceQuery.run(ctx, { spaceId }))[
        'chess_opponent_searches'
      ];
    expect(await searches('first')).toMatchObject([
      {
        id: 'search-1',
        formulas: [{ numeric: [{ path: 'player/rating', weight: 1 }] }],
      },
    ]);
    expect(await searches('second')).toEqual([]);
    await db.run(
      sql`UPDATE chess_opponent_searches SET deleted_at = ${SESSION_STAMP}, formulas = NULL WHERE id = 'search-1'`
    );
    for (const spaceId of ['first', 'second']) {
      expect(await searches(spaceId)).toMatchObject([
        { id: 'search-1', deleted_at: SESSION_STAMP, formulas: null },
      ]);
    }
  } finally {
    await db.disconnect();
  }
});

test('chessMultiplayerSession bookmark keeps only the newest settled game and opens ongoing or rematch games', async () => {
  const bookmark = multiplayerSessionQuery.bookmark;
  if (bookmark === undefined) throw new Error('expected bookmark');
  const mark = bookmark.next(
    {
      chess_multiplayer_games: [
        {
          id: 'g-old',
          outcome: 'white',
          created_at: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'g-new',
          outcome: 'black',
          created_at: '2026-12-02T00:00:00.000Z',
        },
        {
          id: 'g-live',
          outcome: 'ongoing',
          created_at: '2026-12-03T00:00:00.000Z',
        },
      ],
    },
    true
  );
  expect(mark).toBe('2026-12-01T23:59:00.000Z');

  const db = await seedMultiplayerSessionDb();
  try {
    await db.run(sql`
      INSERT INTO chess_multiplayer_games
        (id, match_id, white_id, black_id, outcome, rematch_offer_by, rematch_votes, created_at, updated_at)
      VALUES
        ('g-settled', 'm-settled', 'alice', 'bob', 'white', '', NULL, ${SESSION_STAMP}, ${SESSION_STAMP}),
        ('g-offer', 'm-offer', 'alice', 'bob', 'black', 'alice', NULL, ${SESSION_STAMP}, ${SESSION_STAMP}),
        ('g-votes', 'm-votes', 'alice', 'bob', 'draw', '', '["alice"]', ${SESSION_STAMP}, ${SESSION_STAMP}),
        ('g-live', 'm-live', 'alice', 'bob', 'ongoing', '', NULL, ${SESSION_STAMP}, ${SESSION_STAMP})
    `);
    const open = await bookmark.open(
      {
        db: attachRequestReadScope({
          query: (q) => db.query(sql<Record<string, unknown>>`${q}`),
        }),
        env: createWaveCountingCtx().ctx.env,
      },
      {}
    );
    expect(open).toContain('g-live');
    expect(open).toContain('g-offer');
    expect(open).toContain('g-votes');
    expect(open).not.toContain('g-settled');
  } finally {
    await db.disconnect();
  }
});

test.each([
  ['watcher', 'alice'],
  ['alice', 'watcher'],
  ['bob', 'watcher'],
  ['watcher', 'bob'],
])(
  'a space snapshot hides live games after %s blocks %s',
  async (one, other) => {
    const db = await seedMultiplayerSessionDb();
    try {
      await db.run(
        sql`INSERT INTO spaces(id,host_id,host_member_id) VALUES ('first','alice','alice')`
      );
      const ctx: QueryCtx = {
        env: {
          ...createWaveCountingCtx().ctx.env,
          actorId: 'watcher',
          accountId: 'watcher',
        },
        db: { query: (q) => db.query(sql<Record<string, unknown>>`${q}`) },
      };
      await db.run(sql`UPDATE chess_opponent_searches SET space_id='first'`);
      await db.run(sql`UPDATE chess_multiplayer_games SET stakes='casual'`);
      await db.run(sql`INSERT INTO spaces_users(id,space_id,user_id,joined)
        VALUES ('guest','first','watcher',${true})`);
      const admitted = () =>
        multiplayerSpaceQuery.authorize?.(ctx, { spaceId: 'first' });
      const snapshot = () =>
        multiplayerSpaceQuery.run(ctx, { spaceId: 'first' });
      expect(await admitted()).toBe(true);
      expect((await snapshot())['chess_multiplayer_games']).toHaveLength(1);
      expect((await snapshot())['chess_opponent_searches']).toHaveLength(1);
      await db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('x',${one},${other})`
      );
      expect(await admitted()).toBe(false);
      const hidden = await snapshot();
      expect(hidden['chess_multiplayer_games']).toEqual([]);
      expect(hidden['chess_multiplayer_players']).toEqual([]);
      expect(hidden['profile']).toEqual([]);
      expect(hidden['chess_opponent_searches']).toEqual([]);
    } finally {
      await db.disconnect();
    }
  }
);
