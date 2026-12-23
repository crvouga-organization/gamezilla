import { describe, expect, test } from 'bun:test';
import type { TurnHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import {
  WORD_TILES_3_HARNESS_GAME,
  WORD_TILES_4_HARNESS_GAME,
  WORD_TILES_HARNESS_GAME,
} from '@libs/word-tiles-harness-ts/word-tiles-harness-game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type GameWinner,
  gameSides,
} from '@pkgs/turn-game-shared-ts/game-rules';

type Results = {
  readonly game: TurnHarnessGame;
  readonly told: readonly GameWinner[];
  readonly refused: readonly unknown[];
};

const GAMES: readonly Results[] = [
  {
    game: WORD_TILES_HARNESS_GAME,
    told: ['white', 'black', 'draw'],
    refused: ['red', [], ['white'], ['white', 'black']],
  },
  {
    game: WORD_TILES_3_HARNESS_GAME,
    told: [
      'red',
      'draw',
      ['white', 'black'],
      ['white', 'red'],
      ['black', 'red'],
    ],
    refused: [
      'blue',
      ['red'],
      ['red', 'white'],
      ['white', 'white'],
      ['white', 'blue'],
      ['white', 'black', 'red'],
    ],
  },
  {
    game: WORD_TILES_4_HARNESS_GAME,
    told: [
      'blue',
      'draw',
      ['white', 'blue'],
      ['white', 'black', 'red'],
      ['black', 'red', 'blue'],
    ],
    refused: [
      'green',
      ['blue', 'red'],
      ['white', 'green'],
      ['white', 'black', 'black'],
      ['white', 'black', 'red', 'blue'],
      'white,red',
    ],
  },
];

function recordOf({ shared }: TurnHarnessGame, outcome: GameWinner): string {
  const { rules } = shared.turnGame;
  const history = present(shared.capabilities.history, 'history');
  return history.record(rules.initial(), '', {
    participants: gameSides(rules).map((name) => ({ name, rating: null })),
    outcome,
    reason: 'six scoreless turns',
    timeControl: null,
  });
}

for (const { game, told, refused } of GAMES)
  describe(game.label, () => {
    const read = present(game.readRecord, 'the record reader');

    test.each(told.map((outcome) => ({ outcome })))(
      'a record won by $outcome is read back as won by exactly them',
      ({ outcome }) => {
        expect(read(recordOf(game, outcome)).result).toEqual(outcome);
      }
    );

    test.each(refused.map((outcome) => ({ outcome })))(
      'a record giving the result $outcome is refused',
      ({ outcome }) => {
        const record = recordOf(game, 'white');
        const unreadable = record.replace(
          '"outcome":"white"',
          `"outcome":${JSON.stringify(outcome)}`
        );
        expect(unreadable).not.toBe(record);
        expect(() => read(unreadable)).toThrow(
          'the word tiles record is malformed'
        );
      }
    );
  });
