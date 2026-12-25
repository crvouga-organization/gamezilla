import { expect, test } from 'bun:test';
import { cellAt } from '../src/packed-cells';

test('reading outside a packed array fails instead of passing for a zero', () => {
  const cells = Int32Array.of(7, 0);
  expect([cellAt(cells, 0), cellAt(cells, 1)]).toEqual([7, 0]);
  for (const outside of [-1, 2, 0.5])
    expect(() => cellAt(cells, outside)).toThrow(
      'cell inside its packed array'
    );
});
