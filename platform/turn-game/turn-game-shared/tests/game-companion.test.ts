import { expect, test } from 'bun:test';
import {
  isNotable,
  isRegretted,
  keyMoments,
  type MoveVerdict,
  sideReview,
} from '@platform/turn-game-shared/game-companion';

function makeVerdict(overrides: Partial<MoveVerdict> = {}): MoveVerdict {
  return {
    message: 'solid move',
    mood: 'calm',
    ply: 1,
    side: 'white',
    label: 'e4',
    grade: 'best',
    firstSeatShare: 0.52,
    score: '+0.2',
    accuracy: 92,
    better: null,
    remarks: [],
    ...overrides,
  };
}

function sampleVerdicts(): MoveVerdict[] {
  return [
    makeVerdict({
      ply: 1,
      side: 'white',
      phase: 'opening',
      grade: 'best',
      accuracy: 96,
      centipawnLoss: 4,
    }),
    makeVerdict({
      ply: 2,
      side: 'black',
      phase: 'opening',
      grade: 'mistake',
      accuracy: 40,
      centipawnLoss: 120,
    }),
    makeVerdict({
      ply: 3,
      side: 'white',
      phase: 'middlegame',
      grade: 'brilliant',
      accuracy: 100,
      centipawnLoss: 0,
    }),
    makeVerdict({
      ply: 5,
      side: 'white',
      phase: 'endgame',
      grade: 'blunder',
      accuracy: 0,
      centipawnLoss: 296,
    }),
  ];
}

test('isRegretted and isNotable classify move grades', () => {
  expect(isRegretted('blunder')).toBe(true);
  expect(isRegretted('inaccuracy')).toBe(true);
  expect(isRegretted('brilliant')).toBe(false);
  expect(isNotable('brilliant')).toBe(true);
  expect(isNotable('inaccuracy')).toBe(true);
  expect(isNotable('best')).toBe(false);
});

test('sideReview handles empty lists and computes phase accuracy and average loss', () => {
  const empty = sideReview([], 'white');
  expect(empty.accuracy).toBeNull();
  expect(empty.phaseAccuracy).toBeUndefined();
  expect(empty.averageLoss).toBeUndefined();

  const verdicts = sampleVerdicts();
  const white = sideReview(verdicts, 'white');
  expect(white.side).toBe('white');
  expect(white.accuracy).not.toBeNull();
  expect(white.averageLoss).toBe(100);
  expect(white.phaseAccuracy?.opening).toBe(96);
  expect(white.phaseAccuracy?.middlegame).toBe(100);
  expect(white.phaseAccuracy?.endgame).toBe(0.5);
  expect(white.grades.best).toBe(1);
  expect(white.grades.brilliant).toBe(1);
  expect(white.grades.blunder).toBe(1);

  expect(keyMoments(verdicts)).toEqual([2, 3, 5]);
  expect(keyMoments(verdicts, 'white')).toEqual([3, 5]);
  expect(keyMoments(verdicts, 'black')).toEqual([2]);
});
