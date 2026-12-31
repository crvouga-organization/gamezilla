import { describe, expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { fanoutRowsForCapture } from '@platform/sync-engine-shared/select-fanout-rows';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import {
  DEFAULT_PUZZLE_RATING_STATE,
  PUZZLE_SCORE_PERMILLE,
} from '@product/game-puzzle-shared/rating';
import { applyPuzzleAttemptRating } from '@product/game-puzzle-shared/rating-change';
import {
  type Attempt,
  env,
  LINE,
  OWNER,
  openDb,
  rate,
  readEvents,
  readProfile,
  SEEDED_AT,
  SOLVED_P1,
  seedCatalogue,
  seedPlayerMoves,
} from './rating-attempt-fixture';
import { SOLO_PILE_GAME } from './solver-only-game';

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

describe('§8 ratePuzzleAttempt', () => {
  test('the first attempt seeds the profile from the 1500 default', async () => {
    const db = await openDb();
    await rate(db, SOLVED_P1);

    const expected = applyPuzzleAttemptRating({
      player: DEFAULT_PUZZLE_RATING_STATE,
      puzzleRating: SOLVED_P1.puzzleRating,
      puzzleRatingDeviation: 80,
      scorePermille: PUZZLE_SCORE_PERMILLE.win,
    });
    expect(await readProfile(db)).toEqual([
      {
        rating: expected.rating,
        rating_deviation: expected.ratingDeviation,
        volatility_micros: expected.volatilityMicros,
      },
    ]);
    const events = await readEvents(db);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      puzzle_id: 'p1',
      outcome: 'solved',
      rating_before: DEFAULT_PUZZLE_RATING_STATE.rating,
      rating_after: expected.rating,
    });
  });

  test('a duplicated replay of the same attempt changes nothing', async () => {
    const db = await openDb();
    await rate(db, SOLVED_P1);
    const afterFirst = await readProfile(db);
    await rate(db, SOLVED_P1);
    await rate(db, { ...SOLVED_P1, atMs: SOLVED_P1.atMs + 60_000 });

    expect(await readProfile(db)).toEqual(afterFirst);
    expect(await readEvents(db)).toHaveLength(1);
  });
});

// regression: rated-attempt-push-reloads-instead-of-applying
test('rating a later attempt yields a row image for every table it writes', async () => {
  const db = await openDb();
  await rate(db, SOLVED_P1);
  await seedCatalogue(db, 'p2', SOLVED_P1.puzzleRating);

  const wrapped = wrapMutationDb(db, env(SOLVED_P1.atMs + 1_000));
  await rate(wrapped.tx, {
    ...SOLVED_P1,
    attemptKey: 'first-p2',
    puzzleId: 'p2',
    outcome: 'failed',
    scorePermille: PUZZLE_SCORE_PERMILLE.loss,
  });
  const capture = wrapped.getCapture();
  const rows = await fanoutRowsForCapture(db, capture);

  expect(capture.tables).toContain('chess_puzzle_profiles');
  expect(Object.keys(rows ?? {}).sort()).toEqual([...capture.tables]);
});

describe('§8 ratePuzzleAttempt repeats', () => {
  test('a second attempt on the same puzzle never re-rates it', async () => {
    const db = await openDb();
    await rate(db, SOLVED_P1);
    const afterFirst = await readProfile(db);
    await rate(db, {
      ...SOLVED_P1,
      attemptKey: 'second-p1',
      outcome: 'failed',
      scorePermille: PUZZLE_SCORE_PERMILLE.loss,
      atMs: SOLVED_P1.atMs + 86_400_000,
    });

    expect(await readProfile(db)).toEqual(afterFirst);
    const events = await readEvents(db);
    expect(events).toHaveLength(1);
    expect(events[0]?.outcome).toBe('solved');
  });

  test('two devices finishing one attempt differently count the first to arrive, once', async () => {
    for (const [first, second] of [
      ['solved', 'failed'],
      ['failed', 'solved'],
    ] as const) {
      const db = await openDb();
      const score = (outcome: 'solved' | 'failed') =>
        outcome === 'solved'
          ? PUZZLE_SCORE_PERMILLE.win
          : PUZZLE_SCORE_PERMILLE.loss;
      await rate(db, {
        ...SOLVED_P1,
        attemptKey: 'phone-p1',
        outcome: first,
        scorePermille: score(first),
      });
      await rate(db, {
        ...SOLVED_P1,
        attemptKey: 'laptop-p1',
        outcome: second,
        scorePermille: score(second),
        atMs: SOLVED_P1.atMs + 1000,
      });
      const events = await readEvents(db);
      expect(events).toHaveLength(1);
      expect(events[0]?.outcome).toBe(first);
    }
  });
});

describe('§8 ratePuzzleAttempt batches', () => {
  test('a batch replayed out of order still rates each puzzle exactly once', async () => {
    const forward = await openDb();
    const shuffled = await openDb();
    const batch: readonly Attempt[] = [
      SOLVED_P1,
      {
        attemptKey: 'first-p2',
        puzzleId: 'p2',
        puzzleRating: 1600,
        outcome: 'failed',
        scorePermille: PUZZLE_SCORE_PERMILLE.loss,
        atMs: SOLVED_P1.atMs + 1000,
      },
      {
        attemptKey: 'first-p3',
        puzzleId: 'p3',
        puzzleRating: 1400,
        outcome: 'solved',
        scorePermille: PUZZLE_SCORE_PERMILLE.win,
        atMs: SOLVED_P1.atMs + 2000,
      },
    ];
    for (const attempt of batch) await rate(forward, attempt);
    for (const attempt of [...batch].reverse()) await rate(shuffled, attempt);
    for (const attempt of batch) await rate(shuffled, attempt);

    expect(await readEvents(forward)).toHaveLength(3);
    expect(await readEvents(shuffled)).toHaveLength(3);
    for (const db of [forward, shuffled]) {
      const puzzleIds = (await readEvents(db)).map((row) => row.puzzle_id);
      expect(new Set(puzzleIds).size).toBe(3);
    }
  });

  test('a rating for someone else is rejected', async () => {
    const db = await openDb();
    await expect(
      ratePuzzleAttemptMutation.run(
        {
          tx: db,
          env: { ...env(SOLVED_P1.atMs), actorId: 'someone_else' },
        },
        {
          attemptKey: 'first-p1',
          solveIdx: 3,
          ownerId: OWNER,
          puzzleId: 'p1',
          puzzleRating: 1500,
          puzzleRatingDeviation: 80,
          outcome: 'solved',
          scorePermille: PUZZLE_SCORE_PERMILLE.win,
        }
      )
    ).rejects.toThrow(/only update your own/);
  });
});

describe('§8 ratePuzzleAttempt contradictions', () => {
  test('a contradictory result cannot award credit its outcome excludes', async () => {
    // regression: puzzle-inconsistent-result-score
    const db = await openDb();
    try {
      for (const result of [
        { outcome: 'failed', scorePermille: 1000 },
        { outcome: 'solved', scorePermille: 0 },
        { outcome: 'abandoned', scorePermille: 500 },
      ] as const) {
        await expect(
          ratePuzzleAttemptMutation.run(
            { tx: db, env: env(SOLVED_P1.atMs) },
            {
              attemptKey: 'first-p1',
              solveIdx: 3,
              ownerId: OWNER,
              puzzleId: 'p1',
              puzzleRating: 1500,
              puzzleRatingDeviation: 80,
              ...result,
            }
          )
        ).rejects.toThrow('A puzzle attempt scores');
      }
      expect(await readEvents(db)).toEqual([]);
      expect(
        await db.query(
          sql<{ id: string }>`SELECT id FROM chess_puzzle_interactions`
        )
      ).toEqual([]);
    } finally {
      await db.disconnect();
    }
  });
});

describe('catalogue rating, not the client claim', () => {
  test('a solved attempt that claims a higher puzzleRating is stored at the catalogue rating', async () => {
    const db = await openDb();
    const catalogueRating = 1200;
    const catalogueRd = 90;
    await seedCatalogue(db, SOLVED_P1.puzzleId, catalogueRating, catalogueRd);
    await rate(db, { ...SOLVED_P1, puzzleRating: 4000 });

    const expected = applyPuzzleAttemptRating({
      player: DEFAULT_PUZZLE_RATING_STATE,
      puzzleRating: catalogueRating,
      puzzleRatingDeviation: catalogueRd,
      scorePermille: PUZZLE_SCORE_PERMILLE.win,
    });
    const claimed = applyPuzzleAttemptRating({
      player: DEFAULT_PUZZLE_RATING_STATE,
      puzzleRating: 4000,
      puzzleRatingDeviation: 80,
      scorePermille: PUZZLE_SCORE_PERMILLE.win,
    });
    expect(expected.rating).not.toBe(claimed.rating);
    expect(await readProfile(db)).toEqual([
      {
        rating: expected.rating,
        rating_deviation: expected.ratingDeviation,
        volatility_micros: expected.volatilityMicros,
      },
    ]);
    const stored = await db.query(sql<{
      readonly puzzle_rating: number;
    }>`
      SELECT puzzle_rating FROM chess_puzzle_rating_events
      WHERE owner_id = ${OWNER}
    `);
    expect(stored).toEqual([{ puzzle_rating: catalogueRating }]);
    const outcome = await db.query(sql<{
      readonly puzzle_rating: number;
    }>`
      SELECT puzzle_rating FROM chess_puzzle_interactions
      WHERE owner_id = ${OWNER} AND kind = ${'solved'}
    `);
    expect(outcome).toEqual([{ puzzle_rating: catalogueRating }]);
  });
});

describe('catalogue line, not a claimed line', () => {
  test('a solved attempt with no matching player line is rejected', async () => {
    const db = await openDb();
    await expect(rate(db, SOLVED_P1, { moves: false })).rejects.toMatchObject({
      code: 'CHESS_PUZZLE_LINE_MISMATCH',
    });
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (
        id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
        "at", activity_order, created_at, updated_at
      ) VALUES (
        ${`${OWNER}|p1|moved|wrong`}, ${OWNER}, ${'p1'}, ${0}, ${'moved'},
        ${1}, ${'a2a3'}, ${SEEDED_AT}, ${1}, ${SEEDED_AT}, ${SEEDED_AT}
      )
    `);
    await expect(
      rate(db, { ...SOLVED_P1, attemptKey: 'wrong-line' }, { moves: false })
    ).rejects.toMatchObject({ code: 'CHESS_PUZZLE_LINE_MISMATCH' });
    expect(await readEvents(db)).toEqual([]);
  });

  test('a missing catalogue row is rejected', async () => {
    const db = await openDb();
    const args = {
      attemptKey: SOLVED_P1.attemptKey,
      solveIdx: 3,
      ownerId: OWNER,
      puzzleId: SOLVED_P1.puzzleId,
      puzzleRating: SOLVED_P1.puzzleRating,
      puzzleRatingDeviation: 80,
      outcome: SOLVED_P1.outcome,
      scorePermille: SOLVED_P1.scorePermille,
    };
    await expect(
      ratePuzzleAttemptMutation.run({ tx: db, env: env(SOLVED_P1.atMs) }, args)
    ).rejects.toMatchObject({ code: 'CHESS_PUZZLE_UNKNOWN' });
    await db.run(sql`
      INSERT INTO chess_puzzles (
        id, fen, moves, rating, rating_deviation, position_key,
        created_at, updated_at, deleted_at
      ) VALUES (
        ${'gone'}, ${'8/8/8/8/8/8/8/8 w - - 0 1'}, ${LINE}, ${1200}, ${80},
        ${'gone'}, ${SEEDED_AT}, ${SEEDED_AT}, ${SEEDED_AT}
      )
    `);
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: env(SOLVED_P1.atMs) },
        { ...args, puzzleId: 'gone', attemptKey: 'gone-attempt' }
      )
    ).rejects.toMatchObject({ code: 'CHESS_PUZZLE_UNKNOWN' });
    expect(await readEvents(db)).toEqual([]);
  });
});

describe('catalogue rating for an unfinished attempt', () => {
  test("a failed attempt that is the puzzle's full solution is rejected", async () => {
    const db = await openDb();
    await seedCatalogue(db, SOLVED_P1.puzzleId, 1200);
    await seedPlayerMoves(db, SOLVED_P1.puzzleId);
    await expect(
      rate(db, {
        ...SOLVED_P1,
        puzzleRating: 4000,
        outcome: 'failed',
        scorePermille: PUZZLE_SCORE_PERMILLE.loss,
      })
    ).rejects.toMatchObject({ code: 'CHESS_PUZZLE_LINE_MISMATCH' });
    expect(await readEvents(db)).toEqual([]);
  });

  test('an abandoned attempt stores the catalogue rating without the solution', async () => {
    const db = await openDb();
    await seedCatalogue(db, SOLVED_P1.puzzleId, 1200, 90);
    await rate(db, {
      ...SOLVED_P1,
      puzzleRating: 4000,
      outcome: 'abandoned',
      scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    });
    const stored = await db.query(sql<{
      readonly puzzle_rating: number;
      readonly outcome: string;
    }>`
      SELECT puzzle_rating, outcome FROM chess_puzzle_rating_events
      WHERE owner_id = ${OWNER}
    `);
    expect(stored).toEqual([{ puzzle_rating: 1200, outcome: 'abandoned' }]);
  });
});

describe('catalogue rating when the driver returns a bigint', () => {
  test('a solved attempt stores the catalogue rating when postgres returns it as a bigint', async () => {
    const db = await openDb();
    await seedCatalogue(db, SOLVED_P1.puzzleId, 1200, 90);
    await seedPlayerMoves(db, SOLVED_P1.puzzleId);
    const args = {
      attemptKey: SOLVED_P1.attemptKey,
      solveIdx: 3,
      ownerId: OWNER,
      puzzleId: SOLVED_P1.puzzleId,
      puzzleRating: 4000,
      puzzleRatingDeviation: 350,
      outcome: SOLVED_P1.outcome,
      scorePermille: SOLVED_P1.scorePermille,
    };
    await ratePuzzleAttemptMutation.run(
      { tx: withBigintCatalogue(db), env: env(SOLVED_P1.atMs) },
      args
    );
    const stored = await db.query(sql<{
      readonly puzzle_rating: number;
    }>`
      SELECT puzzle_rating FROM chess_puzzle_rating_events
      WHERE owner_id = ${OWNER}
    `);
    expect(stored).toEqual([{ puzzle_rating: 1200 }]);
  });
});

test('solver-only catalogues require every move including the first', async () => {
  const db = await openDb();
  const turnGames = createTurnGames([
    {
      rules: SOLO_PILE_GAME.rules,
      capabilities: { puzzles: SOLO_PILE_GAME.puzzles },
    },
  ]);
  const attempt = { ...SOLVED_P1, puzzleId: 'pile/solo' };
  try {
    await expect(rate(db, attempt, { turnGames })).rejects.toThrow(
      "The recorded moves are not this puzzle's solution."
    );
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (
        id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
        "at", activity_order, created_at, updated_at
      ) VALUES (
        'first', 'user_1', 'pile/solo', 1500, 'moved', 0, 'e2e4',
        '2024-01-01', 0, '2024-01-01', '2024-01-01'
      )
    `);
    await rate(db, attempt, { turnGames });
    expect(await readEvents(db)).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});
