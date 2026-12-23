import { expect, test } from 'bun:test';
import {
  easyDifficulty,
  easyRatedPuzzle,
  HINT_TARGETS,
  lessonSetback,
  practicePrompt,
  practiceVoice,
} from '@platform/game-companion-shared/practice-voice';

const hard = { game: 'sokoban', easy: false, misses: 0, hinted: false };
const easy = { ...hard, easy: true };
const said = (...args: Parameters<typeof practiceVoice>) =>
  practiceVoice(...args).query.concept;

test('an easy puzzle is left alone from start to solve', () => {
  expect(said({ kind: 'started' }, easy)).toBe('observing');
  expect(said({ kind: 'step', line: true }, easy)).toBe('observing');
  expect(said({ kind: 'wrong' }, { ...easy, misses: 1 })).toBe('observing');
  expect(said({ kind: 'solved' }, easy)).toBe('observing');
});

test('a harder puzzle gets an opening idea and a word for a forced line', () => {
  expect(said({ kind: 'started' }, hard)).toBe('puzzleStarted');
  expect(said({ kind: 'step', line: true }, hard)).toBe('puzzleProgress');
  expect(said({ kind: 'step' }, hard)).toBe('observing');
  expect(said({ kind: 'solved' }, hard)).toBe('puzzleSolved');
});

test('struggle is met with empathy, then an offer of the hint that points at it', () => {
  expect(said({ kind: 'wrong' }, { ...easy, misses: 2 })).toBe(
    'puzzleStruggle'
  );
  const stuck = practiceVoice({ kind: 'wrong' }, { ...easy, misses: 3 });
  expect(stuck.query.concept).toBe('puzzleStuck');
  expect(practicePrompt(stuck).focus).toEqual({ targets: HINT_TARGETS });
  expect(said({ kind: 'wrong' }, { ...easy, misses: 3, hinted: true })).toBe(
    'observing'
  );
  expect(said({ kind: 'wrong' }, { ...hard, misses: 5 })).toBe('observing');
});

test('help the player asks for, a pack finished and a hard-won solve are always answered', () => {
  expect(said({ kind: 'hint', solution: false }, easy)).toBe('puzzleHint');
  expect(said({ kind: 'revealed' }, easy)).toBe('puzzleRevealed');
  expect(said({ kind: 'solved', packComplete: true }, easy)).toBe(
    'puzzleSolved'
  );
  expect(
    practiceVoice({ kind: 'solved' }, { ...easy, misses: 2 }).query
  ).toMatchObject({ concept: 'puzzleSolved', retried: true });
  expect(said({ kind: 'retry' }, hard)).toBe('observing');
  expect(said({ kind: 'skipped' }, hard)).toBe('observing');
});

test('a lesson follows the same pattern for its retries', () => {
  expect(lessonSetback({ retries: 1, hinted: false }).query).toEqual({
    concept: 'lessonAttempt',
    firstMiss: true,
  });
  expect(lessonSetback({ retries: 2, hinted: false }).query.concept).toBe(
    'lessonStruggle'
  );
  expect(lessonSetback({ retries: 3, hinted: false }).pointAtHint).toBe(true);
  expect(lessonSetback({ retries: 3, hinted: true }).query.concept).toBe(
    'observing'
  );
});

test('easy means well under the player, a single move at their level, or a beginner label', () => {
  expect(
    easyRatedPuzzle({ solverMoves: 1, rating: 1400, playerRating: 1500 })
  ).toBe(true);
  expect(
    easyRatedPuzzle({ solverMoves: 1, rating: 2400, playerRating: 800 })
  ).toBe(false);
  expect(easyRatedPuzzle({ solverMoves: 1, rating: 0, playerRating: 0 })).toBe(
    true
  );
  expect(
    easyRatedPuzzle({ solverMoves: 3, rating: 1200, playerRating: 1500 })
  ).toBe(true);
  expect(
    easyRatedPuzzle({ solverMoves: 3, rating: 1400, playerRating: 1500 })
  ).toBe(false);
  expect(
    easyRatedPuzzle({ solverMoves: 3, rating: 0, playerRating: 1500 })
  ).toBe(false);
  expect(easyDifficulty(' Beginner ')).toBe(true);
  expect(easyDifficulty('easy')).toBe(true);
  expect(easyDifficulty('Medium')).toBe(false);
  expect(easyDifficulty('')).toBe(false);
});
