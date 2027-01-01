import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  MatchMoveApplied,
  type MatchMoveAppliedPayload,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';

const GAME: MatchRoomGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'position',
  pgn: '',
  revision: 1,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  paused_at_ms: null,
};

const MOVE: MatchMoveAppliedPayload = {
  id: GAME.id,
  revision: 2,
  fen: 'next-position',
  pgnDelta: 'e5',
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
};

const { mayWait, keepers } = present(
  matchRoomModule.groupedSaves,
  'grouped saves of a match'
);

function showing(game: MatchRoomGame) {
  return matchRoomModule.reduce(
    matchRoomModule.initial(),
    MultiplayerGameChanged(game)
  );
}

describe('a match saves its moves in groups', () => {
  test('while the game goes on', () => {
    expect(mayWait(MatchMoveApplied(MOVE))).toBe(true);
  });

  test.each(['white', 'black', 'red', 'blue', 'draw', 'aborted'] as const)(
    'but a move that ends it with %s is saved at once',
    (outcome) => {
      expect(mayWait(MatchMoveApplied({ ...MOVE, outcome }))).toBe(false);
    }
  );

  test('and so is everything that is no move', () => {
    expect(mayWait(MultiplayerGameChanged(GAME))).toBe(false);
  });
});

describe('the moves of a match are kept', () => {
  test('by its two players', () => {
    expect([...keepers(showing(GAME))].sort()).toEqual(['alice', 'bob']);
  });

  test('by all four of a game for four', () => {
    const four = { ...GAME, red_id: 'carol', blue_id: 'dan' };
    expect([...keepers(showing(four))].sort()).toEqual([
      'alice',
      'bob',
      'carol',
      'dan',
    ]);
  });

  test('by nobody before the match is known', () => {
    expect(keepers(matchRoomModule.initial())).toEqual([]);
  });
});

test('out-of-order, duplicate or skipped move deltas cannot rewrite the match history', () => {
  const afterTwo = matchRoomModule.reduce(
    showing(GAME),
    MatchMoveApplied(MOVE)
  );
  for (const revision of [1, 2, 4]) {
    const outOfOrder = MatchMoveApplied({
      ...MOVE,
      revision,
      fen: 'other-position',
    });
    expect(matchRoomModule.reduce(afterTwo, outOfOrder)).toBe(afterTwo);
  }
});

test('only explicitly casual matches can delay saving a move', () => {
  const mayGroupIn = present(
    matchRoomModule.groupedSaves?.mayGroupIn,
    'match stakes gate'
  );
  expect(mayGroupIn(showing({ ...GAME, stakes: 'casual' }))).toBe(true);
  expect(mayGroupIn(showing(GAME))).toBe(false);
  expect(mayGroupIn(matchRoomModule.initial())).toBe(false);
  for (const stakes of ['rated', 'unknown', null]) {
    const state = showing({ ...GAME, stakes });
    expect(mayGroupIn(state)).toBe(false);
    expect([...keepers(state)].sort()).toEqual(['alice', 'bob']);
  }
});
