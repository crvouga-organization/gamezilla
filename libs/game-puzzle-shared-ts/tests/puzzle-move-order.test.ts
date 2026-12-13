import { expect, test } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import {
  chessPuzzlePlayerMoves,
  ratePuzzleAttemptMutation,
} from '@libs/game-puzzle-shared-ts/rate-puzzle-attempt-mutation';
import { uniqueTables } from '@libs/permissions-shared-ts/world';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';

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
  const [uci] = chessPuzzlePlayerMoves(LINE);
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
  const { sqlClient: postgres } = await createMockingbirdPostgresTestClient(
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
