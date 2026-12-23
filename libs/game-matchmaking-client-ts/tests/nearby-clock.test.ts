import { expect, test } from 'bun:test';
import { nearbyClock } from '@libs/game-matchmaking-client-ts/nearby-clock';

const queues = (...clocks: readonly string[]) =>
  clocks.map((timeControl) => ({ timeControl, searching: 1 }));

test('the closest clock where somebody waits is offered', () => {
  expect(nearbyClock('5+0', queues('30+0', '10+0', '1+0'))?.timeControl).toBe(
    '10+0'
  );
  expect(nearbyClock('10+5', queues('10+0', '3+2'))?.timeControl).toBe('10+0');
  expect(
    nearbyClock('battleship/5+0', queues('battleship/quick/3+2'))?.timeControl
  ).toBe('battleship/quick/3+2');
});

test('of two clocks equally close, the one with more people is offered', () => {
  expect(
    nearbyClock('battleship/10+0', [
      { timeControl: 'battleship/5+0', searching: 1 },
      { timeControl: 'battleship/quick/5+0', searching: 4 },
    ])?.timeControl
  ).toBe('battleship/quick/5+0');
});

test('an empty clock, the same clock and a daily clock are never offered', () => {
  expect(nearbyClock('5+0', [])).toBeNull();
  expect(nearbyClock('5+0', queues('5+0'))).toBeNull();
  expect(
    nearbyClock('5+0', [{ timeControl: '10+0', searching: 0 }])
  ).toBeNull();
  expect(nearbyClock('5+0', queues('3d'))).toBeNull();
  expect(nearbyClock('3d', queues('1d', '10+0'))).toBeNull();
});

test('a game without a clock has no other clock to offer', () => {
  expect(nearbyClock('hearts/play', queues('hearts/play', '5+0'))).toBeNull();
  expect(nearbyClock('5+0', queues('hearts/play'))).toBeNull();
  expect(nearbyClock(null, queues('5+0'))).toBeNull();
});
