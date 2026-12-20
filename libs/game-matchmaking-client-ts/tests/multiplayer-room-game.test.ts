import { expect, test } from 'bun:test';
import {
  awaitsMatchRoom,
  matchingMultiplayerRoomGame,
} from '@libs/game-matchmaking-client-ts/multiplayer-room-game';
import type { MatchRoomGame } from '@libs/game-matchmaking-shared-ts/match-room';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';

function liveRoom(id: string, revision: number): MatchRoomGame {
  return {
    id,
    revision,
    white_id: 'alice',
    black_id: 'bob',
    fen: 'counting-race:0',
    pgn: '',
    turn: '',
    outcome: 'ongoing',
    reason: null,
    paused_at_ms: null,
    execution: {
      epoch: `${id}:1`,
      generation: 1,
      inputGeneration: 1,
      tick: 7,
      acknowledged: {},
      phase: 'running',
      started: true,
      missing: [],
      expiresAt: null,
    },
  };
}

test('a rematch never inherits the previous room execution during handover', () => {
  // regression: matched-simulation-room-handover
  const previous = liveRoom('finished-match', 167);
  const rematch = {
    id: 'accepted-rematch',
    revision: 0,
    outcome: 'ongoing',
  } as const;
  expect(matchingMultiplayerRoomGame(rematch, previous)).toBeNull();
  expect(matchingMultiplayerRoomGame(null, previous)).toBeNull();
  expect(matchingMultiplayerRoomGame(rematch, null)).toBeNull();
});

test('a checkpoint older than the displayed game cannot supply its execution', () => {
  // regression: matched-simulation-room-handover
  expect(
    matchingMultiplayerRoomGame(
      { id: 'accepted-rematch', revision: 2, outcome: 'ongoing' },
      liveRoom('accepted-rematch', 1)
    )
  ).toBeNull();
});

test('the minimal checkpoint handover keeps previous execution fenced', () => {
  // regression: matched-simulation-room-handover
  const id = '00000000-0000-1000-8000-000000000000';
  const current = { id, revision: 1, outcome: 'ongoing' } as const;
  expect(
    matchingMultiplayerRoomGame(current, liveRoom(`${id}:previous`, 1))
  ).toBeNull();
  expect(matchingMultiplayerRoomGame(current, liveRoom(id, 0))).toBeNull();
});

test('room handover fences old matches until the current checkpoint catches up', () => {
  assertProperty(
    'matched simulation room handover',
    fc.property(
      fc.uuid(),
      fc.integer({ min: 0, max: 10_000 }),
      fc.integer({ min: 1, max: 100 }),
      (id, revision, advance) => {
        const current = {
          id,
          revision: revision + advance,
          outcome: 'ongoing',
        } as const;
        const previous = liveRoom(`${id}:previous`, revision + advance);
        expect(matchingMultiplayerRoomGame(current, previous)).toBeNull();
        expect(
          matchingMultiplayerRoomGame(current, liveRoom(id, revision))
        ).toBeNull();
        const caughtUp = liveRoom(id, current.revision);
        expect(matchingMultiplayerRoomGame(current, caughtUp)).toBe(caughtUp);
        const newer = liveRoom(id, current.revision + advance);
        expect(matchingMultiplayerRoomGame(current, newer)).toBe(newer);
      }
    )
  );
});

test("a reopened live game's ongoing stored row waits for its match room", () => {
  // regression: reopened-live-match-shows-stored-row-before-room
  const rules = {
    forPosition: (fen: string) => ({
      id: fen.split(':')[0] ?? '',
    }),
    simulation: (id: string) => (id === 'live-race' ? {} : undefined),
  };
  const live = { outcome: 'ongoing', fen: 'live-race:0' } as const;
  expect(awaitsMatchRoom(live, true, rules)).toBe(true);
  expect(awaitsMatchRoom(live, false, rules)).toBe(false);
  expect(awaitsMatchRoom({ ...live, outcome: 'white' }, true, rules)).toBe(
    false
  );
  expect(
    awaitsMatchRoom({ outcome: 'ongoing', fen: 'turn-race:0' }, true, rules)
  ).toBe(false);
  expect(awaitsMatchRoom(null, true, rules)).toBe(false);
});

test('a room cannot reopen a settled board even at a higher revision', () => {
  for (const outcome of [
    'aborted',
    'draw',
    'white',
    'black',
    'red',
    'blue',
  ] as const) {
    for (const revision of [0, 1, 2])
      expect(
        matchingMultiplayerRoomGame(
          { id: 'm', revision: 1, outcome },
          liveRoom('m', revision)
        )
      ).toBeNull();
  }
});

test('a delayed room snapshot cannot send ready players back to private setup', () => {
  const room = liveRoom('private', 0);
  const current = { id: room.id, revision: 0, setup_ready: 'white,black' };
  for (const setup_ready of ['', 'white', 'black']) {
    expect(
      matchingMultiplayerRoomGame(current, { ...room, setup_ready })
    ).toBeNull();
  }
  const ready = { ...room, setup_ready: current.setup_ready };
  expect(matchingMultiplayerRoomGame(current, ready)).toBe(ready);
});

test('a stale room cannot undo a pause or resume at the same move', () => {
  const game = { id: 'interrupted', revision: 2 };
  const playing = liveRoom(game.id, game.revision);
  const paused = { ...playing, paused_at_ms: 5000 };
  expect(
    matchingMultiplayerRoomGame({ ...game, paused_at_ms: 5000 }, playing)
  ).toBeNull();
  expect(
    matchingMultiplayerRoomGame({ ...game, paused_at_ms: null }, paused)
  ).toBeNull();
  expect(
    matchingMultiplayerRoomGame({ ...game, paused_at_ms: 5000 }, paused)
  ).toBe(paused);
});

test('a delayed room cannot reset the running clock before a warning', () => {
  const room = { ...liveRoom('clock', 2), clock_at_ms: 1000, white_ms: 120000 };
  const current = {
    id: room.id,
    revision: 2,
    clock_at_ms: 2000,
    white_ms: 11000,
  };
  expect(matchingMultiplayerRoomGame(current, room)).toBeNull();
  expect(
    matchingMultiplayerRoomGame(current, { ...room, clock_at_ms: 2000 })
  ).toBeNull();
  const next = { ...room, revision: 3, clock_at_ms: 3000 };
  expect(matchingMultiplayerRoomGame(current, next)).toBe(next);
});

test('stale offers cannot hide a new decision or revive a declined one', () => {
  const room = liveRoom('offers', 2);
  const game = { id: room.id, revision: room.revision };
  for (const [saved, delayed] of [
    ['bob', ''],
    ['', 'bob'],
  ] as const) {
    expect(
      matchingMultiplayerRoomGame(
        { ...game, outcome: 'ongoing', draw_offer_by: saved },
        { ...room, draw_offer_by: delayed }
      )
    ).toMatchObject({ draw_offer_by: saved, execution: room.execution });
    expect(
      matchingMultiplayerRoomGame(
        { ...game, outcome: 'draw', rematch_offer_by: saved },
        { ...room, outcome: 'draw', rematch_offer_by: delayed }
      )
    ).toMatchObject({ rematch_offer_by: saved });
  }
});
