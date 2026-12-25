import { expect, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { expireGameSession } from '@product/game-session-shared/game-session-play';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { fourSeatRoom, PEOPLE } from './four-seat-room';
import { rules } from './reference-game';

const monday = Date.parse('2026-12-14T00:00:00Z');

function timedRoom(start: number) {
  const room = fourSeatRoom();
  room.fill();
  room.send('alice', { operation: 'clock', minutes: 1, increment: 0 });
  for (const person of PEOPLE) room.send(person, { operation: 'ready' });
  expect(room.send('alice', { operation: 'start' }, start).ok).toBe(true);
  return room;
}

test.each(['move', 'scheduler'])(
  'late %s records Sunday clock expiry even when processed on Monday',
  (trigger) => {
    const start = monday - 60_001;
    const room = timedRoom(start);
    const now = monday + 1000;
    const result =
      trigger === 'move'
        ? room.send('alice', { operation: 'move', uci: 'advance', ply: 0 }, now)
        : room.expire(now);
    expect(result.ok).toBe(true);
    expect(room.current()).toMatchObject({
      status: 'completed',
      endedAt: monday - 1,
      turnStartedAt: start,
      outcome: 'draw',
      outcomeReason: 'timeout',
      moves: [],
      remaining: { white: 0, black: 60_000, red: 60_000, blue: 60_000 },
    });
  }
);

test('resumed clocks use the remaining turn budget and can expire exactly at midnight UTC', () => {
  const room = timedRoom(monday - 70_000);
  room.available(false, monday - 50_000);
  room.available(true, monday - 40_000);
  expect(room.expire(monday - 1).ok).toBe(true);
  expect(room.current().status).toBe('active');
  expect(room.expire(monday + 500).ok).toBe(true);
  expect(room.current().endedAt).toBe(monday);
});

test('two-seat flag fall uses the active side clock after a turn change', () => {
  const games = createTurnGames([{ rules, capabilities: { 'vs-human': {} } }]);
  const game = {
    ...newGameSession({ id: 'pair', creator: 'alice', position: 'race:1' }),
    status: 'active' as const,
    turn: 'black' as const,
    minutes: 1,
    startedAt: monday - 60_000,
    turnStartedAt: monday - 3001,
    remaining: { white: 5000, black: 3000, red: 0, blue: 0 },
  };
  expect(expireGameSession(game, monday + 1000, games)).toMatchObject({
    outcome: 'white wins on time',
    endedAt: monday - 1,
    remaining: { white: 5000, black: 0, red: 0, blue: 0 },
  });
});
