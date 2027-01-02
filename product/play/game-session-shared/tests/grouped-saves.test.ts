import { describe, expect, test } from 'bun:test';
import {
  CancelScheduleEffect,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import type { HandleResult } from '@platform/room-shared/types';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

const ADVANCE = { operation: 'move', uci: 'advance' } as const;

function agreed(result: HandleResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const { events, effects = [] } = result;
  return { events, effects };
}

function started(clock?: { readonly minutes: number }) {
  const room = fourSeatRoom();
  room.fill();
  if (clock !== undefined) {
    room.send('alice', { operation: 'clock', increment: 0, ...clock });
    for (const person of PEOPLE) room.send(person, { operation: 'ready' });
  }
  const start = agreed(room.send('alice', { operation: 'start' }));
  const play = () => {
    const { turn, moves, ...game } = room.current();
    const move = { ...ADVANCE, ply: moves.length };
    return agreed(room.send(game[turn].person, move));
  };
  return { room, start, play };
}

describe('a space saves the moves of a game in groups', () => {
  test('while a game without a clock goes on', () => {
    const { room, play } = started();
    const { mayWait } = room.groupedSaves;
    for (let move = 1; move <= 4; move += 1) {
      const { events, effects } = play();
      expect(events.map(mayWait)).toEqual([true]);
      expect(effects.every((effect) => CancelScheduleEffect.is(effect))).toBe(
        true
      );
    }
    expect(room.current().status).toBe('active');
  });

  test('and groups untimed open-info start while saving the move that ends it at once', () => {
    const { room, start, play } = started();
    const { mayWait } = room.groupedSaves;
    expect(start.events.map(mayWait)).toEqual([true]);
    for (let move = 1; move <= 4; move += 1) play();
    expect(play().events.map(mayWait)).toEqual([false]);
    expect(room.current().status).toBe('completed');
  });

  test('and every move against a clock sets a timer', () => {
    const { start, play } = started({ minutes: 1 });
    expect(start.effects.some((effect) => ScheduleEffect.is(effect))).toBe(
      true
    );
    const { effects } = play();
    expect(effects.some((effect) => ScheduleEffect.is(effect))).toBe(true);
  });
  test('and groups configuring lobby edits before the game starts', () => {
    const room = fourSeatRoom();
    const { mayWait } = room.groupedSaves;
    const created = agreed(
      room.send('alice', { operation: 'create', mode: 'vs-human' })
    );
    expect(created.events.map(mayWait)).toEqual([true]);
    const clocked = agreed(
      room.send('alice', { operation: 'clock', minutes: 1, increment: 0 })
    );
    expect(clocked.events.map(mayWait)).toEqual([true]);
    expect(room.current().status).toBe('configuring');
  });
});

describe('the moves of a game are kept', () => {
  test('by everybody who has a seat', () => {
    const { room } = started();
    expect(room.groupedSaves.keepers(room.state())).toEqual([...PEOPLE]);
  });

  test('by seated space members before a game starts', () => {
    const room = fourSeatRoom();
    expect(room.groupedSaves.keepers(room.state())).toEqual([...PEOPLE]);
  });
});
