import { expect, test } from 'bun:test';
import { cellBox, hexAt } from '../src/path-grid-board/geometry';

const grid = {
  columns: 4,
  rows: 4,
  terrain: {
    hex: true,
    holes: new Set<number>(),
    bridges: new Set<number>(),
    portals: [],
    walls: [],
  },
};

function nearEdges(start: string, size: string, cells: number) {
  const offset = Number.parseFloat(start);
  const span = Number.parseFloat(size);
  return [0.01, 0.99].map((at) => ((offset + at * span) * cells) / 100);
}

test('each staggered button fits inside the hexagon used for drawing', () => {
  for (let index = 0; index < grid.columns * grid.rows; index++) {
    const box = cellBox(grid, index);
    if (!box.height) throw new Error('Missing hexagon bounds');
    for (const x of nearEdges(box.left, box.width, grid.columns)) {
      for (const y of nearEdges(box.top, box.height, grid.rows)) {
        expect(hexAt(grid, { x, y })).toBe(index);
      }
    }
  }
});
