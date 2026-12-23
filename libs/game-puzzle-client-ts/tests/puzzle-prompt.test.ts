import { expect, test } from 'bun:test';
import { puzzleVoice } from '@libs/game-puzzle-client-ts/puzzle-prompt';

type Moment = Parameters<typeof puzzleVoice>[1];
const live: Moment = {
  id: 'p1',
  game: 'race',
  status: 'solving',
  index: 1,
  start: 1,
  multipleMoves: false,
  viewingHistory: false,
  hint: 'none',
  idea: false,
  topic: undefined,
  usedHint: false,
  failed: false,
  immediate: false,
  spectator: false,
  easy: false,
};
const easy: Moment = { ...live, easy: true };
const solved: Moment = { ...live, status: 'solved', index: 3 };
const wrong: Moment = { ...live, status: 'wrong', topic: 'mistake' };
const concept = (before: Moment | undefined, now: Moment, misses?: number) =>
  puzzleVoice(before, now, misses)?.query.concept;

test('a hard puzzle opens with an idea; an easy one is left to the player', () => {
  const loading: Moment = { ...live, status: 'loading' };
  expect(puzzleVoice(undefined, loading)).toBeUndefined();
  expect(puzzleVoice(undefined, solved)).toBeUndefined();
  expect(puzzleVoice(undefined, { ...live, spectator: true })).toBeUndefined();
  expect(puzzleVoice(loading, live)?.query).toEqual({
    concept: 'puzzleStarted',
    game: 'race',
  });
  expect(concept(live, { ...live, id: 'p2', game: 'grid' })).toBe(
    'puzzleStarted'
  );
  expect(concept(loading, easy)).toBe('observing');
  expect(puzzleVoice(live, live)).toBeUndefined();
});

test('correct steps are only remarked on in hard puzzles', () => {
  expect(concept(live, { ...live, index: 3 })).toBe('puzzleProgress');
  expect(concept(easy, { ...easy, index: 3 })).toBe('observing');
});

test('a hint the player asks for is always answered', () => {
  const hint: Moment = { ...easy, hint: 'highlight' };
  expect(puzzleVoice(easy, hint)?.query).toEqual({
    concept: 'puzzleHint',
    solution: false,
  });
  expect(puzzleVoice(hint, { ...hint, hint: 'solution' })?.query).toEqual({
    concept: 'puzzleHint',
    solution: true,
  });
  expect(
    concept(wrong, { ...live, status: 'revealed', hint: 'solution' })
  ).toBe('puzzleRevealed');
});

test('the idea answers the first press, before any hint is taken', () => {
  expect(puzzleVoice(easy, { ...easy, idea: true })?.query).toEqual({
    concept: 'puzzleHint',
    solution: false,
  });
  expect(puzzleVoice({ ...easy, idea: true }, easy)).toBeUndefined();
});

test('a line finished after a miss is never praised', () => {
  for (const before of [live, easy])
    expect(concept(before, { ...solved, failed: true }, 1)).toBe('observing');
});

test('misses: first explained on hard puzzles, second met with empathy, third offers the hint', () => {
  expect(puzzleVoice(live, wrong, 1)?.query).toEqual({
    concept: 'puzzleWrong',
    topic: 'mistake',
    game: 'race',
  });
  expect(concept(easy, { ...wrong, easy: true }, 1)).toBe('observing');
  expect(concept(live, wrong, 2)).toBe('puzzleStruggle');
  const stuck = puzzleVoice(live, wrong, 3);
  expect(stuck?.query.concept).toBe('puzzleStuck');
  expect(stuck?.pointAtHint).toBe(true);
  expect(concept(live, { ...wrong, usedHint: true }, 3)).toBe('observing');
  expect(concept(live, wrong, 4)).toBe('observing');
});

test('trying again, skipping and auto-advancing never talk', () => {
  expect(puzzleVoice(wrong, live, 1)).toBeUndefined();
  expect(concept(live, { ...live, status: 'skipped' })).toBe('observing');
  expect(concept(live, { ...solved, immediate: true })).toBe('observing');
});

test('a solve is celebrated when it took something, and left alone when easy', () => {
  expect(concept(easy, { ...solved, easy: true })).toBe('observing');
  expect(
    puzzleVoice(live, { ...solved, usedHint: true, multipleMoves: true }, 2)
      ?.query
  ).toEqual({
    concept: 'puzzleSolved',
    game: 'race',
    packComplete: false,
    retried: true,
    usedHint: true,
    multipleMoves: true,
  });
  expect(concept(easy, { ...solved, easy: true }, 2)).toBe('puzzleSolved');
  expect(puzzleVoice(live, { ...solved, spectator: true })).toBeUndefined();
  expect(puzzleVoice(solved, solved)).toBeUndefined();
});

test('seeking through history never congratulates a replay or calls a live position the end', () => {
  const start = { ...solved, index: live.start, viewingHistory: true };
  expect(puzzleVoice(solved, start)?.query).toEqual({
    concept: 'puzzleReviewed',
    phase: 'start',
  });
  expect(puzzleVoice(start, solved)?.query).toEqual({
    concept: 'puzzleReviewed',
    phase: 'end',
  });
  expect(
    puzzleVoice({ ...live, viewingHistory: true }, { ...live, index: 3 })?.query
  ).toEqual({ concept: 'puzzleReviewed', phase: 'step' });
});
