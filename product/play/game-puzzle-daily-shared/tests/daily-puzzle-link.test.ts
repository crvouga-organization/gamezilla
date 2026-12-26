import { describe, expect, test } from 'bun:test';
import {
  dailyNumberOfParam,
  dailyPuzzleArchivePath,
  dailyPuzzlePath,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';

describe('daily puzzle link', () => {
  test('a link names the game and the number of the day', () => {
    expect(dailyPuzzlePath('example-game', 22)).toBe('/daily/example-game/22');
    expect(dailyPuzzleArchivePath('example-game')).toBe('/daily/example-game');
  });

  test('only a whole number from 1 up is a day', () => {
    expect(dailyNumberOfParam('22')).toBe(22);
    for (const param of [undefined, '', '0', '-1', '1.5', '022', 'x', '1e3'])
      expect(dailyNumberOfParam(param)).toBeNull();
  });
});
