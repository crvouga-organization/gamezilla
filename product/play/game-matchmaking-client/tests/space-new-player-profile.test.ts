import { expect, test } from 'bun:test';
import { reachOf } from '@platform/sync-engine-client/push-lists';
import { multiplayerSpaceQuery } from '@product/match-projection-shared/multiplayer-space-query';

const game = {
  id: 'game-1',
  white_id: 'ada',
  black_id: 'visitor',
  outcome: 'ongoing',
  deleted_at: null,
};

const newGame = {
  tables: ['chess_multiplayer_games', 'chess_multiplayer_players'],
  rows: {
    chess_multiplayer_games: [game],
    chess_multiplayer_players: [
      { id: 'p-1', owner_id: 'ada', game_id: 'game-1', deleted_at: null },
    ],
  },
};

// regression: a-new-space-game-brings-its-players-profiles
test('a game that starts in a space makes the space ask for its new players again', () => {
  expect(reachOf(multiplayerSpaceQuery, newGame, { actorId: 'ada' })).toBe(
    'lacking'
  );
});

test('the room refreshes player profiles once even when the host also gets a personal update', () => {
  const reach = (actorId: string, pushTopic: string) =>
    reachOf(multiplayerSpaceQuery, newGame, { actorId, pushTopic });
  expect(reach('ada', 'room:friday-chess')).toBe('lacking');
  expect(reach('visitor', 'room:friday-chess')).toBe('lacking');
  expect(reach('ada', 'user:ada')).toBe('fed');
});

test('a move in a game the space already shows feeds it without asking again', () => {
  expect(
    reachOf(
      multiplayerSpaceQuery,
      {
        tables: ['chess_multiplayer_games'],
        rows: { chess_multiplayer_games: [{ ...game, revision: 1 }] },
      },
      { actorId: 'ada' }
    )
  ).toBe('fed');
});
