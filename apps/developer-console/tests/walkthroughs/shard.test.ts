import { expect, test } from 'bun:test';
import { shareOf } from '../../scripts/walkthroughs/shard';

const journeys = Array.from({ length: 231 }, (_, i) => `journey-${String(i)}`);

test('the parts record every journey once and differ by at most one', () => {
  const parts = [1, 2, 3, 4, 5, 6].map((part) =>
    shareOf(journeys, `${String(part)}/6`)
  );
  expect(parts.flat().toSorted()).toEqual(journeys.toSorted());
  const sizes = parts.map((part) => part.length);
  expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
});

test('without a part everything is recorded', () => {
  expect(shareOf(journeys, undefined)).toEqual(journeys);
});

test.each(['0/6', '7/6', '1', '1/0', 'a/b'])('%s is refused', (shard) => {
  expect(() => shareOf(journeys, shard)).toThrow('is not <part>/<parts>');
});
