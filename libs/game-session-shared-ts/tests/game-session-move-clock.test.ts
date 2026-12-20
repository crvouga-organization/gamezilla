import { expect, test } from 'bun:test';
import {
  GameSessionProgressed,
  GameSessionsChanged,
} from '@libs/game-session-shared-ts/game-session-commands';
import { playGameSessionMove } from '@libs/game-session-shared-ts/game-session-play';
import { gameSessionEventReducer } from '@libs/game-session-shared-ts/game-session-router';
import {
  type GameSession,
  gameSessionSchema,
  gameSessionsSchema,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  GameSessionTimesAttr,
  recordedTime,
} from '@libs/game-session-shared-ts/game-session-times';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { fourSeatRoom, PEOPLE } from './four-seat-room';
import { tokenPassRules } from './token-pass';

function timedRoom() {
  const room = fourSeatRoom();
  room.fill();
  room.send('alice', { operation: 'clock', minutes: 1, increment: 2 });
  for (const person of PEOPLE) room.send(person, { operation: 'ready' });
  expect(room.send('alice', { operation: 'start' }, 0).ok).toBe(true);
  return room;
}

function advance(room: ReturnType<typeof fourSeatRoom>, now: number) {
  const game = room.current();
  const ply = game.moves.length;
  const result = room.send(
    game[game.turn].person,
    { operation: 'move', uci: 'advance', ply },
    now
  );
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const progress = present(
    result.events.find(GameSessionProgressed.is),
    'progress'
  );
  const wire = GameSessionProgressed(
    JSON.parse(JSON.stringify(progress.payload))
  );
  expect(wire.payload).toMatchObject({ base: ply, game: { moves: [] } });
  expect(wire.payload.moves).toEqual([
    { uci: 'advance', san: String(ply + 1) },
  ]);
  return wire;
}

test('replaying serialized progress once or twice derives the same clock reading', () => {
  const room = timedRoom();
  const state = room.state();
  const event = advance(room, 1000);
  const replay = (s: RoomState) =>
    gameSessionEventReducer.dispatch(s, undefined, event, (prior) => prior);
  const once = replay(state);
  const actual = GameSessionTimesAttr.from(room.state());
  expect(actual[room.current().id]?.[0]).toEqual({
    side: 'white',
    spentMs: 1000,
    remainingMs: 61_000,
  });
  expect(GameSessionTimesAttr.from(once)).toEqual(actual);
  expect(GameSessionTimesAttr.from(replay(once))).toEqual(actual);
});

test('untimed progress produces no clock reading in the room', () => {
  const room = fourSeatRoom();
  room.fill();
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  advance(room, 5000);
  const readings = GameSessionTimesAttr.from(room.state())[room.current().id];
  expect(readings?.[0] ?? null).toBeNull();
});

test('the reducer records each side in turn and preserves the old game on rematch', () => {
  const room = timedRoom();
  const times = () => GameSessionTimesAttr.from(room.state());
  const id = room.current().id;
  const clocks = [
    { side: 'white', spentMs: 1500, remainingMs: 60_500 },
    { side: 'black', spentMs: 0, remainingMs: 62_000 },
    { side: 'red', spentMs: 5000, remainingMs: 57_000 },
    { side: 'blue', spentMs: 800, remainingMs: 61_200 },
    { side: 'white', spentMs: 3000, remainingMs: 59_500 },
  ] as const;
  let now = 0;
  for (const [ply, clock] of clocks.entries()) {
    now += clock.spentMs;
    advance(room, now);
    expect(room.current().remaining[clock.side]).toBe(clock.remainingMs);
    expect(times()[id]?.[ply]).toEqual(clock);
  }
  expect(room.current().status).toBe('completed');
  const result = room.send('alice', { operation: 'rematch' }, now);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const event = present(result.events.find(GameSessionsChanged.is), 'rematch');
  const games = gameSessionsSchema.parse(
    JSON.parse(JSON.stringify(event.payload.games))
  );
  expect(games.history[0]?.moves).toEqual(
    clocks.map((_, ply) => ({ uci: 'advance', san: String(ply + 1) }))
  );
  expect(games.current?.moves).toEqual([]);
  const rematch = room.current().id;
  expect(rematch).not.toBe(id);
  expect(room.current().white.person).toBe('dave');
  for (const person of PEOPLE)
    expect(room.send(person, { operation: 'ready' }, now).ok).toBe(true);
  expect(room.send('alice', { operation: 'start' }, now).ok).toBe(true);
  advance(room, now + 100);
  expect(times()[rematch]?.[0]).toEqual({
    side: 'white',
    spentMs: 100,
    remainingMs: 61_900,
  });
  for (const [ply, clock] of clocks.entries())
    expect(times()[id]?.[ply]).toEqual(clock);
});

test('resumed turns include deductions on both sides of a pause, excluding downtime', () => {
  const room = timedRoom();
  const readings = () =>
    GameSessionTimesAttr.from(room.state())[room.current().id];
  room.available(false, 5000);
  room.available(true, 20_000);
  advance(room, 20_750);
  expect(readings()?.[0]).toEqual({
    side: 'white',
    spentMs: 5750,
    remainingMs: 56_250,
  });
  for (let i = 0; i < 3; i++) advance(room, 20_750);
  room.available(false, 22_750);
  room.available(true, 42_750);
  advance(room, 43_000);
  expect(readings()?.[4]).toEqual({
    side: 'white',
    spentMs: 2250,
    remainingMs: 56_000,
  });
});

const games = createTurnGames([
  { rules: tokenPassRules, capabilities: { 'vs-human': {} } },
]);
const committed: GameSession = {
  ...newGameSession({
    id: 'pass',
    creator: 'alice',
    position: tokenPassRules.initial(),
    sides: ['white', 'black', 'red', 'blue'],
  }),
  status: 'active',
  minutes: 1,
  increment: 2,
  startedAt: 100,
  turnStartedAt: 100,
  remaining: { white: 60_000, black: 60_000, red: 60_000, blue: 60_000 },
  committed: ['white', 'black', 'red', 'blue'],
};
const resolved = present(
  playGameSessionMove(committed, 'passed:red', 5100, games),
  'resolution'
);

test('the simultaneous resolution has no timing and the next public turn uses its own clock', () => {
  expect(resolved.moves).toEqual([{ uci: 'passed:red', san: 'passed' }]);
  expect(resolved.remaining).toEqual(committed.remaining);
  expect(recordedTime(committed, resolved)).toBeNull();
  const played = present(
    playGameSessionMove(resolved, 'play:2', 5300.5, games),
    'public turn'
  );
  expect(played.moves[1]).toEqual({ uci: 'play:2', san: '2' });
  expect(recordedTime(resolved, played)).toEqual({
    side: 'red',
    spentMs: 200.5,
    remainingMs: 61_799.5,
  });
});

test.each([
  { minutes: 0, increment: 0 },
  { turnStartedAt: null },
  { turnStartedAt: 99 },
  { turnStartedAt: 5500 },
])('omits clock data for untimed or invalid starts %j', (change) => {
  const before = { ...resolved, ...change };
  const played = present(
    playGameSessionMove(before, 'play:2', 5300, games),
    'public move'
  );
  expect(recordedTime(before, played)).toBeNull();
});

test('both wire formats keep the original strict move shape', () => {
  const move = { uci: 'play:2', san: '2' };
  const progress = {
    game: { ...resolved, moves: [] },
    base: 1,
    commandId: 'play',
    reason: '',
  };
  function check(record: unknown, valid: boolean) {
    const moves = [record];
    expect(gameSessionSchema.safeParse({ ...resolved, moves }).success).toBe(
      valid
    );
    expect(GameSessionProgressed.validatePayload({ ...progress, moves })).toBe(
      valid
    );
  }
  check(move, true);
  const clock = { side: 'red', spentMs: 200, remainingMs: 61_800 };
  check({ ...move, clock }, false);
  check({ ...move, ...clock }, false);
  check({ ...move, hand: '12' }, false);
});
