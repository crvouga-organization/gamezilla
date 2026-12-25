import { describe, expect, test } from 'bun:test';
import { hintArea, hintSpan } from '@platform/turn-game-shared/hint-area';

const SIZE = 8;

function areaAround(column: number, row: number, open = () => true) {
  return hintArea({
    around: [{ column, row }],
    columns: SIZE,
    rows: SIZE,
    open,
  });
}

describe('the area of a first hint', () => {
  test('always holds the answer and never the whole board', () => {
    for (let column = 0; column < SIZE; column++)
      for (let row = 0; row < SIZE; row++) {
        const area = areaAround(column, row);
        expect(area).toContainEqual({ column, row });
        expect(area).toHaveLength(16);
      }
  });

  test('gives nothing away by its place: neighbours share one area', () => {
    expect(areaAround(0, 0)).toEqual(areaAround(3, 3));
    expect(areaAround(4, 0)).toEqual(areaAround(5, 2));
  });

  test('grows until it leaves a choice, and stops at the whole board', () => {
    const grown = hintArea({
      around: [{ column: 0, row: 0 }],
      columns: SIZE,
      rows: SIZE,
      open: (area) => area.length > 16,
    });
    expect(grown.length).toBeGreaterThan(16);
    expect(areaAround(0, 0, () => false)).toHaveLength(SIZE * SIZE);
  });

  test('is named by its columns and rows, never by a square in its corner', () => {
    expect(hintSpan(['A1', 'B1', 'D10', 'E10'])).toEqual({
      left: 'A',
      right: 'E',
      low: '1',
      high: '10',
    });
  });

  test('holds every square of a long answer', () => {
    const around = [0, 6].map((column) => ({ column, row: 7 }));
    const area = hintArea({
      around,
      columns: SIZE,
      rows: SIZE,
      open: () => true,
    });
    for (const square of around) expect(area).toContainEqual(square);
  });
});
