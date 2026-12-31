import { expect, test } from 'bun:test';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { referencedGame } from '../src/game-session-ui';

const cancelled = {
  ...newGameSession({
    id: 'cancelled-game',
    creator: 'alice',
    position: 'start',
  }),
  status: 'cancelled' as const,
  revision: 3,
};

test('a new game right after a cancel names the cancelled game, as the screen does', () => {
  expect(referencedGame({ current: null, cancelled }, 'create')).toEqual({
    gameId: 'cancelled-game',
    revision: 3,
  });
});

test('a choice about the game itself never names a cancelled game', () => {
  expect(referencedGame({ current: null, cancelled }, 'ready')).toEqual({
    gameId: null,
    revision: 0,
  });
});

test('a game on the screen is named for every choice', () => {
  const live = { ...cancelled, status: 'active' as const };
  expect(referencedGame({ current: live, cancelled: null }, 'create')).toEqual({
    gameId: 'cancelled-game',
    revision: 3,
  });
});
