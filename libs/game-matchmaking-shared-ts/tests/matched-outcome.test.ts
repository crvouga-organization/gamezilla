import { expect, test } from 'bun:test';
import { isFinished } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  FINISHED_OUTCOMES,
  matchedOutcome,
  outcomeFits,
  outcomesWonBy,
  winnersOf,
} from '@libs/game-matchmaking-shared-ts/matched-outcome';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  FOUR_SEAT_OUTCOMES,
  MALFORMED_OUTCOMES,
  OUTCOME_TABLES,
} from './outcome-tables';

function waysToWin(seats: readonly GameSide[]): readonly GameSide[][] {
  return Array.from({ length: 2 ** seats.length - 1 }, (_, index) =>
    seats.filter((_side, seat) => ((index + 1) >> seat) % 2 === 1)
  );
}

test.each(OUTCOME_TABLES)(
  'every way to win with the seats $seats has one outcome that names exactly its winners',
  ({ seats, outcomes }) => {
    const built = waysToWin(seats).map((winners) => {
      const outcome = matchedOutcome(winners, seats);
      const everybody = winners.length === seats.length;
      expect<string>(outcome).toBe(everybody ? 'draw' : winners.join(','));
      expect(winnersOf(outcome)).toEqual(everybody ? [] : winners);
      expect(matchedOutcome([...winners].reverse(), seats)).toBe(outcome);
      expect(outcomeFits(outcome, seats)).toBe(true);
      return outcome;
    });
    expect<string[]>(built.toSorted()).toEqual(outcomes.toSorted());
  }
);

test('rules that already answer with one side or a draw keep that outcome', () => {
  const seats = ['white', 'black', 'red'] as const;
  expect(matchedOutcome('red', seats)).toBe('red');
  expect(matchedOutcome('draw', seats)).toBe('draw');
});

test('no outcome is built for an empty seat, a seat named twice or no winner', () => {
  const seats = ['white', 'black', 'red'] as const;
  for (const winners of [
    [],
    ['white', 'white'],
    ['blue'],
    ['white', 'blue'],
    'blue',
  ] as const)
    expect(() => matchedOutcome(winners, seats)).toThrow('seats of the game');
});

test('only a victory has winners and only a finished game has a result', () => {
  expect(FINISHED_OUTCOMES.toSorted()).toEqual(
    expect.arrayContaining(FOUR_SEAT_OUTCOMES.toSorted())
  );
  expect(FINISHED_OUTCOMES).toHaveLength(FOUR_SEAT_OUTCOMES.length);
  for (const outcome of FOUR_SEAT_OUTCOMES)
    expect(isFinished(outcome)).toBe(true);
  for (const outcome of [...MALFORMED_OUTCOMES, 'ongoing', 'aborted', null, 1])
    expect(isFinished(outcome)).toBe(false);
  for (const outcome of [...MALFORMED_OUTCOMES, 'ongoing', 'aborted', 'draw'])
    expect(winnersOf(outcome)).toEqual([]);
});

test('a side wins exactly the outcomes that name it', () => {
  expect(outcomesWonBy('red').toSorted()).toEqual([
    'black,red',
    'black,red,blue',
    'red',
    'red,blue',
    'white,black,red',
    'white,red',
    'white,red,blue',
  ]);
  for (const side of ['white', 'black', 'red', 'blue'] as const)
    expect<string[]>(outcomesWonBy(side).toSorted()).toEqual(
      FOUR_SEAT_OUTCOMES.filter((outcome) =>
        outcome.split(',').includes(side)
      ).toSorted()
    );
});
