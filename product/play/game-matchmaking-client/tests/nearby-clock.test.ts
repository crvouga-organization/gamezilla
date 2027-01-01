import { expect, test } from 'bun:test';
import { nearbyClock } from '@product/game-matchmaking-client/nearby-clock';

const queues = (...clocks: readonly string[]) =>
  clocks.map((timeControl) => ({ timeControl, searching: 1 }));

test('the closest clock where somebody waits is offered', () => {
  expect(nearbyClock('5+0', queues('30+0', '10+0', '1+0'))?.timeControl).toBe(
    '10+0'
  );
  expect(nearbyClock('10+5', queues('10+0', '3+2'))?.timeControl).toBe('10+0');
});

test('a clock offer for standard Battleship cannot switch to Quick 8×8', () => {
  expect(
    nearbyClock('battleship/5+0', queues('battleship/quick/3+2'))
  ).toBeNull();
  expect(
    nearbyClock('battleship/5+0', [
      { timeControl: 'battleship/quick/3+2', searching: 4 },
      { timeControl: 'battleship/10+0', searching: 1 },
    ])
  ).toEqual({ timeControl: 'battleship/10+0', searching: 1 });
});

test.each([
  ['battleship/quick/3+2', 'battleship/5+0'],
  ['battleship/russian/10+5', 'battleship/salvo/5+3'],
  ['5+0', 'connect-four/3+2'],
  ['connect-four/3+2', '5+0'],
  ['quoridor/5+0', 'quoridor-hill/10+0'],
  ['quoridor-four/5+0', 'quoridor/10+0'],
  ['word-tiles-3/5+0', 'word-tiles-4/10+0'],
])('%s cannot switch rules or seats to %s', (asked, other) => {
  expect(nearbyClock(asked, queues(other))).toBeNull();
});

test('a variant can still choose its own nearest clock', () => {
  expect(
    nearbyClock(
      'word-tiles-3/5+0',
      queues('word-tiles/3+2', 'word-tiles-3/10+0')
    )
  ).toEqual({ timeControl: 'word-tiles-3/10+0', searching: 1 });
});

test('Chess counts custom increments and breaks equal durations by popularity', () => {
  expect(nearbyClock('5+0', queues('5+4', '3+3'))?.timeControl).toBe('3+3');
  expect(
    nearbyClock('10+0', [
      { timeControl: '5+0', searching: 1 },
      { timeControl: '3+3', searching: 4 },
    ])?.timeControl
  ).toBe('3+3');
});

test('an empty clock, the same clock and a daily clock are never offered', () => {
  expect(nearbyClock('5+0', [])).toBeNull();
  expect(nearbyClock('5+0', queues('5+0'))).toBeNull();
  expect(
    nearbyClock('5+0', [{ timeControl: '10+0', searching: 0 }])
  ).toBeNull();
  expect(nearbyClock('5+0', queues('3d'))).toBeNull();
  expect(nearbyClock('3d', queues('1d', '10+0'))).toBeNull();
  expect(nearbyClock('quoridor/1d', queues('quoridor/5+0'))).toBeNull();
  expect(nearbyClock('5+0', queues('bad', '5+31', '9+0'))).toBeNull();
  expect(nearbyClock('5+31', queues('5+0'))).toBeNull();
});

test('a game without a clock has no other clock to offer', () => {
  expect(nearbyClock('hearts/play', queues('hearts/play', '5+0'))).toBeNull();
  expect(nearbyClock('5+0', queues('hearts/play'))).toBeNull();
  expect(nearbyClock(null, queues('5+0'))).toBeNull();
  expect(nearbyClock(undefined, queues('5+0'))).toBeNull();
});
