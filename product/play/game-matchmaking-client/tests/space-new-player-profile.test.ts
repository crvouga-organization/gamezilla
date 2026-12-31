import { expect, test } from 'bun:test';
import { reachOf } from '@platform/sync-engine-client/push-lists';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';

const game = {
  id: 'game-1',
  white_id: 'ada',
  black_id: 'visitor',
  outcome: 'ongoing',
  deleted_at: null,
};

// regression: a-new-space-game-brings-its-players-profiles
test('a game that starts in a space makes the space ask for its new players again', () => {
  expect(
    reachOf(
      multiplayerSpaceQuery,
      {
        tables: ['chess_multiplayer_games', 'chess_multiplayer_players'],
        rows: {
          chess_multiplayer_games: [game],
          chess_multiplayer_players: [
            { id: 'p-1', owner_id: 'ada', game_id: 'game-1', deleted_at: null },
          ],
        },
      },
      { actorId: 'ada' }
    )
  ).toBe('lacking');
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
