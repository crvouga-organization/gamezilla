import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { updateDraft } from '@product/game-session-client/use-bot-draft';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import {
  gameSessionPersonSide,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import fc from 'fast-check';

const SIDES = ['white', 'black', 'red', 'blue'] as const;
const rules: GameRules = {
  id: 'counting',
  sides: SIDES,
  initial: () => 'count:0',
  recognizes: (position) => position.startsWith('count:'),
  play: () => null,
  replay: () => 'count:0',
  legal: () => ['next'],
  canWin: () => true,
  moves: () => [],
};
const games = createTurnGames([
  {
    rules,
    capabilities: {
      'vs-bot': {
        bots: {
          difficulties: ['easy', 'medium', 'hard'],
          choose: () => 'next',
        },
      },
    },
  },
]);

type Changes = readonly GameSessionInput[];

function previewOf(seats: 2 | 4) {
  return (changes: Changes) =>
    changes.reduce(
      (game, input) =>
        configuredGameSession(
          game,
          { ...input, gameId: game.id, revision: game.revision },
          'alice',
          games
        ).game,
      newGameSession({
        id: 'draft',
        creator: 'alice',
        mode: 'vs-bot',
        position: 'count:0',
        sides: SIDES.slice(0, seats),
      })
    );
}

const take = (side: (typeof SIDES)[number]) =>
  ({ operation: 'take', side }) as const;
const easy = (side: (typeof SIDES)[number]) =>
  ({ operation: 'difficulty', side, difficulty: 'easy' }) as const;

test.each([
  [2, ['black', 'white', 'black', 'white'], [easy('black')]],
  [2, ['black', 'white', 'black'], [easy('black'), take('black')]],
  [
    4,
    ['black', 'red', 'blue', 'red'],
    [easy('black'), easy('red'), easy('blue'), take('red')],
  ],
] as const)(
  'trying sides in turn leaves only the last one to send (%i seats, %j)',
  (seats, tried, left) => {
    const preview = previewOf(seats);
    const start: Changes = SIDES.slice(1, seats).map(easy);
    const drafted = tried.reduce<Changes>(
      (changes, side) => updateDraft(changes, take(side), preview),
      start
    );
    expect(drafted).toEqual([...left]);
  }
);

const change = fc.oneof(
  fc.record({
    operation: fc.constant('take' as const),
    side: fc.constantFrom(...SIDES),
  }),
  fc.record({
    operation: fc.constant('difficulty' as const),
    side: fc.constantFrom(...SIDES),
    difficulty: fc.constantFrom('easy' as const, 'hard' as const),
  }),
  fc.record({
    operation: fc.constant('clock' as const),
    minutes: fc.constantFrom(3, 5),
    increment: fc.constantFrom(0, 2),
  }),
  fc.constant({ operation: 'untimed' as const }),
  fc.constant({ operation: 'swap' as const })
);

test('a shortened draft sets up the same table as every press in order', async () => {
  const preview = previewOf(4);
  await assertProperty(
    'drafted table',
    fc.property(fc.array(change, { maxLength: 24 }), (presses) => {
      let drafted: Changes = [];
      let every: Changes = [];
      for (const press of presses) {
        const own = gameSessionPersonSide(preview(every), 'alice');
        if (press.operation === 'difficulty' && press.side === own) continue;
        drafted = updateDraft(drafted, press, preview);
        every = [...every, press];
      }
      expect({ ...preview(drafted), revision: 0 }).toEqual({
        ...preview(every),
        revision: 0,
      });
      expect(drafted.length).toBeLessThanOrEqual(every.length);
    })
  );
});
