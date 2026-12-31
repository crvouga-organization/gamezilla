import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import {
  puzzleFeedProfileQuery,
  puzzleFeedSettingsQuery,
} from '@product/game-puzzle-shared/profile-query';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import {
  puzzleMovesAfterOpponentSetup,
  ratePuzzleAttemptMutation,
} from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import {
  DEFAULT_PUZZLE_RATING_STATE,
  PUZZLE_SCORE_PERMILLE,
} from '@product/game-puzzle-shared/rating';
import { applyPuzzleAttemptRating } from '@product/game-puzzle-shared/rating-change';
import { PUZZLE_QUERIES } from '@product/game-puzzle-shared/sub';
import { uniqueTables } from '@product/permissions-shared/world';
import { rowQuery } from './query-rows';

const OWNER = 'user_1';
const AT = new Date(1_700_000_000_000);
const PUZZLE_RATING = 1500;
const PUZZLE_RD = 80;

const env = {
  actorId: OWNER,
  deviceId: 'device_1',
  accountId: OWNER,
  isAnon: false,
  now: () => AT,
  createId: () => 'unused',
};

async function seedSolvedProfile(db: SqlClient): Promise<void> {
  const line = 'e2e4 e7e5';
  const seededAt = '2024-01-01T00:00:00.000Z';
  await db.run(sql`
    INSERT INTO chess_puzzles (
      id, fen, moves, rating, rating_deviation, position_key,
      created_at, updated_at
    ) VALUES (
      ${'p1'}, ${'8/8/8/8/8/8/8/8 w - - 0 1'}, ${line},
      ${PUZZLE_RATING}, ${PUZZLE_RD}, ${'p1'}, ${seededAt}, ${seededAt}
    )
  `);
  const playerMoves = puzzleMovesAfterOpponentSetup(line);
  for (let index = 0; index < playerMoves.length; index += 1) {
    const uci = playerMoves[index];
    if (uci === undefined) continue;
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (
        id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
        "at", activity_order, created_at, updated_at
      ) VALUES (
        ${`${OWNER}|p1|moved|${String(index)}`}, ${OWNER}, ${'p1'},
        ${PUZZLE_RATING}, ${'moved'}, ${index * 2 + 1}, ${uci},
        ${seededAt}, ${index + 1}, ${seededAt}, ${seededAt}
      )
    `);
  }
}

async function solvedProfileArgs() {
  const parsed = await ratePuzzleAttemptMutation.args['~standard'].validate({
    attemptKey: 'first-p1',
    solveIdx: 3,
    ownerId: OWNER,
    puzzleId: 'p1',
    puzzleRating: PUZZLE_RATING,
    puzzleRatingDeviation: PUZZLE_RD,
    outcome: 'solved',
    scorePermille: PUZZLE_SCORE_PERMILLE.win,
  });
  if (parsed.issues !== undefined) throw new Error('invalid rating args');
  return parsed.value;
}

// regression: puzzle-profile-volatility-sync
test('the synced puzzle profile carries rating, deviation and volatility', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES]))
  );
  await seedSolvedProfile(db);
  await ratePuzzleAttemptMutation.run(
    { tx: db, env },
    await solvedProfileArgs()
  );

  const query = puzzleFeedProfileQuery;
  expect(PUZZLE_QUERIES).toContain(query);
  expect(query.name).toBe('chessPuzzleProfile');
  const tables = await query.run(
    { db: { query: (q) => db.query(rowQuery(q)) }, env },
    {}
  );
  const expected = applyPuzzleAttemptRating({
    player: DEFAULT_PUZZLE_RATING_STATE,
    puzzleRating: PUZZLE_RATING,
    puzzleRatingDeviation: PUZZLE_RD,
    scorePermille: PUZZLE_SCORE_PERMILLE.win,
  });
  expect(tables['chess_puzzle_profiles']).toEqual([
    expect.objectContaining({
      owner_id: OWNER,
      rating: expected.rating,
      rating_deviation: expected.ratingDeviation,
      volatility_micros: expected.volatilityMicros,
    }),
  ]);
});

test('a standalone settings read returns the same owner data as a batched profile read', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, registerTables(PUZZLE_TABLES));
  const stamp = '2026-12-18T00:00:00.000Z';
  await db.run(sql`
    INSERT INTO chess_puzzle_profiles (
      id, owner_id, rating, rating_deviation, volatility_micros, created_at, updated_at
    ) VALUES ('pp-1', ${OWNER}, ${1550}, ${90}, ${60000}, ${stamp}, ${stamp})
  `);
  await db.run(sql`
    INSERT INTO chess_puzzle_feed_settings (
      id, owner_id, config, created_at, updated_at
    ) VALUES ('fs-1', ${OWNER}, '{"themes":["fork"]}', ${stamp}, ${stamp}),
             ('fs-2', 'other', '{}', ${stamp}, ${stamp})
  `);
  const standalone = await puzzleFeedSettingsQuery.run(
    { db: { query: (q) => db.query(rowQuery(q)) }, env },
    {}
  );
  let statements = 0;
  const scoped = attachRequestReadScope({
    query: (q: Parameters<typeof rowQuery>[0]) => {
      statements += 1;
      return db.query(rowQuery(q));
    },
  });
  requestReadSharing.setBatchQueryNames(
    scoped,
    new Set(['chessPuzzleProfile', 'chessPuzzleFeedSettings'])
  );
  const [profileRes, settingsRes] = await Promise.all([
    puzzleFeedProfileQuery.run({ db: scoped, env }, {}),
    puzzleFeedSettingsQuery.run({ db: scoped, env }, {}),
  ]);
  expect(statements).toBe(1);
  expect(standalone).toEqual(settingsRes);
  expect(profileRes['chess_puzzle_profiles']).toEqual([
    expect.objectContaining({ id: 'pp-1', owner_id: OWNER, rating: 1550 }),
  ]);
  expect(settingsRes['chess_puzzle_feed_settings']).toEqual([
    expect.objectContaining({
      id: 'fs-1',
      owner_id: OWNER,
      config: '{"themes":["fork"]}',
    }),
  ]);
});
