import { expect, test } from 'bun:test';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomModule,
  SeedMatchRoom,
} from '@product/game-matchmaking-shared/match-room';
import { SeatControlChanged } from '@product/game-matchmaking-shared/simulation-execution';

const GAME: MatchRoomGame = {
  id: 'seed-match',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'fen:0',
  pgn: '',
  revision: 0,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  paused_at_ms: null,
};

const hashA = 'a'.repeat(64);
const hashB = 'b'.repeat(64);
const alice = {
  ownerId: 'alice',
  clientId: 'phone',
  tokenHash: hashA,
  epoch: 2,
};
const bob = {
  ownerId: 'bob',
  clientId: 'tablet',
  tokenHash: hashB,
  epoch: 3,
};
const seed = SeedMatchRoom({ game: GAME, controls: [alice, bob] });

test('only the room service can seed a game and seat controls atomically', () => {
  for (const caller of ['alice', 'bob', 'guest', ROOM_PRESENCE_IDENTITY]) {
    expect(
      matchRoomModule.decide(
        {},
        { id: 'seed-deny', ts: 1, payload: seed },
        caller
      ).ok
    ).toBe(false);
  }
  expect(
    matchRoomModule.decide(
      {},
      { id: 'seed-1', ts: 1, payload: seed },
      ROOM_SERVICE_IDENTITY
    )
  ).toEqual({
    ok: true,
    events: [
      MultiplayerGameChanged(GAME),
      SeatControlChanged(alice),
      SeatControlChanged(bob),
    ],
  });
});

test('a late seed fills missing controls and preserves newer game and seat state', () => {
  const live = matchRoomModule.reduce(
    matchRoomModule.reduce(
      {},
      MultiplayerGameChanged({ ...GAME, revision: 5 })
    ),
    SeatControlChanged({ ...alice, epoch: 4 })
  );
  expect(
    matchRoomModule.decide(
      live,
      { id: 'seed-race', ts: 2, payload: seed },
      ROOM_SERVICE_IDENTITY
    )
  ).toEqual({ ok: true, events: [SeatControlChanged(bob)] });
});

test('seeding rejects outsiders and invalid seat controls', () => {
  expect(
    matchRoomModule.decide(
      {},
      {
        id: 'seed-outsider',
        ts: 1,
        payload: SeedMatchRoom({
          game: GAME,
          controls: [{ ...alice, ownerId: 'mallory' }],
        }),
      },
      ROOM_SERVICE_IDENTITY
    ).ok
  ).toBe(false);
  for (const badControls of [
    [],
    [alice, { ...alice, epoch: 3 }],
    [
      alice,
      bob,
      { ...alice, ownerId: 'carol' },
      { ...bob, ownerId: 'dave' },
      { ...alice, ownerId: 'eve' },
    ],
    [{ ...alice, tokenHash: 'raw-token' }],
    [{ ...alice, ownerId: '__proto__' }],
  ]) {
    expect(
      SeedMatchRoom.is({
        type: SeedMatchRoom.type,
        payload: { game: GAME, controls: badControls },
      })
    ).toBe(false);
  }
});
