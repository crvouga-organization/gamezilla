import { expect, test } from 'bun:test';
import { deriveCurrentStreak } from '@libs/game-puzzle-shared-ts/derive';
import type { PuzzleInteractionRow } from '@libs/game-puzzle-shared-ts/interaction-entities';

function finished(
  plays: readonly (readonly [string, 'solved' | 'failed'])[]
): readonly PuzzleInteractionRow[] {
  return plays.map(([puzzleId, kind], minute) => ({
    kind,
    puzzleId,
    solveIdx: 0,
    uci: null,
    correct: null,
    puzzleRating: 1500,
    at: `2026-01-01T00:${String(minute).padStart(2, '0')}:00.000Z`,
  }));
}

// regression: streak-counts-retries
test('solving one puzzle again with Retry leaves the streak at one', () => {
  const again = finished([
    ['a', 'solved'],
    ['a', 'solved'],
    ['a', 'solved'],
  ]);
  expect(deriveCurrentStreak(again)).toBe(1);
});

test('solving a missed puzzle on Retry does not start a streak', () => {
  const retried = finished([
    ['a', 'solved'],
    ['b', 'failed'],
    ['b', 'solved'],
  ]);
  expect(deriveCurrentStreak(retried)).toBe(0);
});

test('missing an already solved puzzle on Retry keeps the streak', () => {
  const retried = finished([
    ['a', 'solved'],
    ['b', 'solved'],
    ['a', 'failed'],
  ]);
  expect(deriveCurrentStreak(retried)).toBe(2);
});

test('different puzzles solved in a row all count, whatever order they arrive in', () => {
  const run = finished([
    ['a', 'failed'],
    ['b', 'solved'],
    ['c', 'solved'],
    ['d', 'solved'],
  ]);
  expect(deriveCurrentStreak(run)).toBe(3);
  expect(deriveCurrentStreak([...run].reverse())).toBe(3);
  expect(deriveCurrentStreak([])).toBe(0);
});
