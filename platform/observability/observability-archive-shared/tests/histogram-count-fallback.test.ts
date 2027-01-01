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
    bounds,
    counts,
    count: counts.reduce((sum, n) => sum + n, 0),
  };
}

test('histogramCount falls back to the largest bound at or below under', () => {
  const points = [hist([0.1, 0.5, 1], [1, 2, 3])];
  const selector = { name: 'request_duration' };
  expect(total(histogramCount(points, selector, window, { under: 0.3 }))).toBe(
    1
  );
  expect(total(histogramCount(points, selector, window, { under: 0.05 }))).toBe(
    0
  );
  expect(total(histogramCount(points, selector, window, { under: 0.5 }))).toBe(
    3
  );
});
