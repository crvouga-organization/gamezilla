import { expect, test } from 'bun:test';
import { practiceGap } from '../src/game-companion';

test('ratings reflect draws and reversed results, even for a sweep', () => {
  expect(practiceGap(0, 4, 0)).toBe(0);
  expect(practiceGap(4, 0, 0)).toBe(380);
  expect(practiceGap(0, 0, 4)).toBe(-380);
  expect(practiceGap(4, 4, 0)).toBeLessThan(380);
  expect(() => practiceGap(0, 0, 0)).toThrow();
});
