import { expect, test } from 'bun:test';
import {
  type AttemptLibrary,
  chooseAttemptOpening,
  readAttemptLibrary,
} from '@product/game-puzzle-shared/attempt-library';
import {
  FIRST_DAILY_DAY,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import {
  dailyWorld,
  EDITIONS,
  PERFECT,
  revisionOf,
  time,
  WALK,
} from './daily-world';

const { db, solve } = dailyWorld();

const DAY = FIRST_DAILY_DAY + 1;
const FROM = DAY * UTC_DAY_MS;
const ONE_STEP = [{ action: 'step' }];

const opening = (play: AttemptLibrary, startedFrom?: number) =>
  chooseAttemptOpening({
    content: { documents: [], drafts: [], revisions: EDITIONS },
    play,
    game: WALK,
    revisionId: revisionOf('two'),
    packRevisionId: revisionOf('pack'),
    startedFrom,
  });

test('a try left open before the day does not become the daily try', async () => {
  await solve({
    attempt: 'old',
    puzzle: 'two',
    from: time(DAY - 1, '23:59:59.000'),
    steps: ONE_STEP,
  });
  const play = await readAttemptLibrary(db());
  expect(opening(play, FROM)).toEqual({ kind: 'start' });
  expect(opening(play)).toEqual({ kind: 'resume', attemptId: 'old' });
});

test('the newest try begun on the day is the one that continues', async () => {
  for (const [attempt, clock] of [
    ['first', '00:00:00.000'],
    ['second', '10:00:00.000'],
  ] as const)
    await solve({
      attempt,
      puzzle: 'two',
      from: time(DAY, clock),
      steps: ONE_STEP,
    });
  const play = await readAttemptLibrary(db());
  expect(opening(play, FROM)).toEqual({
    kind: 'resume',
    attemptId: 'second',
  });
  const onlyFirst = play.attempts.filter((row) => row.id === 'first');
  expect(opening({ ...play, attempts: onlyFirst }, FROM)).toEqual({
    kind: 'resume',
    attemptId: 'first',
  });
});

test('a try that does not say when it began can still continue', async () => {
  await solve({
    attempt: 'old',
    puzzle: 'two',
    from: time(DAY - 1, '10:00:00.000'),
    steps: ONE_STEP,
  });
  const play = await readAttemptLibrary(db());
  const attempts = play.attempts.map((row) => ({ ...row, created_at: null }));
  expect(opening({ ...play, attempts }, FROM)).toEqual({
    kind: 'resume',
    attemptId: 'old',
  });
});

test('a solved daily puzzle opens as a new try', async () => {
  await solve({
    attempt: 'done',
    puzzle: 'two',
    from: time(DAY, '10:00:00.000'),
    steps: PERFECT,
  });
  expect(opening(await readAttemptLibrary(db()), FROM)).toEqual({
    kind: 'start',
  });
});
