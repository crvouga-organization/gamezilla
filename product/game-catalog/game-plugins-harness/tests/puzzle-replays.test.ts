import { expect, test } from 'bun:test';
import {
  numberlinkReplay,
  videoPuzzles,
  warehouseReplay,
} from '../src/puzzle-replays';

test('every featured Numberlink replay covers its square board', () => {
  expect(videoPuzzles.length).toBeGreaterThan(0);
  for (const puzzle of videoPuzzles) {
    const paths = numberlinkReplay(puzzle);
    const cells = paths.flat();
    const size = 1 + Math.max(...cells.map((c) => Math.max(c.x, c.y)));
    expect(cells).toHaveLength(size * size);
    expect(paths.length).toBeLessThanOrEqual(6);
  }
});

test('warehouse replays include the starting position and each move', () => {
  for (const day of [0, 1, 20000]) {
    const { states, moves } = warehouseReplay(day);
    expect(states).toHaveLength(moves + 1);
    expect(moves).toBeLessThanOrEqual(18);
  }
});
