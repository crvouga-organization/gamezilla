import { expect, test } from 'bun:test';
import {
  timeControlText,
  timeControlWords,
  turnLimitText,
} from '@product/game-matchmaking-client/time-control-name';

// regression: untimed-match-shows-play-as-clock
test('an untimed match choice names no clock', () => {
  for (const id of ['play', 'some-game/play']) {
    expect(timeControlText(id)).toBe('');
    expect(timeControlWords(id)).toBe('');
  }
});

test('a timed match choice still names its clock', () => {
  expect(timeControlText('5+0')).toBe('5+0');
  expect(timeControlWords('5+0')).not.toBe('');
});

test('a fixed limit names the seconds in each turn independently of the game', () => {
  expect(turnLimitText(1)).toBe('1 second per turn');
  expect(turnLimitText(45)).toBe('45 seconds per turn');
  expect(turnLimitText(undefined)).toBeUndefined();
});
