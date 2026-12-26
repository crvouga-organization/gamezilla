import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { ConcurrentDriver } from '@platform/sql-client-harness/open-concurrent-postgres';
import { openConcurrentPostgres } from '@platform/sql-client-harness/open-concurrent-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { puzzleMovesAfterOpponentSetup } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';
import { uniqueTables } from '@product/permissions-shared/world';

const AT = '2026-10-01T12:00:00.000Z';
const SOLVED_LINE = 'e2e4 e7e5';

async function seedSolvedLine(db: SqlClient, puzzleId: string): Promise<void> {
  await db.run(sql`
    INSERT INTO chess_puzzles (
      id, fen, moves, rating, rating_deviation, position_key,
      created_at, updated_at
    ) VALUES (
      ${puzzleId}, ${'8/8/8/8/8/8/8/8 w - - 0 1'}, ${SOLVED_LINE},
      ${1500}, ${80}, ${puzzleId}, ${AT}, ${AT}
    )
    ON CONFLICT (id) DO NOTHING
  `);
  const moves = puzzleMovesAfterOpponentSetup(SOLVED_LINE);
  for (let index = 0; index < moves.length; index += 1) {
    const uci = moves[index];
    if (uci === undefined) continue;
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (
        id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
        "at", activity_order, created_at, updated_at
      ) VALUES (
        ${`alice|${puzzleId}|moved|${String(index)}`}, ${'alice'},
        ${puzzleId}, ${1500}, ${'moved'}, ${index * 2 + 1}, ${uci},
        ${AT}, ${index + 1}, ${AT}, ${AT}
      )
      ON CONFLICT (id) DO NOTHING
    `);
  }
}

function overlapProfileReads(db: SqlClient): SqlClient {
  let reads = 0;
  let release: () => void = () => undefined;
  const bothRead = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (q) => db.query(q),
    run: (q) => db.run(q),
    prepare: (q) => db.prepare(q),
    transaction: (body) =>
      db.transaction((tx) =>
        body({
          connect: () => tx.connect(),
          disconnect: () => Promise.resolve(),
          prepare: (q) => tx.prepare(q),
          run: (q) => tx.run(q),
          transaction: (nested) => nested(tx),
          query: async (q) => {
            const rows = await tx.query(q);
            if (
              reads < 2 &&
              /SELECT rating, rating_deviation, volatility_micros/.test(q.sql)
            ) {
              reads++;
              if (reads === 2) release();
              await bothRead;
            }
            return rows;
          },
        })
      ),
  };
}

type ConcurrentPostgres = Awaited<ReturnType<typeof openConcurrentPostgres>>;

async function reconcileSchemas({
  admin,
  dbScope,
}: ConcurrentPostgres): Promise<void> {
  await reconcilePostgresSchema(admin, syncEngineServerSchema, dbScope);
  await reconcilePostgresSchema(
    admin,
    registerTables(
      uniqueTables([...BILLING_TABLES, ...GAME_PUZZLE_SUB.tables])
    ),
    dbScope
  );
}

async function seedProfile(db: SqlClient, profileId: string): Promise<void> {
  await db.run(sql`
    INSERT INTO chess_puzzle_profiles (id, owner_id, rating, rating_deviation,
      volatility_micros, created_at, updated_at, deleted_at)
    VALUES (${profileId}, ${'alice'}, ${1500}, ${350}, ${60000}, ${AT}, ${AT}, ${null})
  `);
}

async function openSyncApp(overlap: SqlClient) {
  let id = 0;
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => overlap,
    queries: {},
    mutations: mutationRegistry([...(await GAME_PUZZLE_SUB.mutations())]),
    now: () => Date.parse(AT),
    createId: () => `server-${++id}`,
  });
}

function ratingBody(puzzle: string): string {
  return JSON.stringify({
    mutations: [
      {
        id: `finish-${puzzle}`,
        name: 'ratePuzzleAttempt',
        clientId: `device-${puzzle}`,
        seq: 1,
        createdAt: AT,
        originTraceparent: null,
        args: JSON.stringify({
          ownerId: 'alice',
          attemptKey: `attempt-${puzzle}`,
          solveIdx: 1,
          puzzleId: puzzle,
          puzzleRating: 1500,
          puzzleRatingDeviation: 80,
          outcome: 'solved',
          scorePermille: 1000,
        }),
      },
    ],
  });
}

export async function openConcurrentHost(
  driver: ConcurrentDriver,
  profileId: string
) {
  const postgres = await openConcurrentPostgres(driver);
  try {
    await reconcileSchemas(postgres);
    await seedProfile(postgres.db, profileId);
    const overlap = overlapProfileReads(postgres.db);
    const app = await openSyncApp(overlap);
    const send = async (puzzle: string) => {
      await seedSolvedLine(postgres.db, puzzle);
      return app.request('http://test/mutations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        },
        body: ratingBody(puzzle),
      });
    };
    return {
      db: postgres.db,
      send,
      async [Symbol.asyncDispose]() {
        await postgres[Symbol.asyncDispose]();
      },
    };
  } catch (error) {
    await postgres[Symbol.asyncDispose]();
    throw error;
  }
}
