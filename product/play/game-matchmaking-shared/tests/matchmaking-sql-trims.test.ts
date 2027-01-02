import { expect, test } from 'bun:test';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingRestrictions,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { fanoutRowsForCapture } from '@platform/sync-engine-shared/select-fanout-rows';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { authExternalAccounts } from '@product/auth-shared/tables';
import { friendsBlocks } from '@product/friends-shared/tables';
import { readyOpponentPools } from '@product/game-matchmaking-search-shared/ready-opponent-pools';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { acceptGameMatch } from '@product/game-matchmaking-shared/match-handoff';
import { takeMultiplayerDeviceControlMutation } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { NEW_MULTIPLAYER_RATING } from '@product/game-matchmaking-shared/multiplayer-rating';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import {
  endSpaceSearches,
  renewOpponentSearchMutation,
} from '@product/game-matchmaking-shared/search-projection';
import {
  multiplayerTopicsByRow,
  prefetchMultiplayerTopics,
} from '@product/match-projection-shared/multiplayer-topics';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { deviceControlFixture, OLD_CONTROL } from './device-control-fixture';
import { MULTISEAT_GAMES, multiseatGame } from './multiseat-fixture';

function recordStatements(db: SqlClient) {
  const queries: string[] = [];
  const wrapped: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => db.prepare(q),
    transaction: (fn, mode) => db.transaction(fn, mode),
    query: (q) => {
      queries.push(q.sql);
      return db.query(q);
    },
    run: (q) => {
      queries.push(q.sql);
      return db.run(q);
    },
  };
  return { queries, wrapped };
}

function postgresLikeLockTx(db: SqlClient) {
  const queries: string[] = [];
  const stripForUpdate = (text: string) =>
    text.replace(/\bFOR\s+UPDATE\b/gi, '');
  const tx: SqlTx & { readonly dbScope: { readonly dialect: 'postgres' } } = {
    dbScope: { dialect: 'postgres' },
    query: <T extends Record<string, unknown>>(q: Sql<T>) => {
      queries.push(q.sql);
      const adapted = sql<T>(q.strings.map(stripForUpdate), ...q.values);
      return db.query(adapted);
    },
    run: (q) => {
      queries.push(q.sql);
      return db.run(q);
    },
  };
  return { queries, tx };
}

async function seedSearchRow(
  db: SqlClient,
  args: {
    readonly ownerId: string;
    readonly searchId: string;
    readonly spaceId: string | null;
    readonly leaseUntilMs: number;
  }
) {
  await db.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, space_id, standing, lease_until_ms)
    VALUES (${args.ownerId}, ${args.ownerId}, ${args.searchId}, ${args.spaceId}, 'waiting', ${args.leaseUntilMs})`);
}

async function runCaptured(
  db: SqlClient,
  env: MutationEnv,
  work: (tx: SqlTx) => Promise<unknown>
) {
  const { queries, wrapped } = recordStatements(db);
  const { tx, getCapture } = wrapMutationDb(wrapped, env);
  await work(tx);
  const capture = getCapture();
  const fanout = await fanoutRowsForCapture(wrapped, capture);
  return { queries, capture, fanout };
}

test('renewOpponentSearchMutation captures full search row images without fanout SELECTs', async () => {
  const f = await deviceControlFixture();
  try {
    await f.run(takeMultiplayerDeviceControlMutation, OLD_CONTROL);
    await seedSearchRow(f.db, {
      ownerId: f.env.actorId,
      searchId: 'standalone-search',
      spaceId: null,
      leaseUntilMs: CASE_NOW_MS + 30_000,
    });
    const standalone = await runCaptured(f.db, f.env, (tx) =>
      renewOpponentSearchMutation.run(
        { tx, env: f.env },
        { searchId: 'standalone-search', spaceControl: OLD_CONTROL }
      )
    );
    expect(standalone.capture.images['chess_opponent_searches']).toHaveLength(
      1
    );
    expect(standalone.fanout?.['chess_opponent_searches']).toHaveLength(1);
    expect(
      standalone.queries.filter((q) =>
        /SELECT\s+\*\s+FROM\s+chess_opponent_searches/i.test(q)
      )
    ).toEqual([]);

    await f.db.run(
      sql`UPDATE chess_opponent_searches SET space_id = 'own-space', search_id = 'space-search'`
    );
    const scoped = await runCaptured(f.db, f.env, (tx) =>
      renewOpponentSearchMutation.run(
        { tx, env: f.env },
        {
          searchId: 'space-search',
          spaceId: 'own-space',
          spaceControl: OLD_CONTROL,
        }
      )
    );
    expect(scoped.capture.images['chess_opponent_searches']).toHaveLength(1);
    expect(
      scoped.queries.filter((q) =>
        /SELECT\s+\*\s+FROM\s+chess_opponent_searches/i.test(q)
      )
    ).toEqual([]);
  } finally {
    await f.db.disconnect();
  }
});

test('endSpaceSearches and readyOpponentPools capture full search row images without fanout SELECTs', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...SPACES_TABLES,
    friendsBlocks,
    authExternalAccounts,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingRestrictions,
    matchmakingWaiting,
  ]);
  try {
    await db.run(
      sql`INSERT INTO spaces (id, host_member_id) VALUES ('s1', 'alice')`
    );
    await seedSearchRow(db, {
      ownerId: 'alice',
      searchId: 'search-a',
      spaceId: 's1',
      leaseUntilMs: CASE_NOW_MS + 30_000,
    });
    await db.run(
      sql`INSERT INTO matchmaking_owners (id, current_id, available) VALUES ('alice', 'search-a', ${true})`
    );
    await db.run(sql`INSERT INTO matchmaking_waiting
      (id, owner_id, partition_signature, group_size, joined_at, data, formulas)
      VALUES ('search-a', 'alice', '["chess.5+0","casual"]', 2, 0, '{}', '[]')`);
    const env: MutationEnv = {
      actorId: 'alice',
      deviceId: 'device-1',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(CASE_NOW_MS),
      createId: () => 'id',
    };
    const ended = await runCaptured(db, env, (tx) =>
      endSpaceSearches(tx, 's1', 'alice', CASE_NOW_MS)
    );
    expect(ended.capture.images['chess_opponent_searches']).toHaveLength(1);
    expect(
      ended.queries.filter((q) =>
        /SELECT\s+\*\s+FROM\s+chess_opponent_searches/i.test(q)
      )
    ).toEqual([]);

    await db.run(
      sql`UPDATE chess_opponent_searches SET standing = 'waiting', lease_until_ms = ${CASE_NOW_MS - 1}`
    );
    await db.run(
      sql`UPDATE matchmaking_waiting SET deleted_at = NULL, ended_at = NULL`
    );
    const expiredOwners: string[] = [];
    const swept = await runCaptured(db, env, (tx) =>
      readyOpponentPools(tx, [2], CASE_NOW_MS, expiredOwners)
    );
    expect(expiredOwners).toEqual(['alice']);
    expect(swept.capture.images['chess_opponent_searches']).toHaveLength(1);
    expect(
      swept.queries.filter((q) =>
        /SELECT\s+\*\s+FROM\s+chess_opponent_searches/i.test(q)
      )
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('readManyForUpdate locks existing ratings in one SELECT and inserts only missing or soft-deleted rows', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const repo = new MultiplayerRatingRepository(db);
    await repo.write(
      'alice',
      'blitz',
      { ...NEW_MULTIPLAYER_RATING, rating: 1620, games: 4 },
      1_000
    );
    await repo.write(
      'bob',
      'blitz',
      { ...NEW_MULTIPLAYER_RATING, rating: 1480, games: 2 },
      1_000
    );
    const both = postgresLikeLockTx(db);
    const existing = await new MultiplayerRatingRepository(
      both.tx
    ).readManyForUpdate(['alice', 'bob'], 'blitz', 2_000);
    expect(both.queries).toHaveLength(1);
    expect(both.queries[0]).toMatch(/FOR\s+UPDATE/i);
    expect(existing.get('alice')?.rating).toBe(1620);
    expect(existing.get('bob')?.rating).toBe(1480);

    const partial = postgresLikeLockTx(db);
    const mixed = await new MultiplayerRatingRepository(
      partial.tx
    ).readManyForUpdate(['alice', 'carol'], 'blitz', 3_000);
    expect(
      partial.queries.filter((q) =>
        /INSERT INTO chess_multiplayer_ratings/i.test(q)
      )
    ).toHaveLength(1);
    expect(mixed.get('alice')?.rating).toBe(1620);
    expect(mixed.get('carol')).toEqual(NEW_MULTIPLAYER_RATING);

    await db.run(
      sql`UPDATE chess_multiplayer_ratings SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE owner_id = 'bob'`
    );
    const deleted = postgresLikeLockTx(db);
    const revivedRepo = new MultiplayerRatingRepository(deleted.tx);
    const afterDelete = await revivedRepo.readManyForUpdate(
      ['alice', 'bob'],
      'blitz',
      4_000
    );
    expect(afterDelete.get('bob')).toEqual(NEW_MULTIPLAYER_RATING);
    await revivedRepo.writeMany(
      [
        {
          ownerId: 'bob',
          speed: 'blitz',
          rating: { ...NEW_MULTIPLAYER_RATING, rating: 1510, games: 1 },
        },
      ],
      4_000
    );
    const [bob] = await db.query(
      sql<{ rating: number; deleted_at: string | null }>`
        SELECT rating, deleted_at FROM chess_multiplayer_ratings WHERE owner_id = 'bob'`
    );
    expect(bob).toEqual({ rating: 1510, deleted_at: null });
  } finally {
    await db.disconnect();
  }
});

async function countSpacesLookups(
  queries: readonly string[],
  tx: SqlTx,
  owners: readonly string[]
) {
  const count = () =>
    queries.filter((q) => /SELECT id,host_member_id FROM spaces/i.test(q))
      .length;
  const before = count();
  const topics = await multiplayerTopicsByRow([owners], tx);
  expect(topics[0]).toContain('room:alice-space');
  expect(count()).toBe(before);
}

test('acceptGameMatch and finished save prefetch hosted-space topics on the scoped cache', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...SPACES_TABLES,
    friendsBlocks,
    authExternalAccounts,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingRestrictions,
    matchmakingWaiting,
  ]);
  try {
    await reconcileOutbox(db);
    await db.run(
      sql`INSERT INTO spaces (id, host_member_id) VALUES ('alice-space', 'alice')`
    );
    const owners = ['alice', 'bob', 'carol', 'dave'];
    const createRec = recordStatements(db);
    const createTx = withScopedRequestCache(createRec.wrapped);
    await acceptGameMatch(
      createTx,
      {
        matchId: 'prefetched-match',
        participants: owners.map((ownerId) => ({
          id: ownerId,
          ownerId,
          joinedAtMs: CASE_NOW_MS,
          data: { 'chess/time-control': 'four-seat-reference/5+0' },
          metadata: null,
        })),
      },
      { nowMs: CASE_NOW_MS, tieBreak: () => true, createId: () => 'evt-1' },
      MULTISEAT_GAMES
    );
    await countSpacesLookups(createRec.queries, createTx, owners);

    const endRec = recordStatements(db);
    const endTx = withScopedRequestCache(endRec.wrapped);
    const game = multiseatGame({
      id: 'ended-match',
      white_id: 'alice',
      black_id: 'bob',
      red_id: 'carol',
      blue_id: 'dave',
      turn: 'alice',
      clock_at_ms: CASE_NOW_MS,
    });
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, red_id, blue_id, fen, pgn, revision, turn, outcome, time_control, white_ms, black_ms, red_ms, blue_ms, clock_at_ms, created_at, updated_at)
      VALUES (${game.id}, ${game.white_id}, ${game.black_id}, ${game.red_id}, ${game.blue_id}, ${game.fen}, ${game.pgn},
        ${game.revision}, ${game.turn}, 'ongoing', ${game.time_control}, ${game.white_ms}, ${game.black_ms}, ${game.red_ms}, ${game.blue_ms}, ${game.clock_at_ms}, '2026-01-01', '2026-01-01')`);
    await new MultiplayerGameRepository(endTx).save(
      game,
      {
        ...game,
        revision: 1,
        turn: '',
        outcome: 'white',
        reason: 'resignation',
      },
      CASE_NOW_MS + 1_000,
      {
        server: true,
        decidedInRoom: true,
        publish: { createId: () => 'evt-2' },
      }
    );
    await countSpacesLookups(endRec.queries, endTx, owners);
  } finally {
    await db.disconnect();
  }
});

test('prefetchMultiplayerTopics skips querying when no request read scope is attached', async () => {
  const statements: string[] = [];
  const unscoped: SqlTx = {
    query: async (q) => {
      statements.push(q.sql);
      return [];
    },
    run: async (q) => {
      statements.push(q.sql);
      return { changes: 0, lastInsertRowid: 0 };
    },
  };
  const rows = await prefetchMultiplayerTopics(unscoped, ['alice', 'bob']);
  expect(rows).toEqual([]);
  expect(statements).toEqual([]);
});
