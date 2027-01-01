import { expect, test } from 'bun:test';
import { histogramCount, total } from '../src/metric-query';
import type { HistogramPoint } from '../src/otlp-metric-points';

const window = { fromMs: 0, toMs: 10_000 };

function hist(
  bounds: readonly number[],
  counts: readonly number[]
): HistogramPoint {
  return {
    kind: 'histogram',
    name: 'request_duration',
    temporality: 'delta',
    startMs: 0,
    atMs: 5_000,
    attributes: {},
    sum: 1,
    bounds,
    counts,
    count: counts.reduce((sum, n) => sum + n, 0),
  };
}

test('histogram thresholds must be measurable at the requested boundary', () => {
  const points = [hist([0.1, 0.5, 1], [1, 2, 3, 0])];
  const selector = { name: 'request_duration', where: [] };
  const count = (under: number) =>
    total(histogramCount(points, selector, window, { under }));
  expect(() => count(0.3)).toThrow(/no bucket bound/);
  expect(() => count(0.05)).toThrow(/no bucket bound/);
  expect(count(0.5)).toBe(3);
  expect(count(0.5 - Number.EPSILON)).toBe(3);
});
