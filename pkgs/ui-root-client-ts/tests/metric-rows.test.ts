import { expect, test } from 'bun:test';
import { metricRows } from '../src/metric-strip/metric-rows';

function rowsOf(count: number, across: number): number[][] {
  const plan = metricRows(count, across);
  const rows: number[][] = [];
  let filled = 0;
  for (let index = 0; index < count; index += 1) {
    if (filled === 0) rows.push([]);
    const span = plan.span(index);
    rows.at(-1)?.push(span);
    filled = (filled + span) % plan.units;
  }
  return rows;
}

test('no row of a strip ends in an empty cell', () => {
  for (let count = 1; count <= 12; count += 1) {
    for (let across = 1; across <= 6; across += 1) {
      const plan = metricRows(count, across);
      for (const row of rowsOf(count, across)) {
        expect(row.reduce((sum, span) => sum + span, 0)).toBe(plan.units);
      }
    }
  }
});

test('five tiles three across on a phone are three and two, balanced', () => {
  expect(rowsOf(5, 3).map((row) => row.length)).toEqual([3, 2]);
  expect(rowsOf(4, 3).map((row) => row.length)).toEqual([2, 2]);
  expect(rowsOf(7, 6).map((row) => row.length)).toEqual([4, 3]);
  expect(rowsOf(3, 6).map((row) => row.length)).toEqual([3]);
});
