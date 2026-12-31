import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { PROFILE_MATCH_QUERIES } from '@product/game-matchmaking-shared/profile-match-queries';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { uniqueTables } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

function game(id: string): GameRules {
  return {
    id,
    recognizes: (position) => position === id,
    initial: () => id,
    play: () => null,
    replay: () => '',
    legal: () => [],
    canWin: () => false,
    moves: () => [],
  };
}
const rules = createTurnGames([
  {
    rules: game('race'),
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
      puzzles: {
        namespace: '',
        marks: () => null,
        isCell: () => false,
        content: { validate: () => ({ ok: true }) },
      },
    },
  },
  {
    rules: game('tiles'),
    capabilities: {
      matchmaking: {
        namespace: 'tiles/',
        notice: { side: () => '', ending: () => undefined },
      },
      history: { record: () => '' },
    },
  },
]);

async function openBoard() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(
      uniqueTables([
        ...BILLING_TABLES,
        ...FRIENDS_TABLES,
        ...PROFILE_TABLES,
        ...MULTIPLAYER_TABLES,
        ...PUZZLE_TABLES,
      ])
    )
  );
  const statements: Sql<unknown>[] = [];
  const ask = (params: unknown, actorId = 'me') => {
    statements.length = 0;
    return runQuery(
      {
        db: {
          query(statement) {
            statements.push(statement);
            return db.query(statement);
          },
        },
        registry: queryRegistry(PROFILE_MATCH_QUERIES),
        runners: resultRunnerRegistry(profileMatchRunners(rules)),
        auth: {
          actorId,
          accountId: actorId,
          deviceId: 'device',
          isAnon: false,
          now: () => new Date(0),
        },
        nextCheckpoint: () => '1',
      },
      { name: 'ratingLeaderboard', params }
    );
  };
  return { db, ask, statements, [Symbol.asyncDispose]: () => db.disconnect() };
}
const friends = { pool: 'blitz', audience: 'friends' };
const everyone = { ...friends, audience: 'everyone' };

test('friends first, shared places, private stats and both block directions before ranking', async () => {
  await using board = await openBoard();
  const { db, ask } = board;
  await db.run(sql`INSERT INTO chess_multiplayer_ratings (id,owner_id,speed,rating,games) VALUES
 ('a','a','blitz',1800,12),('z','z','blitz',1800,13),('me','me','blitz',1600,12),
 ('b','b','blitz',2001,20),('c','c','blitz',2002,20),('d','d','blitz',2003,20),
 ('e','e','blitz',2004,20),('f','f','blitz',2005,11),('g','g','blitz',2006,12),('bot','bot','blitz',3000,55)`);
  await db.run(
    sql`INSERT INTO profile (id,username) SELECT owner_id,owner_id FROM chess_multiplayer_ratings`
  );
  await db.run(sql`UPDATE profile SET account_kind='synthetic' WHERE id='bot'`);
  await db.run(sql`INSERT INTO friends_friendships (id,user_low,user_high) VALUES
 ('a','a','me'),('z','me','z'),('b','b','me'),('c','c','me'),('d','d','me')`);
  await db.run(
    sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('b','me','b'),('c','c','me')`
  );
  await db.run(sql`INSERT INTO profile_privacy_settings(id,owner_id,stats_visibility,account_private) VALUES
 ('z','z','friends',false),('d','d','nobody',false),('e','e','everyone',true)`);
  expect(await ask(friends)).toMatchObject({
    status: 'ok',
    result: {
      value: {
        entries: [
          { name: 'a', rank: 1, rating: 1800 },
          { name: 'z', rank: 1, rating: 1800 },
          { mine: true, rank: 3, rating: 1600 },
        ],
        self: { rank: 3, rating: 1600 },
      },
    },
  });
  expect(await ask(everyone)).toMatchObject({
    status: 'ok',
    result: {
      value: {
        entries: [
          { name: 'g', rank: 1 },
          { name: 'a', rank: 2 },
          { mine: true, rank: 3 },
        ],
        self: { rank: 3 },
      },
    },
  });
  expect(await ask(everyone, 'z')).toMatchObject({
    result: { value: { self: { rank: null, rating: 1800, hidden: true } } },
  });
  await db.run(
    sql`UPDATE profile_privacy_settings SET stats_visibility='nobody' WHERE owner_id='z'`
  );
  await db.run(
    sql`UPDATE friends_friendships SET deleted_at='2026-01-01' WHERE id='a'`
  );
  expect(await ask(friends)).toMatchObject({
    result: { value: { entries: [{ mine: true, rank: 1 }] } },
  });
});

test('hostile payloads, casual counters, copied results and other speeds cannot promote a player', async () => {
  await using board = await openBoard();
  const { db, ask } = board;
  await db.run(sql`INSERT INTO profile(id,username) VALUES ('me','Me')`);
  await db.run(sql`INSERT INTO chess_multiplayer_ratings(id,owner_id,speed,rating,games,casual_games) VALUES
 ('fast','me','blitz',1999,11,500),('slow','me','rapid',2050,12,0),('tiles','me','tiles:game',1450,12,0)`);
  await db.run(sql`INSERT INTO chess_multiplayer_games(id,white_id,white_rating,white_rating_diff,outcome,stakes) VALUES
 ('import','me','3200',1000,'white','rated'),('casual','me','3200',1000,'white','casual')`);
  for (const forged of [
    { rating: 3200, games: 99 },
    { userId: 'victim' },
    { rank: 1 },
    { pool: 'unknown:rapid' },
  ]) {
    expect(await ask({ ...everyone, ...forged })).toEqual({ status: 'denied' });
  }
  expect(await ask(everyone)).toMatchObject({
    result: {
      value: { entries: [], self: { games: 11, rating: null, rank: null } },
    },
  });
  expect(await ask({ ...friends, pool: 'tiles:game' })).toMatchObject({
    result: { value: { self: { rank: 1, rating: 1450 } } },
  });
  expect(await ask({ ...friends, pool: 'rapid' })).toMatchObject({
    result: { value: { self: { rank: 1, rating: 2050 } } },
  });
});

test('puzzle placements require settled deviation and the selected namespace', async () => {
  await using board = await openBoard();
  const { db, ask } = board;
  await db.run(
    sql`INSERT INTO profile(id,username) VALUES ('me','Me'),('x','X'),('missing','Missing')`
  );
  await db.run(sql`INSERT INTO chess_puzzle_profiles(id,owner_id,rating,rating_deviation) VALUES
 ('me','me',1750,110),('x','x',1650,109),('other/x','x',2300,70),('missing','missing',1900,NULL)`);
  expect(await ask({ ...everyone, pool: 'puzzles:' })).toMatchObject({
    result: {
      value: {
        entries: [{ name: 'X', rank: 1, rating: 1650 }],
        self: { rating: null, rank: null },
      },
    },
  });
});

test('casual games cannot push rated players out of the public leaderboard', async () => {
  await using board = await openBoard();
  const { db, ask } = board;
  await db.run(
    sql`INSERT INTO profile(id,username) VALUES ('me','Me'),('a','Alice')`
  );
  await db.run(sql`INSERT INTO chess_multiplayer_ratings(id,owner_id,speed,rating,games) VALUES
 ('a','a','blitz',1400,12),('me','me','blitz',1300,12)`);
  const before = await ask(everyone);
  expect(before).toMatchObject({
    result: { value: { limited: false, self: { rank: 2 } } },
  });
  const newcomers = Array.from({ length: 256 }, (_, i) => `guest-${i}`);
  await db.transaction((tx) =>
    new MultiplayerRatingRepository(tx).countCasualMany(newcomers, 'blitz', 0)
  );
  expect(await ask(everyone)).toEqual(before);
});

test('the viewer keeps an exact place below 25 when all higher ratings are known', async () => {
  await using board = await openBoard();
  const { db, ask } = board;
  await db.run(sql`INSERT INTO chess_multiplayer_ratings(id,owner_id,speed,rating,games)
 WITH RECURSIVE players(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM players WHERE n<30)
 SELECT 'p'||n,'p'||n,'blitz',1800-n,12 FROM players`);
  await db.run(
    sql`INSERT INTO profile(id,username) SELECT id,id FROM chess_multiplayer_ratings`
  );
  await db.run(
    sql`INSERT INTO profile_privacy_settings(id,owner_id,profile_visibility) VALUES ('p2','p2','nobody')`
  );
  const response = await ask(everyone, 'p30');
  expect(response).toMatchObject({
    status: 'ok',
    result: { value: { limited: false, self: { rank: 29, rating: 1770 } } },
  });
});

async function expectBoundedPlan(
  db: Awaited<ReturnType<typeof openBoard>>['db'],
  reads: readonly Sql<unknown>[],
  pool: string,
  audience: string
) {
  for (const read of reads) {
    const plan = (
      await db.query(sql<{ detail: string }>`EXPLAIN QUERY PLAN ${read}`)
    )
      .map((row) => row.detail)
      .join('\n');
    expect(plan).not.toMatch(
      /SCAN (?:chess_|profile|friends_|r\b|p\b|ps\b|by_me|by_them)/
    );
    if (audience === 'everyone')
      expect(plan).toContain(
        pool === 'blitz'
          ? 'SEARCH chess_multiplayer_ratings'
          : 'SEARCH chess_puzzle_profiles'
      );
    expect(plan).not.toContain('USE TEMP B-TREE FOR ORDER BY');
    expect(
      (await db.query(sql<Record<string, unknown>>`${read}`)).length
    ).toBeLessThanOrEqual(audience === 'friends' ? 201 : 257);
  }
}

test('50,000 players, one bounded indexed board statement at either scope, including the viewer below the cut', async () => {
  await using board = await openBoard();
  const { db, ask, statements } = board;
  await db.run(sql`INSERT INTO profile(id,username)
 WITH RECURSIVE players(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM players WHERE n<50000) SELECT 'p'||n,'Name'||n FROM players`);
  await db.run(sql`INSERT INTO chess_multiplayer_ratings(id,owner_id,speed,rating,games)
 SELECT id,id,'blitz',1200+length(id)*100,15 FROM profile`);
  await db.run(sql`INSERT INTO chess_puzzle_profiles(id,owner_id,rating,rating_deviation)
 SELECT id,id,rating,95 FROM chess_multiplayer_ratings`);
  await db.run(
    sql`INSERT INTO friends_friendships(id,user_low,user_high) SELECT id,'p1',id FROM profile WHERE id<>'p1'`
  );
  await db.run(sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id)
 SELECT id,'q'||id,id FROM profile`);
  await db.run(sql`INSERT INTO profile_privacy_settings(id,owner_id,stats_visibility)
 SELECT id,id,'everyone' FROM profile`);
  for (const pool of ['blitz', 'puzzles:']) {
    for (const audience of ['friends', 'everyone']) {
      const response = await ask({ pool, audience }, 'p1');
      expect(response).toMatchObject({
        status: 'ok',
        result: {
          value: {
            self: {
              rating: 1400,
              rank: audience === 'friends' ? expect.any(Number) : null,
            },
            limited: true,
            entries: expect.arrayContaining([
              expect.objectContaining({ rank: 1 }),
            ]),
          },
        },
      });
      expect(statements).toHaveLength(3);
      const reads = statements.filter((s) => s.sql.includes('friends_blocks'));
      expect(reads).toHaveLength(1);
      await expectBoundedPlan(db, reads, pool, audience);
    }
  }
});
