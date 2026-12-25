import { beforeEach, expect, test } from 'bun:test';
import { countsForDay } from '@libs/game-puzzle-daily-shared-ts/daily-results';
import { ratePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/rate-puzzle-attempt-mutation';
import { present } from '@pkgs/assert-root-shared-ts/present';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { FIRST_DAILY_DAY } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { dailyWorld, envAt, runStamped, time } from './daily-world';

const { db, results } = dailyWorld();

const PUZZLE = 'pile/win';

beforeEach(async () => {
  const seeded = new Date(0).toISOString();
  await db().run(sql`
    INSERT INTO chess_puzzles (id, fen, moves, rating, rating_deviation, popularity, nb_plays, themes, opening_tags, position_key, created_at, updated_at)
    VALUES (${PUZZLE}, ${'pile:3:black'}, ${'take1 take1'}, ${1500}, ${80}, ${0}, ${0}, ${'[]'}, ${'[]'}, ${PUZZLE}, ${seeded}, ${seeded})
  `);
  await db().run(sql`
    INSERT INTO permissions_quota_ledger (id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version, created_at, updated_at, deleted_at)
    VALUES (${'charge'}, ${'alice'}, ${'puzzleRatedSolve'}, ${`puzzleRatedSolve:${PUZZLE}:a`}, ${1}, ${seeded}, ${'seeded'}, ${seeded}, ${seeded}, ${null})
  `);
});

async function happened(kind: string, at: number, uci: string | null = null) {
  const [count] = await db().query(sql<{ earlier: number }>`
    SELECT COUNT(*) AS earlier FROM chess_puzzle_interactions
  `);
  const order = Number(present(count, 'count').earlier) + 1;
  await db().run(sql`
    INSERT INTO chess_puzzle_interactions (id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci, "at", activity_order)
    VALUES (${`i${order}`}, ${'alice'}, ${PUZZLE}, ${1500}, ${kind}, ${1}, ${uci}, ${new Date(at).toISOString()}, ${order})
  `);
}

const finish = (
  attemptKey: string,
  outcome: 'solved' | 'failed' | 'abandoned',
  at: number
) =>
  runStamped(db(), envAt(at), (ctx) =>
    ratePuzzleAttemptMutation.run(ctx, {
      attemptKey,
      solveIdx: 2,
      ownerId: 'alice',
      puzzleId: PUZZLE,
      puzzleRating: 1500,
      puzzleRatingDeviation: 80,
      outcome,
      scorePermille: outcome === 'solved' ? 1000 : 0,
    })
  );

test('a miss is the score and a solve on a later try still keeps the day', async () => {
  const start = time(FIRST_DAILY_DAY, '10:00:00.000');
  await happened('started', start);
  await finish('a', 'failed', start + 5000);
  expect((await results()).map(countsForDay)).toEqual([false]);
  await happened('started', start + 10_000);
  await happened('moved', start + 11_000, 'take1');
  await finish('b', 'solved', start + 12_000);
  const [row] = await results();
  expect(row).toMatchObject({
    outcome: 'missed',
    day: FIRST_DAILY_DAY,
    finished_at: new Date(start + 5000).toISOString(),
    solved_at: new Date(start + 12_000).toISOString(),
  });
  expect(countsForDay(present(row, 'row'))).toBe(true);
});

test('hints are kept and a skipped puzzle can still be played', async () => {
  const start = time(FIRST_DAILY_DAY, '10:00:00.000');
  await happened('started', start);
  await finish('skip', 'abandoned', start + 1000);
  expect(await results()).toEqual([]);
  await happened('started', start + 2000);
  await happened('used-hint', start + 3000);
  await happened('moved', start + 3500);
  await happened('moved', start + 4000, 'take1');
  await finish('b', 'solved', start + 5000);
  expect((await results())[0]).toMatchObject({
    outcome: 'solved',
    hints: 1,
    started_at: new Date(start + 2000).toISOString(),
  });
});

test('a repeat solve that the recorded moves do not support is not kept', async () => {
  const start = time(FIRST_DAILY_DAY, '10:00:00.000');
  await happened('started', start);
  await finish('a', 'failed', start + 5000);
  await happened('started', start + 6000);
  await finish('b', 'solved', start + 7000);
  expect((await results())[0]?.solved_at).toBeNull();
});
