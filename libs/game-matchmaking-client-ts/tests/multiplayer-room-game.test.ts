import { expect, test } from 'bun:test';
import {
  awaitsMatchRoom,
  matchingMultiplayerRoomGame,
  withRoom,
} from '@libs/game-matchmaking-client-ts/multiplayer-room-game';
import type { MatchRoomGame } from '@libs/game-matchmaking-shared-ts/match-room';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';
import { MATCH } from './multiplayer-presentation-fixture';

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

test('a delayed checkpoint cannot reopen an aborted match at the same move', () => {
  const playing = liveRoom('match', 1);
  const ended = { ...playing, outcome: 'aborted', reason: 'abort' } as const;
  expect(matchingMultiplayerRoomGame(ended, playing)).toBeNull();
  expect(matchingMultiplayerRoomGame(playing, ended)).toBe(ended);
  expect(matchingMultiplayerRoomGame(ended, ended)).toBe(ended);
});

test('a delayed room cannot send players back to private setup before the first move', () => {
  const room = liveRoom('setup', 0);
  const ready = { ...room, setup_ready: 'white,black' };
  const waiting = { ...room, setup_ready: 'white' };
  expect(matchingMultiplayerRoomGame(ready, waiting)).toBeNull();
  expect(matchingMultiplayerRoomGame(waiting, ready)).toBe(ready);
  expect(matchingMultiplayerRoomGame(ready, room)).toBe(room);
});

test('an old room cannot reopen an aborted game at the same move revision', () => {
  const current = { id: 'aborted', revision: 0, outcome: 'aborted' } as const;
  expect(
    matchingMultiplayerRoomGame(current, liveRoom(current.id, 0))
  ).toBeNull();
});

test('a live checkpoint cannot reopen a completed game at the same move revision', () => {
  const room = liveRoom('resignation', 2);
  const result = { id: room.id, revision: 2, outcome: 'black' as const };
  expect(matchingMultiplayerRoomGame(result, room)).toBeNull();
  const finished = { ...room, outcome: result.outcome, reason: 'resignation' };
  expect(matchingMultiplayerRoomGame(result, finished)).toBe(finished);
  expect(matchingMultiplayerRoomGame(room, finished)).toBe(finished);
});

test('a room at the same move cannot undo synchronized decisions or setup progress', () => {
  const row = {
    ...MATCH,
    revision: 0,
    outcome: 'ongoing' as const,
    setup_ready: 'white,black',
    clock_at_ms: 123,
    draw_offer_by: 'alice',
    draw_votes: 'alice',
  };
  const room = {
    ...liveRoom(row.id, 0),
    setup_ready: 'white',
    clock_at_ms: 0,
    draw_offer_by: null,
    draw_votes: null,
  };
  expect(withRoom(row, room)).toMatchObject({
    draw_offer_by: 'alice',
    draw_votes: 'alice',
    setup_ready: 'white,black',
    clock_at_ms: 123,
  });
  expect(
    withRoom({ ...row, draw_offer_by: '' }, { ...room, draw_offer_by: 'alice' })
      .draw_offer_by
  ).toBe('');
  expect(
    withRoom(
      { ...row, outcome: 'draw', rematch_offer_by: 'bob' },
      { ...room, outcome: 'draw', rematch_offer_by: null }
    ).rematch_offer_by
  ).toBe('bob');
  expect(withRoom(row, { ...room, revision: 1 }).draw_offer_by).toBeNull();
});

test('a room at the same move preserves synchronized pauses and resumed clock time', () => {
  const row = {
    ...MATCH,
    outcome: 'ongoing' as const,
    clock_at_ms: 100,
    paused_at_ms: 200,
  };
  const playing = { ...liveRoom(row.id, row.revision), clock_at_ms: 100 };
  expect(withRoom(row, playing).paused_at_ms).toBe(200);
  const resumed = { ...row, paused_at_ms: null, clock_at_ms: 400 };
  const paused = { ...playing, paused_at_ms: 200 };
  expect(withRoom(resumed, paused).paused_at_ms).toBeNull();
  expect(withRoom(resumed, playing).clock_at_ms).toBe(400);
  const next = { ...playing, revision: row.revision + 1, clock_at_ms: 600 };
  expect(withRoom(row, next).paused_at_ms).toBeNull();
  expect(withRoom(row, next).clock_at_ms).toBe(600);
});

test('late room snapshots cannot reopen a settled result at the same move number', () => {
  const room = liveRoom('match', 2);
  for (const outcome of ['white', 'black', 'aborted', 'draw'] as const) {
    const saved = { id: room.id, revision: room.revision, outcome };
    expect(matchingMultiplayerRoomGame(saved, room)).toBeNull();
    const finished = { ...room, outcome };
    expect(matchingMultiplayerRoomGame(saved, finished)).toBe(finished);
    expect(matchingMultiplayerRoomGame(room, finished)).toBe(finished);
  }
});

test('a finished simulation keeps the rematch offer received after its last tick', () => {
  const room = { ...liveRoom('finished-race', 8), outcome: 'white' as const };
  const stored = { ...room, rematch_offer_by: 'bob' };
  expect(matchingMultiplayerRoomGame(stored, room)).toBeNull();
});

test('a stale turn room cannot roll back setup readiness or draw offers between moves', () => {
  const { execution: _, ...room } = liveRoom('turn-match', 0);
  const stored = {
    ...room,
    setup_ready: 'white,black',
    draw_offer_by: 'alice',
  };
  expect(
    matchingMultiplayerRoomGame(stored, { ...room, setup_ready: 'black' })
  ).toBeNull();
  expect(
    matchingMultiplayerRoomGame(stored, { ...room, draw_offer_by: null })
  ).toBeNull();
  const moved = { ...room, revision: 1 };
  expect(matchingMultiplayerRoomGame(stored, moved)).toBe(moved);
  const resigned = { ...room, outcome: 'white' as const };
  expect(matchingMultiplayerRoomGame(stored, resigned)).toBe(resigned);
});
