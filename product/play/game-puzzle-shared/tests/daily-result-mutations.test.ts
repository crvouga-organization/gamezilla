import { expect, test } from 'bun:test';
import {
  countsForDay,
  type DailyResultRow,
} from '@libs/game-puzzle-daily-shared-ts/daily-results';
import { puzzleDailyResultsOwned } from '@libs/game-puzzle-daily-shared-ts/daily-results-query';
import { present } from '@pkgs/assert-root-shared-ts/present';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { FIRST_DAILY_DAY } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { DETOUR, dailyWorld, envAt, PERFECT, time } from './daily-world';
import { rowsOf } from './query-rows';

const { db, solve, results } = dailyWorld();

test('the first finished try is the score and later tries are practice', async () => {
  const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
  await solve({ attempt: 'a', puzzle: 'two', from: start, steps: DETOUR });
  await solve({
    attempt: 'b',
    puzzle: 'two',
    from: start + 60_000,
    steps: PERFECT,
  });
  const [row] = await results();
  expect(await results()).toHaveLength(1);
  expect(row).toMatchObject({
    game_id: 'walk',
    day: FIRST_DAILY_DAY + 1,
    puzzle_id: 'two',
    outcome: 'solved',
    moves: 4,
    duration_ms: 4000,
    hints: 0,
    stars: 2,
  });
  expect(countsForDay(present(row, 'row'))).toBe(true);
});

test('two devices agree whichever sends its try first', async () => {
  const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
  const tablet = {
    attempt: 'tablet',
    puzzle: 'two',
    from: start + 60_000,
    steps: PERFECT,
  };
  const phone = {
    attempt: 'phone',
    puzzle: 'two',
    from: start,
    steps: DETOUR,
  };
  await solve(tablet);
  await solve(phone);
  const [late] = await results();
  await db().run(sql`DELETE FROM puzzle_content_daily_results`);
  await solve({ ...phone, attempt: 'phone-2', actor: 'bob' });
  await solve({ ...tablet, attempt: 'tablet-2', actor: 'bob' });
  const [ordered] = await results('bob');
  const facts = (row: DailyResultRow | undefined) => ({
    moves: row?.moves,
    stars: row?.stars,
    finished: row?.finished_at,
    solved: row?.solved_at,
  });
  expect(facts(late)).toEqual(facts(ordered));
  expect(late?.moves).toBe(4);
});

test('an earlier day is kept but does not count, and a day to come is not kept', async () => {
  const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
  await solve({ attempt: 'a', puzzle: 'one', from: start, steps: PERFECT });
  await solve({ attempt: 'b', puzzle: 'three', from: start, steps: PERFECT });
  await solve({ attempt: 'c', puzzle: 'none', from: start, steps: PERFECT });
  const rows = await results();
  expect(rows.map((row) => row.day)).toEqual([FIRST_DAILY_DAY]);
  expect(rows.map(countsForDay)).toEqual([false]);
});

test('a puzzle opened before midnight UTC counts when finished just after', async () => {
  await solve({
    attempt: 'a',
    puzzle: 'one',
    from: time(FIRST_DAILY_DAY, '23:59:30.000'),
    steps: PERFECT,
    everyMs: 60_000,
  });
  const [row] = await results();
  expect(row?.day).toBe(FIRST_DAILY_DAY);
  expect(countsForDay(present(row, 'row'))).toBe(true);
});

test('an unfinished try leaves no result', async () => {
  await solve({
    attempt: 'a',
    puzzle: 'one',
    from: time(FIRST_DAILY_DAY, '10:00:00.000'),
    steps: [{ action: 'step' }],
  });
  expect(await results()).toEqual([]);
});

test('everyone reads only their own results, newest day first', async () => {
  const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
  await solve({ attempt: 'a', puzzle: 'one', from: start, steps: PERFECT });
  await solve({ attempt: 'b', puzzle: 'two', from: start, steps: PERFECT });
  await solve({
    attempt: 'c',
    puzzle: 'two',
    from: start,
    steps: PERFECT,
    actor: 'bob',
  });
  const read = await puzzleDailyResultsOwned.run(
    { db: { query: rowsOf(db()) }, env: envAt(start) },
    {}
  );
  expect(
    read['puzzle_content_daily_results']?.map((row) => [
      row['owner_id'],
      row['puzzle_id'],
    ])
  ).toEqual([
    ['alice', 'two'],
    ['alice', 'one'],
  ]);
});
