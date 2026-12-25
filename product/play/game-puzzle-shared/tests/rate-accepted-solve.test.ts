import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { PUZZLE_SCORE_PERMILLE } from '@product/game-puzzle-shared/rating';
import { uniqueTables } from '@product/permissions-shared/world';
import { PILE_GAME } from './pile-game';

const OWNER = 'user_1';
const PUZZLE = 'pile/win';
const AT = '2024-01-01T00:00:00.000Z';
const TURN_GAMES = createTurnGames([
  { rules: PILE_GAME.rules, capabilities: { puzzles: PILE_GAME.puzzles } },
]);

async function openPile(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES]))
  );
  await db.run(sql`
    INSERT INTO chess_puzzles (
      id, fen, moves, rating, rating_deviation, popularity, nb_plays,
      themes, opening_tags, position_key, created_at, updated_at
    ) VALUES (
      ${PUZZLE}, ${'pile:3:black'}, ${'take1 take1'}, ${1500}, ${80}, ${0},
      ${0}, ${'[]'}, ${'[]'}, ${PUZZLE}, ${AT}, ${AT}
    )
  `);
  return db;
}

function rateSolved(db: SqlClient, followedLine?: string) {
  return ratePuzzleAttemptMutation.run(
    {
      tx: db,
      env: {
        actorId: OWNER,
        deviceId: 'device_1',
        accountId: OWNER,
        isAnon: false,
        now: () => new Date(AT),
        createId: () => 'unused',
        turnGames: TURN_GAMES,
      },
    },
    {
      attemptKey: 'first',
      solveIdx: 2,
      ownerId: OWNER,
      puzzleId: PUZZLE,
      puzzleRating: 1500,
      puzzleRatingDeviation: 80,
      outcome: 'solved',
      scorePermille: PUZZLE_SCORE_PERMILLE.win,
      followedLine,
    }
  );
}

function readEvents(db: SqlClient) {
  return db.query(sql<{ readonly puzzle_id: string }>`
    SELECT puzzle_id FROM chess_puzzle_rating_events
  `);
}

describe('rating a solve the room accepts', () => {
  test('a recorded win off the catalogue line is rated', async () => {
    const db = await openPile();
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (
        id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
        "at", activity_order, created_at, updated_at
      ) VALUES (
        'won', ${OWNER}, ${PUZZLE}, 1500, 'moved', 1, 'take2',
        ${AT}, 1, ${AT}, ${AT}
      )
    `);
    await rateSolved(db);
    expect(await readEvents(db)).toHaveLength(1);
  });

  test('the followed line rates a solve whose moves were never recorded', async () => {
    const db = await openPile();
    for (const followedLine of [undefined, '', 'take1', 'take1 take9']) {
      await expect(rateSolved(db, followedLine)).rejects.toMatchObject({
        code: 'CHESS_PUZZLE_LINE_MISMATCH',
      });
    }
    await rateSolved(db, 'take1 take2');
    expect(await readEvents(db)).toHaveLength(1);
  });
});
