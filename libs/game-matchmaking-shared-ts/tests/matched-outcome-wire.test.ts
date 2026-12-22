import { expect, test } from 'bun:test';
import {
  MatchMoveApplied,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomGameSchema,
  matchRoomModule,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import {
  FOUR_SEAT_OUTCOMES,
  MALFORMED_OUTCOMES,
  OUTCOME_TABLES,
} from './outcome-tables';

function roomGame(seats: number, outcome: string) {
  return {
    id: 'shared-match',
    white_id: 'alice',
    black_id: 'bob',
    red_id: seats > 2 ? 'carol' : null,
    blue_id: seats > 3 ? 'dave' : null,
    fen: 'position',
    pgn: '',
    revision: 3,
    turn: outcome === 'ongoing' ? 'alice' : '',
    outcome,
    reason: null,
    paused_at_ms: null,
  };
}

function publish(state: RoomState, payload: unknown) {
  const result = matchRoomModule.decide(
    state,
    {
      id: 'delivery',
      ts: 0,
      payload: { type: MultiplayerGameChanged.type, payload },
    },
    ROOM_SERVICE_IDENTITY
  );
  return Promise.resolve(result).then((decided) =>
    decided.ok
      ? decided.events.reduce(
          (current, event) => matchRoomModule.reduce(current, event),
          state
        )
      : null
  );
}

test.each(OUTCOME_TABLES)(
  'the room carries exactly the outcomes a game with the seats $seats can have',
  async ({ seats, outcomes }) => {
    const allowed = [...outcomes, 'ongoing', 'aborted'];
    const told = new Set([
      ...allowed,
      ...FOUR_SEAT_OUTCOMES,
      ...MALFORMED_OUTCOMES,
    ]);
    const accepted: string[] = [];
    for (const outcome of told) {
      const game = roomGame(seats.length, outcome);
      const valid = MultiplayerGameChanged.validatePayload(game);
      const state = await publish({}, game);
      expect([outcome, state !== null]).toEqual([outcome, valid]);
      if (state === null) continue;
      expect<string | undefined>(matchRoomGame(state)?.outcome).toBe(outcome);
      accepted.push(outcome);
    }
    expect(accepted.toSorted()).toEqual(allowed.toSorted());
  }
);

function moveTo(outcome: string) {
  return {
    type: MatchMoveApplied.type,
    payload: {
      id: 'shared-match',
      revision: 4,
      fen: 'final-position',
      pgnDelta: 'last',
      turn: '',
      outcome,
      reason: 'lowest score',
    },
  };
}

test('the move that ends a game carries everybody who shares the victory', async () => {
  const before = await publish({}, roomGame(4, 'ongoing'));
  const after = matchRoomModule.reduce(before ?? {}, moveTo('white,red'));
  expect(matchRoomGame(after)).toMatchObject({
    outcome: 'white,red',
    revision: 4,
    turn: '',
  });
  for (const outcome of MALFORMED_OUTCOMES) {
    expect(MatchMoveApplied.is(moveTo(outcome))).toBe(false);
    const { outcome: field } = matchRoomGameSchema.shape;
    expect(field.safeParse(outcome).success).toBe(false);
  }
});

test('a move that names every seat as a winner never shows a result', async () => {
  const before = await publish({}, roomGame(3, 'ongoing'));
  const after = matchRoomModule.reduce(before ?? {}, moveTo('white,black,red'));
  expect(matchRoomGame(after)).toBeNull();
});
