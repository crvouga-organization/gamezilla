import { describe, expect, test } from 'bun:test';
import { looksEvenlyTimed } from '@product/fair-play-server/even-timing';

describe('what is worth a look', () => {
  const even = {
    medianMs: 6_000,
    spreadPermille: 250,
    quickPermille: 50,
  };

  test('steady turns with nothing answered at once', () => {
    expect(looksEvenlyTimed(even)).toBe(true);
  });

  test.each([
    { spreadPermille: 251 },
    { quickPermille: 51 },
    { medianMs: 1_999 },
  ])('not when %p', (patch) => {
    expect(looksEvenlyTimed({ ...even, ...patch })).toBe(false);
  });
});
