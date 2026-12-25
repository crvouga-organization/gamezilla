import { expect, test } from 'bun:test';
import { changePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/change-attempt-mutation';
import { restartPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/restart-attempt-mutation';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { FIRST_DAILY_DAY } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import {
  CATALOG,
  DETOUR,
  dailyWorld,
  envAt,
  PERFECT,
  runStamped,
  time,
} from './daily-world';

const { db, solve } = dailyWorld();

const completion = async () =>
  (
    await db().query(
      sql<{
        attempt_id: string;
        best_moves: number;
        best_duration_ms: number;
      }>`SELECT attempt_id, best_moves, best_duration_ms FROM puzzle_content_completions`
    )
  )[0];

test('fewest moves and best time are kept apart from the starred solve', async () => {
  const start = time(FIRST_DAILY_DAY, '10:00:00.000');
  await solve({
    attempt: 'slow',
    puzzle: 'none',
    from: start,
    steps: PERFECT,
    everyMs: 20_000,
  });
  expect(await completion()).toEqual({
    attempt_id: 'slow',
    best_moves: 2,
    best_duration_ms: 40_000,
  });
  await solve({
    attempt: 'quick',
    puzzle: 'none',
    from: start,
    steps: DETOUR,
  });
  expect(await completion()).toEqual({
    attempt_id: 'slow',
    best_moves: 2,
    best_duration_ms: 4000,
  });
});

test('a long pause is not time spent on the puzzle', async () => {
  await solve({
    attempt: 'pause',
    puzzle: 'none',
    from: time(FIRST_DAILY_DAY, '10:00:00.000'),
    steps: PERFECT,
    everyMs: 3_600_000,
  });
  expect((await completion())?.best_duration_ms).toBe(600_000);
});

test('an attempt begun before time was kept has moves and no time', async () => {
  const start = time(FIRST_DAILY_DAY, '10:00:00.000');
  await solve({ attempt: 'a', puzzle: 'none', from: start, steps: [] });
  await db().run(sql`UPDATE puzzle_content_attempts SET active_ms = ${null}`);
  for (const index of [0, 1])
    await runStamped(db(), envAt(start + 1000 * (index + 1)), (ctx) =>
      changePuzzleAttemptMutation(CATALOG).run(ctx, {
        attemptId: 'a',
        parentId: `a-${index}`,
        positionId: `a-${index + 1}`,
        command: { kind: 'play', action: 'step' },
      })
    );
  expect(await completion()).toMatchObject({
    best_moves: 2,
    best_duration_ms: null,
  });
});

test('starting again counts time from nothing', async () => {
  const start = time(FIRST_DAILY_DAY, '10:00:00.000');
  await solve({
    attempt: 'a',
    puzzle: 'none',
    from: start,
    steps: [{ action: 'step' }],
  });
  await runStamped(db(), envAt(start + 9000), (ctx) =>
    restartPuzzleAttemptMutation(CATALOG).run(ctx, {
      earlierAttemptId: 'a',
      attemptId: 'b',
      positionId: 'b-0',
    })
  );
  const [again] = await db().query(
    sql<{
      active_ms: number;
    }>`SELECT active_ms FROM puzzle_content_attempts WHERE id = ${'b'}`
  );
  expect(again?.active_ms).toBe(0);
});
