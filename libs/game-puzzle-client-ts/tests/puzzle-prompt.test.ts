import { expect, test } from 'bun:test';
import { puzzleQuery } from '@libs/game-puzzle-client-ts/puzzle-prompt';

type Moment = Parameters<typeof puzzleQuery>[1];
const live: Moment = {
  id: 'p1',
  game: 'race',
  status: 'solving',
  index: 1,
  start: 1,
  multipleMoves: false,
  viewingHistory: false,
  hint: 'none',
  topic: undefined,
  usedHint: false,
  failed: false,
  immediate: false,
  spectator: false,
};
const solved: Moment = { ...live, status: 'solved', index: 3 };

test('the opening requires a playable puzzle and follows game changes', () => {
  const loading: Moment = { ...live, status: 'loading' };
  expect(puzzleQuery(undefined, loading)).toBeUndefined();
  expect(puzzleQuery(undefined, solved)).toBeUndefined();
  expect(puzzleQuery(undefined, { ...live, spectator: true })).toBeUndefined();
  expect(puzzleQuery(loading, live)).toEqual({
    concept: 'puzzleStarted',
    game: 'race',
  });
  expect(puzzleQuery(live, { ...live, id: 'p2', game: 'grid' })).toEqual({
    concept: 'puzzleStarted',
    game: 'grid',
  });
  expect(puzzleQuery(live, live)).toBeUndefined();
});

test('progress, hint stages and a wrong move have distinct prompts', () => {
  expect(puzzleQuery(live, { ...live, index: 3 })?.concept).toBe(
    'puzzleProgress'
  );
  const hint: Moment = { ...live, hint: 'highlight' };
  expect(puzzleQuery(live, hint)).toEqual({
    concept: 'puzzleHint',
    solution: false,
  });
  expect(puzzleQuery(hint, { ...hint, hint: 'solution' })).toEqual({
    concept: 'puzzleHint',
    solution: true,
  });
  const wrong: Moment = { ...live, status: 'wrong', topic: 'mistake' };
  expect(puzzleQuery(hint, wrong)).toEqual({
    concept: 'puzzleWrong',
    topic: 'mistake',
  });
  expect(puzzleQuery(wrong, live)?.concept).toBe('puzzleRetry');
  expect(
    puzzleQuery(wrong, { ...live, status: 'revealed', hint: 'solution' })
      ?.concept
  ).toBe('puzzleRevealed');
  expect(puzzleQuery(live, { ...live, status: 'skipped' })?.concept).toBe(
    'puzzleSkipped'
  );
});

test('the result remembers the failed attempt, hints and multi-move line', () => {
  expect(
    puzzleQuery(live, {
      ...solved,
      failed: true,
      usedHint: true,
      multipleMoves: true,
    })
  ).toEqual({
    concept: 'puzzleSolved',
    retried: true,
    usedHint: true,
    multipleMoves: true,
  });
  expect(puzzleQuery(live, { ...solved, immediate: true })?.concept).toBe(
    'observing'
  );
  expect(puzzleQuery(live, { ...solved, spectator: true })).toBeUndefined();
  expect(puzzleQuery(solved, solved)).toBeUndefined();
});

test('seeking through history never congratulates a replay or calls a live position the end', () => {
  const start = { ...solved, index: live.start, viewingHistory: true };
  expect(puzzleQuery(solved, start)).toEqual({
    concept: 'puzzleReviewed',
    phase: 'start',
  });
  expect(puzzleQuery(start, solved)).toEqual({
    concept: 'puzzleReviewed',
    phase: 'end',
  });
  expect(
    puzzleQuery({ ...live, viewingHistory: true }, { ...live, index: 3 })
  ).toEqual({
    concept: 'puzzleReviewed',
    phase: 'step',
  });
});
