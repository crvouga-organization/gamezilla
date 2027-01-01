import { expect, test } from 'bun:test';
import { reachOf } from '@platform/sync-engine-client/push-lists';
import { describeQueryStatements } from '@platform/sync-engine-snapshots-client/query-statements';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';

const settledGame = {
  id: 'game-1',
  white_id: 'ada',
  black_id: 'bob',
  outcome: 'white',
  deleted_at: null,
};

const rating = {
  id: 'r-1',
  owner_id: 'ada',
  speed: 'blitz',
  rating: 1516,
  deleted_at: null,
};

const archived = {
  id: 'game-1',
  white_id: 'ada',
  black_id: 'bob',
  meta: 1,
  payload: 'encoded',
  deleted_at: null,
};

test('archiving a finished online match alongside the game row feeds chessMultiplayerSession without refetching', async () => {
  await describeQueryStatements(multiplayerSessionQuery);
  expect(
    reachOf(
      multiplayerSessionQuery,
      {
        tables: [
          'chess_multiplayer_games',
          'chess_multiplayer_ratings',
          'match_history',
          'match_history_extra_seats',
        ],
        rows: {
          chess_multiplayer_games: [settledGame],
          chess_multiplayer_ratings: [rating],
          match_history: [archived],
        },
      },
      { actorId: 'ada' }
    )
  ).toBe('fed');
});

test('missing game row images still wake chessMultiplayerSession immediately', async () => {
  await describeQueryStatements(multiplayerSessionQuery);
  expect(
    reachOf(
      multiplayerSessionQuery,
      {
        tables: ['chess_multiplayer_games', 'match_history'],
        rows: { match_history: [archived] },
      },
      { actorId: 'ada' }
    )
  ).toBe('lacking');
});

test('an out-of-band match_history-only push is deferred until the next stamp check', async () => {
  await describeQueryStatements(multiplayerSessionQuery);
  expect(
    reachOf(
      multiplayerSessionQuery,
      {
        tables: ['match_history'],
        rows: { match_history: [archived] },
      },
      { actorId: 'ada' }
    )
  ).toBe('later');
});
