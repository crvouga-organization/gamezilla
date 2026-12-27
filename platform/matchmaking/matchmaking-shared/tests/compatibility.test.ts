import { expect, test } from 'bun:test';
import {
  expandingRadius,
  pairMatch,
} from '@platform/matchmaking-shared/compatibility';

const radius = { baseRadius: 100, radiusGrowthPerSecond: 10, maxRadius: 200 };

test('expandingRadius refuses negative radius parameters', () => {
  expect(() => expandingRadius(0, 1000, { ...radius, maxRadius: -5 })).toThrow(
    'radius max must be a non-negative finite number'
  );
  expect(() => expandingRadius(0, 1000, { ...radius, baseRadius: -1 })).toThrow(
    'radius base must be a non-negative finite number'
  );
  expect(() =>
    expandingRadius(0, 1000, { ...radius, radiusGrowthPerSecond: -1 })
  ).toThrow('radius growth must be a non-negative finite number');
});

test('expandingRadius grows with wait and caps at maxRadius', () => {
  expect(expandingRadius(0, 0, radius)).toBe(100);
  expect(expandingRadius(0, 5_000, radius)).toBe(150);
  expect(expandingRadius(0, 60_000, radius)).toBe(200);
});

test('pairMatch refuses negative term weights and penalties', () => {
  const side = { data: { rating: 100 }, formulas: [], joinedAtMs: 0 };
  expect(() =>
    pairMatch({
      a: { ...side, formulas: [{ numeric: [{ path: 'rating', weight: -1 }] }] },
      b: { ...side, formulas: [{ numeric: [{ path: 'rating', weight: 1 }] }] },
      nowMs: 0,
      globalRadius: radius,
    })
  ).toThrow('match term weight must be a non-negative finite number');
  expect(() =>
    pairMatch({
      a: {
        ...side,
        formulas: [
          { numeric: [], categorical: [{ path: 'rating', penalty: -1 }] },
        ],
      },
      b: {
        ...side,
        formulas: [
          { numeric: [], categorical: [{ path: 'rating', penalty: 1 }] },
        ],
      },
      nowMs: 0,
      globalRadius: radius,
    })
  ).toThrow('match term penalty must be a non-negative finite number');
});
