import { expect, test } from 'bun:test';
import { ended, runIndex, scoreRun, startRun } from '../src/study-run';

test('daily practice rotates at midnight UTC and ends after one attempt', () => {
  const today = startRun('daily', 86399999);
  expect(runIndex(today, 6)).toBe(0);
  expect(runIndex(startRun('daily', 86400000), 6)).toBe(1);
  expect(() => runIndex(today, 0)).toThrow();
  expect(
    ended(scoreRun(today, 0, 6, { correct: false, now: 86400001 }), 6, 86400001)
  ).toBe(true);
});

test('rush has a fixed deadline even if a reply or timer callback is late', () => {
  const rush = startRun('timed', 500);
  expect(runIndex(rush, 6)).toBe(0);
  const one = scoreRun(rush, 0, 6, { correct: true, now: 180499 });
  expect(runIndex(one, 6)).toBe(1);
  expect(one.streak).toBe(1);
  expect(scoreRun(one, 0, 6, { correct: true, now: 180499 })).toBe(one);
  expect(scoreRun(one, 1, 6, { correct: true, now: 180500 })).toBe(one);
  expect(ended(one, 6, 180500)).toBe(true);
});

test('survival stops on the third miss or the last distinct exercise', () => {
  let run = startRun('survival', 0);
  for (const solved of [true, true, false, true, false, false])
    run = scoreRun(run, run.count, 12, { correct: solved, now: 999999 });
  expect(runIndex(run, 12)).toBe(6);
  expect(run).toMatchObject({ count: 6, correct: 3, streak: 0, mistakes: 3 });
  expect(ended(run, 12, 999999)).toBe(true);
  expect(scoreRun(run, 6, 12, { correct: true, now: 999999 })).toBe(run);
  expect(
    ended(
      scoreRun(startRun('survival', 0), 0, 1, { correct: true, now: 0 }),
      1,
      0
    )
  ).toBe(true);
});
