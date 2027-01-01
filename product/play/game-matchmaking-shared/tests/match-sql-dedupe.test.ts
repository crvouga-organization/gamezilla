import { expect, test } from 'bun:test';
import { asKeywordRecord } from '@platform/keyword-shared/keyword';
import {
  lockPartition,
  lockPartitionForBegin,
} from '@platform/matchmaking-sql-shared/partition-lock';
import {
  isJoinResult,
  readReceipt,
  writeReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import { SearchCommands } from '@platform/matchmaking-sql-shared/search-commands';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { replayOpponentSearchReceipt } from '@product/game-matchmaking-search-shared/opponent-search-receipt';
import {
  OPPONENT_POOL_KEY,
  OPPONENT_RATING_KEY,
  OPPONENT_SEARCH_FORMULAS,
  OPPONENT_SEARCH_SCHEMA,
} from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
} from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { billing } from './find-local-fixture';
import { MULTISEAT_GAMES } from './multiseat-fixture';

function recordedScopedTx(base: SqlTx) {
  const statements: string[] = [];
  const wrapped: SqlTx = {
    query: (q) => {
      statements.push(q.sql.replace(/\s+/g, ' ').trim());
      return base.query(q);
    },
    run: (q) => {
      statements.push(q.sql.replace(/\s+/g, ' ').trim());
      return base.run(q);
    },
  };
  return {
    tx: attachRequestReadScope(propagateRequestMeta(base, wrapped)),
    statements,
  };
}

function openSearchDb() {
  return openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...SPACES_TABLES,
    ...PROFILE_TABLES,
    billing,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
}

async function seedOngoingSearchFixture(
  db: Awaited<ReturnType<typeof openSearchDb>>
) {
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor('account without a subscription', CASE_NOW_MS),
    turnGames: MULTISEAT_GAMES,
  };
  await db.run(
    sql`INSERT INTO spaces (id, host_id, host_member_id) VALUES ('space', ${env.actorId}, ${env.actorId})`
  );
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, red_id, blue_id, fen, pgn, revision, turn, outcome, reason, time_control, rematch_votes, created_at)
    VALUES ('live-1', ${env.actorId}, 'opponent', 'carol', 'dave', 'four-seat-reference:0', '', 0, ${env.actorId}, 'ongoing', NULL, 'four-seat-reference/5+0', '["x"]', ${new Date(CASE_NOW_MS).toISOString()})`);
  await db.run(sql`INSERT INTO chess_multiplayer_players
    (id, owner_id, game_id) VALUES ('seat-1', ${env.actorId}, 'live-1')`);
  await db.run(sql`INSERT INTO matchmaking_owners
    (id, current_id, available) VALUES (${env.actorId}, NULL, ${true}), ('opponent', NULL, ${true}), ('carol', NULL, ${true}), ('dave', NULL, ${true})`);
  return env;
}

function endedRoomService(actorId: string): RoomServicePort {
  const endedRoomGame: MatchRoomGame = {
    id: 'live-1',
    white_id: actorId,
    black_id: 'opponent',
    red_id: 'carol',
    blue_id: 'dave',
    fen: 'four-seat-reference:1',
    pgn: '1',
    revision: 1,
    turn: '',
    outcome: 'white',
    reason: 'resignation',
    time_control: 'four-seat-reference/5+0',
    paused_at_ms: null,
  };
  return {
    read: async () => ({ [MATCH_GAME_KEY]: endedRoomGame }),
    send: async () => ({
      ok: true,
      state: { [MATCH_GAME_KEY]: endedRoomGame },
    }),
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

test('readReceipt memoizes per scope, isolates keys, rejects kind reuse with CHESS_REQUEST_REUSED, and invalidates on writeReceipt', async () => {
  const db = await openSearchDb();
  try {
    const env = {
      ...mutationEnvFor('account without a subscription', CASE_NOW_MS),
      serverNow: () => new Date(CASE_NOW_MS),
      turnGames: MULTISEAT_GAMES,
      rooms: endedRoomService('placeholder'),
    };
    const { tx, statements } = recordedScopedTx(db);
    const ctx = { tx, env };
    const receiptQueries = () =>
      statements.filter((s) => s.includes('FROM matchmaking_requests')).length;

    expect(await replayOpponentSearchReceipt(ctx, 'req-1', 'begin')).toBe(
      false
    );
    expect(
      await readReceipt(
        tx,
        { ownerId: env.actorId, requestId: 'req-1' },
        'begin',
        isJoinResult
      )
    ).toBeUndefined();
    expect(receiptQueries()).toBe(1);

    await writeReceipt(tx, {
      input: { ownerId: env.actorId, requestId: 'req-1' },
      kind: 'begin',
      result: { participantId: 'p-1', outcome: 'started' },
      iso: new Date(CASE_NOW_MS).toISOString(),
    });
    expect(await replayOpponentSearchReceipt(ctx, 'req-1', 'begin')).toBe(true);
    expect(receiptQueries()).toBe(2);

    await expect(
      replayOpponentSearchReceipt(ctx, 'req-1', 'stop')
    ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
    expect(receiptQueries()).toBe(2);
    expect(await replayOpponentSearchReceipt(ctx, 'req-2', 'begin')).toBe(
      false
    );
    expect(
      await replayOpponentSearchReceipt(
        { tx, env: { ...env, actorId: 'other-actor' } },
        'req-1',
        'begin'
      )
    ).toBe(false);
    expect(receiptQueries()).toBe(4);
  } finally {
    await db.disconnect();
  }
});

function recordingPgTx(
  db: SqlTx,
  statements: string[],
  concurrentCreator = false
): SqlTx & { dbScope: { schema: string } } {
  return {
    dbScope: { schema: 'public' },
    query: async <T extends Record<string, unknown>>(
      q: Sql<T>
    ): Promise<T[]> => {
      const text = q.sql.replace(/\s+/g, ' ').trim();
      statements.push(text);
      if (text.includes('FOR UPDATE')) {
        if (concurrentCreator && text.includes('RETURNING accepted_count'))
          return [];
        return db.query(
          sql<T>`SELECT id, accepted_count FROM matchmaking_active_partitions WHERE id = ${q.values[0]}`
        );
      }
      return db.query(q);
    },
    run: (q) => {
      statements.push(q.sql.replace(/\s+/g, ' ').trim());
      return db.run(q);
    },
  };
}

function recordingSqliteTx(db: SqlTx, statements: string[]): SqlTx {
  return {
    query: (q) => {
      statements.push(q.sql.replace(/\s+/g, ' ').trim());
      return db.query(q);
    },
    run: (q) => {
      statements.push(q.sql.replace(/\s+/g, ' ').trim());
      return db.run(q);
    },
  };
}

test('lockPartition uses zero-write FOR UPDATE on Postgres dbScope and ON CONFLICT DO NOTHING on SQLite', async () => {
  const db = await openSearchDb();
  try {
    const pgStatements: string[] = [];
    const pgTx = recordingPgTx(db, pgStatements);
    await lockPartition(pgTx, {
      signature: 'sig-1',
      groupSize: 2,
      nowMs: CASE_NOW_MS,
    });
    expect(pgStatements.filter((s) => s.includes('FOR UPDATE'))).toHaveLength(
      2
    );
    expect(
      pgStatements.filter((s) => s.includes('ON CONFLICT (id) DO NOTHING'))
    ).toHaveLength(1);

    pgStatements.length = 0;
    await lockPartition(pgTx, {
      signature: 'sig-1',
      groupSize: 2,
      nowMs: CASE_NOW_MS + 1000,
    });
    expect(pgStatements.filter((s) => s.includes('FOR UPDATE'))).toHaveLength(
      1
    );
    expect(pgStatements.filter((s) => s.includes('INSERT'))).toHaveLength(0);

    const sqliteStatements: string[] = [];
    await lockPartition(recordingSqliteTx(db, sqliteStatements), {
      signature: 'sig-1',
      groupSize: 2,
      nowMs: CASE_NOW_MS + 2000,
    });
    expect(sqliteStatements[0]).toContain('ON CONFLICT (id) DO NOTHING');
    expect(sqliteStatements[0]).not.toContain('DO UPDATE');
  } finally {
    await db.disconnect();
  }
});

test('begin locks or creates in one statement and re-locks an invisible concurrent creator', async () => {
  const db = await openSearchDb();
  try {
    const args = { signature: 'pool', groupSize: 2, nowMs: CASE_NOW_MS };
    await lockPartition(db, args);
    await db.run(
      sql`UPDATE matchmaking_active_partitions SET accepted_count = 41`
    );
    const statements: string[] = [];
    const tx = recordingPgTx(db, statements);
    expect(await lockPartitionForBegin(tx, args)).toBe(41);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain('FOR UPDATE');
    expect(statements[0]).toContain(
      'WHERE NOT EXISTS (SELECT 1 FROM existing)'
    );
    expect(statements[0]).toContain(
      'ON CONFLICT (id) DO NOTHING RETURNING accepted_count'
    );
    statements.length = 0;
    const raced = recordingPgTx(db, statements, true);
    expect(await lockPartitionForBegin(raced, args)).toBe(41);
    expect(statements).toHaveLength(2);
    expect(statements[1]).toContain('FOR UPDATE');
    expect(statements[1]).not.toContain('INSERT');
    await expect(
      lockPartitionForBegin(raced, { ...args, signature: 'gone' })
    ).rejects.toThrow();
  } finally {
    await db.disconnect();
  }
});

test('SearchCommands.begin keeps accepted_order strictly monotonic and replays receipt with 1 SQL read', async () => {
  const db = await openSearchDb();
  try {
    const join = (tx: SqlTx, ownerId: string, requestId: string) =>
      new SearchCommands(tx, {
        now: () => CASE_NOW_MS,
        schema: OPPONENT_SEARCH_SCHEMA,
      }).begin({
        ownerId,
        requestId,
        data: asKeywordRecord(
          { [OPPONENT_POOL_KEY]: 'p', [OPPONENT_RATING_KEY]: 1500 },
          'test search'
        ),
        formulas: OPPONENT_SEARCH_FORMULAS,
        groupSize: 2,
      });

    await join(db, 'alice', 'r1');
    await join(db, 'bob', 'r2');
    await join(db, 'carol', 'r3');
    const rows = await db.query(
      sql<{
        owner_id: string;
        accepted_order: number;
      }>`SELECT owner_id, accepted_order FROM matchmaking_waiting ORDER BY accepted_order ASC`
    );
    expect(rows).toEqual([
      { owner_id: 'alice', accepted_order: 1 },
      { owner_id: 'bob', accepted_order: 2 },
      { owner_id: 'carol', accepted_order: 3 },
    ]);

    const { tx, statements } = recordedScopedTx(db);
    expect((await join(tx, 'alice', 'r1')).outcome).toBe('started');
    expect(
      statements.filter((s) => s.includes('FROM matchmaking_requests'))
    ).toHaveLength(1);
    const afterReplay = await db.query(sql<{ accepted_count: number }>`
      SELECT accepted_count FROM matchmaking_active_partitions`);
    expect(afterReplay[0]?.accepted_count).toBe(3);
  } finally {
    await db.disconnect();
  }
});

test('opponent search folds game-gate read into one scan and refuses a busy player before queue admission', async () => {
  const db = await openSearchDb();
  try {
    const env = await seedOngoingSearchFixture(db);
    const busy = recordedScopedTx(db);
    await expect(
      findOpponentMutation.run(
        { tx: busy.tx, env },
        {
          spaceId: 'space',
          requestId: 'busy-req',
          timeControl: 'four-seat-reference/5+0',
        }
      )
    ).rejects.toMatchObject({ code: 'limit_reached' });
    expect(
      busy.statements.filter((s) => s.includes('FROM chess_multiplayer_games'))
    ).toHaveLength(1);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM matchmaking_waiting`)
    ).toHaveLength(0);
  } finally {
    await db.disconnect();
  }
});

test('opponent search reconciles ended room before admitting and clears rematch_votes', async () => {
  const db = await openSearchDb();
  try {
    const env = await seedOngoingSearchFixture(db);
    const run = recordedScopedTx(db);
    await findOpponentMutation.run(
      { tx: run.tx, env: { ...env, rooms: endedRoomService(env.actorId) } },
      {
        spaceId: 'space',
        requestId: 'after-reconcile',
        timeControl: 'four-seat-reference/5+0',
      }
    );
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`
      )
    ).toHaveLength(1);
    expect(
      run.statements.filter((s) => s.includes('FROM matchmaking_requests'))
    ).toHaveLength(1);
    const updated = await db.query(
      sql<{
        outcome: string;
        rematch_votes: string | null;
      }>`SELECT outcome, rematch_votes FROM chess_multiplayer_games WHERE id = 'live-1'`
    );
    expect(updated[0]).toEqual({ outcome: 'white', rematch_votes: null });
    expect(
      await db.query(sql<{ id: string }>`
        SELECT id FROM outbox_events WHERE type = ${MultiplayerGameChanged.type}`)
    ).not.toHaveLength(0);
  } finally {
    await db.disconnect();
  }
});

test('opponent search filters finished games from today in one scan before admitting', async () => {
  const db = await openSearchDb();
  try {
    await reconcileOutbox(db);
    const env = {
      ...mutationEnvFor('account without a subscription', CASE_NOW_MS),
      turnGames: MULTISEAT_GAMES,
    };
    await db.run(
      sql`INSERT INTO spaces (id, host_id, host_member_id) VALUES ('space', ${env.actorId}, ${env.actorId})`
    );
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, created_at)
      VALUES ('done-today', ${env.actorId}, 'opponent', 'four-seat-reference:1', '1', 1, '', 'white', 'resignation', ${new Date(CASE_NOW_MS).toISOString()})`);
    const run = recordedScopedTx(db);
    await findOpponentMutation.run(
      { tx: run.tx, env },
      {
        spaceId: 'space',
        requestId: 'after-done-today',
        timeControl: 'four-seat-reference/5+0',
      }
    );
    expect(
      run.statements.filter((s) => s.includes('FROM chess_multiplayer_games'))
    ).toHaveLength(1);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`
      )
    ).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});
