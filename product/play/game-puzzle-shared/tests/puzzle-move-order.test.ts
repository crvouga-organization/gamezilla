import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import {
  puzzleMovesAfterOpponentSetup,
  ratePuzzleAttemptMutation,
} from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { uniqueTables } from '@product/permissions-shared/world';

const OWNER = 'user_1';
const PUZZLE = 'puzzle-1';
const LINE = 'e2e4 e7e5';
const STAMP = '2024-01-01T00:00:00.000Z';
const TABLES = registerTables(
  uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES])
);

function presentCatalogueBigints(row: Record<string, unknown>): void {
  const rating = row['rating'];
  const deviation = row['rating_deviation'];
  if (typeof rating === 'number') row['rating'] = BigInt(rating);
  if (typeof deviation === 'number')
    row['rating_deviation'] = BigInt(deviation);
}

function withBigintCatalogue(db: SqlClient): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    run: (query) => db.run(query),
    transaction: (fn, mode) => db.transaction(fn, mode),
    query: async (query) => {
      const rows = await db.query(query);
      if (!query.sql.includes('FROM chess_puzzles')) return rows;
      for (const row of rows) presentCatalogueBigints(row);
      return rows;
    },
  };
}

async function seed(db: SqlClient): Promise<void> {
  const [uci] = puzzleMovesAfterOpponentSetup(LINE);
  if (uci === undefined) throw new Error('player move missing');
  await db.run(sql`
    INSERT INTO chess_puzzles (
      id, fen, moves, rating, rating_deviation, popularity, nb_plays,
      themes, opening_tags, position_key, created_at, updated_at
    ) VALUES (
      ${PUZZLE}, ${'8/8/8/8/8/8/8/8 w - - 0 1'}, ${LINE},
      ${1500}, ${80}, ${0}, ${0}, ${'[]'}, ${'[]'},
      ${PUZZLE}, ${STAMP}, ${STAMP}
    )
  `);
  await db.run(sql`
    INSERT INTO chess_puzzle_interactions (
      id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
      "at", activity_order, created_at, updated_at
    ) VALUES
      (
        ${'started'}, ${OWNER}, ${PUZZLE}, ${1500}, ${'started'}, ${0}, ${null},
        ${STAMP}, ${1}, ${STAMP}, ${STAMP}
      ),
      (
        ${'move-0'}, ${OWNER}, ${PUZZLE}, ${1500}, ${'moved'}, ${1}, ${uci},
        ${STAMP}, ${null}, ${STAMP}, ${STAMP}
      )
  `);
}

function env(): MutationEnv {
  return {
    actorId: OWNER,
    deviceId: 'device_1',
    accountId: OWNER,
    isAnon: false,
    now: () => new Date(STAMP),
    createId: () => 'evt-1',
  };
}

async function outcome(db: SqlClient): Promise<string> {
  const args = {
    attemptKey: 'attempt-1',
    solveIdx: 3,
    ownerId: OWNER,
    puzzleId: PUZZLE,
    puzzleRating: 1500,
    puzzleRatingDeviation: 80,
    outcome: 'solved' as const,
    scorePermille: 1000,
  };
  const parsed =
    await ratePuzzleAttemptMutation.args['~standard'].validate(args);
  if (parsed.issues !== undefined) {
    throw new Error(`invalid args: ${JSON.stringify(parsed.issues)}`);
  }
  try {
    await ratePuzzleAttemptMutation.run(
      { tx: withBigintCatalogue(db), env: env() },
      parsed.value
    );
    return 'ok';
  } catch (error) {
    if (error instanceof MutationError) return error.code;
    throw error;
  }
}

test('an undated puzzle move stays after the start on either engine', async () => {
  const { sqlClient: postgres } = await createEmulatesPostgresTestClient(
    'puzzle_move_activity_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seed(sqlite);
    await seed(postgres);
    const local = await outcome(sqlite);
    const remote = await outcome(postgres);
    expect(local).toBe('ok');
    expect(remote).toBe('ok');
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
