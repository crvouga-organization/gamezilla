import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import {
  puzzleMovesAfterOpponentSetup,
  ratePuzzleAttemptMutation,
} from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { PUZZLE_SCORE_PERMILLE } from '@product/game-puzzle-shared/rating';
import { uniqueTables } from '@product/permissions-shared/world';

export const OWNER = 'user_1';
export const LINE = 'e2e4 e7e5';
export const SEEDED_AT = '2024-01-01T00:00:00.000Z';

export async function seedCatalogue(
  db: MutationDb,
  puzzleId: string,
  rating: number,
  ratingDeviation = 80
): Promise<void> {
  await db.run(sql`
    INSERT INTO chess_puzzles (
      id, fen, moves, rating, rating_deviation, popularity, nb_plays,
      themes, opening_tags, position_key, created_at, updated_at
    ) VALUES (
      ${puzzleId}, ${'8/8/8/8/8/8/8/8 w - - 0 1'}, ${LINE},
      ${rating}, ${ratingDeviation}, ${0}, ${0}, ${'[]'}, ${'[]'},
      ${puzzleId}, ${SEEDED_AT}, ${SEEDED_AT}
    )
    ON CONFLICT (id) DO NOTHING
  `);
}

export async function seedPlayerMoves(
  db: MutationDb,
  puzzleId: string
): Promise<void> {
  const moves = puzzleMovesAfterOpponentSetup(LINE);
  for (let index = 0; index < moves.length; index += 1) {
    const uci = moves[index];
    if (uci === undefined) continue;
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (
        id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
        "at", activity_order, created_at, updated_at
      ) VALUES (
        ${`${OWNER}|${puzzleId}|moved|${String(index)}`}, ${OWNER},
        ${puzzleId}, ${0}, ${'moved'}, ${index * 2 + 1}, ${uci},
        ${SEEDED_AT}, ${index + 1}, ${SEEDED_AT}, ${SEEDED_AT}
      )
      ON CONFLICT (id) DO NOTHING
    `);
  }
}

export function env(atMs: number): MutationEnv {
  return {
    actorId: OWNER,
    deviceId: 'device_1',
    accountId: OWNER,
    isAnon: false,
    now: () => new Date(atMs),
    createId: () => 'unused',
  };
}

export async function openDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES]))
  );
  return db;
}

export type Attempt = {
  readonly attemptKey: string;
  readonly puzzleId: string;
  readonly puzzleRating: number;
  readonly outcome: 'solved' | 'failed' | 'abandoned';
  readonly scorePermille: number;
  readonly atMs: number;
};

export async function rate(
  db: MutationDb,
  attempt: Attempt,
  options?: {
    readonly moves?: boolean;
    readonly turnGames?: MutationEnv['turnGames'];
  }
): Promise<void> {
  await seedCatalogue(db, attempt.puzzleId, attempt.puzzleRating);
  if (attempt.outcome === 'solved' && options?.moves !== false)
    await seedPlayerMoves(db, attempt.puzzleId);
  await submitRating(db, attempt, options?.turnGames);
}

export async function submitRating(
  db: MutationDb,
  attempt: Attempt,
  turnGames?: MutationEnv['turnGames']
): Promise<void> {
  const args = {
    attemptKey: attempt.attemptKey,
    solveIdx: 3,
    ownerId: OWNER,
    puzzleId: attempt.puzzleId,
    puzzleRating: attempt.puzzleRating,
    puzzleRatingDeviation: 80,
    outcome: attempt.outcome,
    scorePermille: attempt.scorePermille,
  };
  const parsed =
    await ratePuzzleAttemptMutation.args['~standard'].validate(args);
  if (parsed.issues !== undefined) {
    throw new Error(`invalid args: ${JSON.stringify(parsed.issues)}`);
  }
  await ratePuzzleAttemptMutation.run(
    {
      tx: db,
      env: {
        ...env(attempt.atMs),
        ...(turnGames ? { turnGames } : {}),
      },
    },
    parsed.value
  );
}

export function readProfile(db: SqlClient) {
  return db.query(sql<{
    readonly rating: number;
    readonly rating_deviation: number;
    readonly volatility_micros: number;
  }>`
    SELECT rating, rating_deviation, volatility_micros
    FROM chess_puzzle_profiles
    WHERE owner_id = ${OWNER}
  `);
}

export function readEvents(db: SqlClient) {
  return db.query(sql<{
    readonly puzzle_id: string;
    readonly outcome: string;
    readonly rating_before: number;
    readonly rating_after: number;
  }>`
    SELECT puzzle_id, outcome, rating_before, rating_after
    FROM chess_puzzle_rating_events
    WHERE owner_id = ${OWNER}
    ORDER BY "at" ASC, puzzle_id ASC
  `);
}

export const SOLVED_P1: Attempt = {
  attemptKey: 'first-p1',
  puzzleId: 'p1',
  puzzleRating: 1500,
  outcome: 'solved',
  scorePermille: PUZZLE_SCORE_PERMILLE.win,
  atMs: 1_700_000_000_000,
};
