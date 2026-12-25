import { describe, expect, test } from 'bun:test';
import {
  standingsByScore,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';

const TABLE = ['white', 'black', 'red', 'blue'] as const;
const POINTS: Readonly<Record<GameSide, number>> = {
  white: 12,
  black: 3,
  red: 26,
  blue: 3,
};

const places = (
  standings: readonly { readonly side: GameSide; readonly place: number }[]
) => standings.map(({ side, place }) => `${place} ${side}`);

describe('a table that ended early, with nobody the winner', () => {
  test('ranks everyone by the score as it stood, equal scores together', () => {
    const lowest = standingsByScore({
      winner: null,
      sides: TABLE,
      score: (side) => POINTS[side],
      best: 'lowest',
    });
    expect(places(lowest)).toEqual(['1 black', '1 blue', '3 white', '4 red']);
    expect(lowest.map(({ score }) => score)).toEqual(['3', '3', '12', '26']);
  });

  test('puts everyone level in a game without a score', () => {
    expect(places(standingsFromWinner(null, TABLE))).toEqual([
      '1 white',
      '1 black',
      '1 red',
      '1 blue',
    ]);
  });
});

describe('a table that was won', () => {
  test('puts the winner first even when another score is better', () => {
    const highest = standingsByScore({
      winner: 'white',
      sides: TABLE,
      score: (side) => POINTS[side],
      best: 'highest',
    });
    expect(places(highest)).toEqual(['1 white', '2 red', '3 black', '3 blue']);
  });

  test('puts everyone else level behind the winner without a score', () => {
    expect(places(standingsFromWinner('black', ['white', 'black']))).toEqual([
      '1 black',
      '2 white',
    ]);
  });
});
