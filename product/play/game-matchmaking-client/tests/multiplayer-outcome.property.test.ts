import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { matchVerdict } from '@product/game-matchmaking-client/multiplayer-outcome';
import { timeControlWords } from '@product/game-matchmaking-client/time-control-name';
import type { MultiplayerOutcome } from '@product/game-matchmaking-shared/game-state';
import { TIME_CONTROLS } from '@product/game-matchmaking-shared/time-control';
import fc from 'fast-check';

const SIDES = ['white', 'black', 'red', 'blue'] as const;
const outcome = fc.constantFrom<MultiplayerOutcome>(
  'ongoing',
  'draw',
  'aborted',
  ...SIDES
);
const SHARED: readonly [
  string,
  Record<(typeof SIDES)[number], 'won' | 'lost'>,
][] = [
  ['white,red', { white: 'won', black: 'lost', red: 'won', blue: 'lost' }],
  ['black,blue', { white: 'lost', black: 'won', red: 'lost', blue: 'won' }],
  ['white,black,red', { white: 'won', black: 'won', red: 'won', blue: 'lost' }],
  ['black,red,blue', { white: 'lost', black: 'won', red: 'won', blue: 'won' }],
];

describe('the match verdict', () => {
  test('a watcher and a game without a result are never told they won or lost', () => {
    assertProperty(
      'watchers and unfinished games',
      fc.property(outcome, fc.constantFrom(...SIDES), (ended, side) => {
        const view = matchVerdict({ outcome: ended }, null);
        if (ended === 'ongoing' || ended === 'aborted') {
          const expected = ended === 'aborted' ? 'aborted' : 'pending';
          expect(view).toBe(expected);
          expect(matchVerdict({ outcome: ended }, side)).toBe(expected);
        } else
          expect(view).toBe(ended === 'draw' ? 'observedDraw' : 'observed');
      })
    );
  });

  test('a side won exactly when the game names it, lost when it names another, and drew a draw', () => {
    assertProperty(
      'verdict by outcome',
      fc.property(
        fc.constantFrom(...SIDES),
        fc.constantFrom(...SIDES),
        (winner, side) => {
          expect(matchVerdict({ outcome: winner }, side)).toBe(
            winner === side ? 'won' : 'lost'
          );
          expect(matchVerdict({ outcome: 'draw' }, side)).toBe('drawn');
        }
      )
    );
  });

  test('a side handed to a computer player lost, whoever the game names', () => {
    for (const outcome of ['draw', ...SIDES] as const)
      expect(matchVerdict({ outcome, stand_ins: 'red' }, 'red')).toBe('lost');
    expect(matchVerdict({ outcome: 'draw', stand_ins: 'red' }, 'white')).toBe(
      'drawn'
    );
    expect(matchVerdict({ outcome: 'white', stand_ins: 'red' }, null)).toBe(
      'observed'
    );
  });
});

test.each(SHARED)('%s was won by exactly the sides it names', (ended, told) => {
  for (const side of SIDES)
    expect(matchVerdict({ outcome: 'draw', winners: ended }, side)).toBe(
      told[side]
    );
});

describe('a time control in plain words', () => {
  test('every clock the platform offers is said without its shorthand', () => {
    for (const control of TIME_CONTROLS) {
      const words = timeControlWords(control.id);
      expect(words).not.toBe('');
      expect(words).not.toContain('+0');
      expect(words).not.toMatch(/^\d+\+\d+$/);
    }
  });

  test('minutes alone, minutes and the seconds a move adds, and nothing for none', () => {
    expect(timeControlWords('5+0')).toBe('5 min');
    expect(timeControlWords('5+3')).toBe('5 min + 3 sec');
    expect(timeControlWords('15+10')).toBe('15 min + 10 sec');
    expect(timeControlWords(null)).toBe('');
    expect(timeControlWords(undefined)).toBe('');
  });
});
