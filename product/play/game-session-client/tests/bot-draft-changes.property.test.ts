import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { withDraftChange } from '@product/game-session-client/bot-draft-changes';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import {
  GAME_SESSION_SIDES,
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import fc from 'fast-check';
import { raceRules } from './tournament-controls-fixture';

const LEVELS = ['easy', 'medium', 'hard'] as const;
const rules = createTurnGames([
  {
    rules: raceRules,
    capabilities: { 'vs-bot': { bots: { difficulties: LEVELS } } },
  },
]);

function gameFrom(changes: readonly GameSessionInput[], sides: number) {
  const table = newGameSession({
    id: 'draft',
    creator: 'alice',
    mode: 'vs-bot',
    position: raceRules.initial(),
    sides: GAME_SESSION_SIDES.slice(0, sides),
  });
  return changes.reduce<GameSession>(
    (game, input) =>
      configuredGameSession(
        game,
        { ...input, gameId: game.id, revision: game.revision },
        'alice',
        rules
      ).game,
    table
  );
}

function agreed(game: GameSession) {
  return {
    clock: [game.minutes, game.increment],
    seats: game.sides.map((side) => [
      side,
      game[side].kind,
      game[side].kind === 'bot' ? game.difficulty[side] : null,
    ]),
  };
}

const draftOf = (inputs: readonly GameSessionInput[], sides: number) =>
  inputs.reduce<readonly GameSessionInput[]>(
    (changes, input) => withDraftChange(changes, input, sides),
    []
  );

const anyInput = fc.oneof<fc.Arbitrary<GameSessionInput>[]>(
  fc.constant({ operation: 'swap' }),
  fc.constant({ operation: 'untimed' }),
  fc.record({
    operation: fc.constant('clock'),
    minutes: fc.constantFrom(3, 5, 10),
    increment: fc.constantFrom(0, 2),
  }),
  fc.record({
    operation: fc.constant('difficulty'),
    side: fc.constantFrom(...GAME_SESSION_SIDES),
    difficulty: fc.constantFrom(...LEVELS),
  })
);

test('leaving out undone choices never changes the game they add up to', () => {
  assertProperty(
    'bot-draft-changes',
    fc.property(
      fc.integer({ min: 2, max: 4 }),
      fc.array(anyInput, { maxLength: 24 }),
      (sides, inputs) => {
        const draft = draftOf(inputs, sides);
        expect(agreed(gameFrom(draft, sides))).toEqual(
          agreed(gameFrom(inputs, sides))
        );
        expect(draft.length).toBeLessThanOrEqual(inputs.length);
      }
    )
  );
});

test('going back and forth between two sides leaves one choice to send', () => {
  const press: GameSessionInput = { operation: 'swap' };
  expect(draftOf(Array(9).fill(press), 2)).toEqual([press]);
  expect(draftOf(Array(10).fill(press), 2)).toEqual([]);
  expect(draftOf(Array(9).fill(press), 4)).toEqual([press]);
});
