import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { PuzzleNavIntent } from '@product/game-puzzle-shared/puzzle-nav';
import {
  PUZZLE_NAV_INTENT,
  puzzleProgression,
  resolvePuzzleNavTarget,
} from '@product/game-puzzle-shared/puzzle-nav';
import fc from 'fast-check';

const SEED = 20260919;

describe('§7 seek targets', () => {
  test('start and end land on the ends of the reached line', () => {
    const at = { solveIdx: 3, furthestSolveIdx: 5, firstSolveIdx: 1 as const };
    expect(resolvePuzzleNavTarget({ intent: 'start', ...at })).toBe(1);
    expect(resolvePuzzleNavTarget({ intent: 'end', ...at })).toBe(5);
  });

  test('steps move exactly one ply', () => {
    const at = { solveIdx: 3, furthestSolveIdx: 5, firstSolveIdx: 1 as const };
    expect(resolvePuzzleNavTarget({ intent: 'back', ...at })).toBe(2);
    expect(resolvePuzzleNavTarget({ intent: 'forward', ...at })).toBe(4);
  });

  test('an intent that is already satisfied is a no-op', () => {
    expect(
      resolvePuzzleNavTarget({
        firstSolveIdx: 1,
        intent: 'start',
        solveIdx: 1,
        furthestSolveIdx: 5,
      })
    ).toBeNull();
    expect(
      resolvePuzzleNavTarget({
        firstSolveIdx: 1,
        intent: 'end',
        solveIdx: 5,
        furthestSolveIdx: 5,
      })
    ).toBeNull();
    expect(
      resolvePuzzleNavTarget({
        firstSolveIdx: 1,
        intent: 'back',
        solveIdx: 1,
        furthestSolveIdx: 5,
      })
    ).toBeNull();
    expect(
      resolvePuzzleNavTarget({
        firstSolveIdx: 1,
        intent: 'forward',
        solveIdx: 5,
        furthestSolveIdx: 5,
      })
    ).toBeNull();
  });
});

describe('§7 seek targets: bounds', () => {
  test('nothing reached yet means nothing to seek', () => {
    expect(
      resolvePuzzleNavTarget({
        firstSolveIdx: 1,
        intent: 'end',
        solveIdx: 0,
        furthestSolveIdx: 0,
      })
    ).toBeNull();
  });

  test('a target never leaves the reached line (seeded)', () => {
    const intents: readonly PuzzleNavIntent[] = [
      PUZZLE_NAV_INTENT.start,
      PUZZLE_NAV_INTENT.back,
      PUZZLE_NAV_INTENT.forward,
      PUZZLE_NAV_INTENT.end,
    ];
    assertProperty(
      'a target never leaves the reached line (seeded)',
      fc.property(
        fc.constantFrom<0 | 1>(0, 1),
        fc.constantFrom(...intents),
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 0, max: 40 }),
        (firstSolveIdx, intent, solveIdx, furthestSolveIdx) => {
          const target = resolvePuzzleNavTarget({
            firstSolveIdx,
            intent,
            solveIdx,
            furthestSolveIdx,
          });
          if (target === null) return true;
          return (
            target >= firstSolveIdx &&
            target <= furthestSolveIdx &&
            target !== solveIdx
          );
        }
      ),
      { seed: SEED }
    );
  });
});

describe('§7 steps and jumps', () => {
  test('adjacent steps are sequential', () => {
    expect(puzzleProgression('forward', 3, 4)).toBe('step');
    expect(puzzleProgression('back', 3, 2)).toBe('step');
  });

  test('a jump has no intervening turns', () => {
    expect(puzzleProgression('start', 1, 0)).toBe('jump');
    expect(puzzleProgression('end', 4, 5)).toBe('jump');
    expect(puzzleProgression('back', 5, 1)).toBe('jump');
    expect(puzzleProgression('forward', 1, 6)).toBe('jump');
    expect(puzzleProgression('back', 3, 3)).toBe('jump');
  });
});
