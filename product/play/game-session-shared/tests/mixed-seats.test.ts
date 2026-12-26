import { expect, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import {
  type GameSession,
  type GameSessionSide,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { bots, rules } from './reference-game';

const games = createTurnGames([
  {
    rules,
    capabilities: {
      'vs-human': {},
      'vs-bot': { bots: { ...bots, difficulties: ['easy', 'hard'] } },
    },
  },
]);
const table = newGameSession({
  creator: 'alice',
  id: 'table',
  mode: 'vs-human',
  position: rules.initial(),
  sides: ['white', 'black', 'red', 'blue'],
});
function assign(
  game: GameSession,
  side: GameSessionSide,
  difficulty: 'easy' | 'medium' | 'hard',
  catalog = games
) {
  return configuredGameSession(
    game,
    {
      gameId: game.id,
      revision: game.revision,
      operation: 'difficulty',
      side,
      difficulty,
    },
    game.creator,
    catalog
  );
}
test('friends keep two seats and can change one bot without affecting another', () => {
  const first = assign({ ...table, ready: ['white'] }, 'red', 'hard').game;
  expect(first.ready).toEqual([]);
  const both = assign(first, 'blue', 'easy').game;
  expect(both).toMatchObject({
    red: { kind: 'bot' },
    blue: { kind: 'bot' },
    difficulty: { red: 'hard', blue: 'easy' },
    revision: 2,
  });
  expect(assign(both, 'black', 'easy').game).toBe(both);
  expect(assign(both, 'blue', 'hard').game.difficulty).toMatchObject({
    red: 'hard',
    blue: 'hard',
  });
  const opened = configuredGameSession(
    both,
    {
      operation: 'open',
      side: 'red',
      gameId: both.id,
      revision: both.revision,
    },
    'alice',
    games
  ).game;
  expect(opened.red.kind).toBe('open');
  expect(assign(opened, 'black', 'easy').game.black.kind).toBe('bot');
});
test('only open seats and supported strengths can be assigned', () => {
  expect(assign(table, 'white', 'hard').game).toBe(table);
  expect(assign(table, 'red', 'medium').game).toBe(table);
  const reserved = {
    ...table,
    tournamentSeats: ['alice', 'bob', 'cal', 'dan'],
  };
  expect(assign(reserved, 'red', 'hard').game).toBe(reserved);
  const peopleOnly = createTurnGames([
    { rules, capabilities: { 'vs-human': {} } },
  ]);
  expect(assign(table, 'red', 'hard', peopleOnly).game).toBe(table);
  const fixed = createTurnGames([
    { rules, capabilities: { 'vs-human': {}, 'vs-bot': { bots } } },
  ]);
  expect(assign(table, 'red', 'medium', fixed).game.red.kind).toBe('bot');
});
