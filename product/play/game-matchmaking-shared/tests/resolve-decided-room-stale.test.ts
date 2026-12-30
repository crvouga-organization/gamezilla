import { describe, expect, test } from 'bun:test';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type { CommandDecision } from '@product/game-matchmaking-shared/prepare-game-command';
import { resolveDecidedRoom } from '@product/game-matchmaking-shared/prepare-game-command';

const ONGOING: MultiplayerGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'turn:2',
  pgn: '',
  revision: 2,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: 0,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

describe('resolveDecidedRoom', () => {
  test('a room decision prepared before the game ended is not reused once the stored game is over', () => {
    const preparedDecision: CommandDecision = {
      game: { ...ONGOING, revision: 1 },
      decidedInRoom: true,
    };
    const storedAborted: MultiplayerGame = {
      ...ONGOING,
      revision: 2,
      turn: '',
      outcome: 'aborted',
      reason: 'abort',
    };
    expect(
      resolveDecidedRoom(preparedDecision, storedAborted, 'move')
    ).toBeUndefined();
  });

  test('a prepared non-move decision is still honoured as a no-op once the stored game is over', () => {
    const preparedDecision: CommandDecision = {
      game: { ...ONGOING, revision: 1 },
      decidedInRoom: true,
    };
    const storedAborted: MultiplayerGame = {
      ...ONGOING,
      revision: 2,
      turn: '',
      outcome: 'aborted',
      reason: 'abort',
    };
    expect(
      resolveDecidedRoom(preparedDecision, storedAborted, 'offer-draw')
    ).toEqual({ game: storedAborted, decidedInRoom: true });
  });

  test('a room decision is still reused while the stored game is ongoing', () => {
    const preparedDecision: CommandDecision = {
      game: { ...ONGOING, revision: 2 },
      decidedInRoom: true,
    };
    expect(resolveDecidedRoom(preparedDecision, ONGOING, 'move')).toBe(
      preparedDecision
    );
  });
});
