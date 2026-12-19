import { expect, test } from 'bun:test';
import { readDepot, shifts, solveRelay, stepRelay } from '../src/relay-rules';
import { SOKOBAN_DIRECTIONS } from '../src/sokoban-types';

test('minimum relay routes include legal handoffs, portals, gates, keys, ice and heavy assists', () => {
  const lengths = [];
  for (const rows of shifts) {
    const board = readDepot(rows);
    const path = solveRelay(board);
    if (typeof path === 'string') throw new Error(path);
    for (const [i, frame] of path.slice(1).entries()) {
      const before = path[i];
      if (!before) throw new Error('Missing prior frame');
      expect(
        ([0, 1] as const).some((seat) =>
          SOKOBAN_DIRECTIONS.some(
            (dir) =>
              JSON.stringify(stepRelay(board, before, seat, dir)) ===
              JSON.stringify(frame)
          )
        )
      ).toBe(true);
    }
    lengths.push(path.length - 1);
  }
  expect(lengths).toEqual([6, 5, 7, 3, 4, 3, 12, 14, 17, 35, 9, 2, 5, 4, 7]);
});
test('exhaustion is distinct from the search budget', () => {
  expect(solveRelay(readDepot(shifts[0]), 1)).toBe('limit');
  expect(solveRelay(readDepot(['#####', '#$1.#', '##2##']))).toBe('impossible');
});

test('the two large catalog routes match independent breadth-first searches', () => {
  for (const rows of shifts.slice(8, 10)) {
    const board = readDepot(rows);
    expect(solveRelay(board)).toEqual(solveRelay(board, 100000));
    expect(solveRelay(board, 1)).toBe('limit');
  }
}, 30000);
