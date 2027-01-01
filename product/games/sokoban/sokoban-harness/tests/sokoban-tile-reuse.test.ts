import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSokobanTiles } from '@product/sokoban-board-client/testing';
import { useSokobanWords } from '@product/sokoban-client/use-sokoban-words';
import { decodeSokobanBoard } from '@product/sokoban-shared/sokoban-definition';

test('a move keeps every unchanged tile and replaces only the changed ones', () => {
  const decoded = decodeSokobanBoard(
    JSON.stringify({ format: 1, rows: [' @$.'] })
  );
  if (!decoded.valid) throw new Error('Invalid corridor');
  const board = decoded.value;
  renderWithI18n(() => {
    const tiles = createSokobanTiles(board, useSokobanWords());
    const before = tiles(board);
    const after = tiles({ worker: { x: 0, y: 0 }, crates: board.crates });
    expect(after.map((tile) => tile.label)).toEqual([
      'A1: floor, worker',
      'B1: floor',
      'C1: floor, crate',
      'D1: goal',
    ]);
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[2]).toBe(before[2]);
    expect(after[3]).toBe(before[3]);
    return null;
  });
});

test('a zoomed stuck crate keeps its board coordinates and label through undo and redo', () => {
  const decoded = decodeSokobanBoard(
    JSON.stringify({
      format: 1,
      rows: ['########', '#      #', '# @ $*.#', '########'],
    })
  );
  if (!decoded.valid) throw new Error('Invalid warehouse');
  const board = decoded.value;
  renderWithI18n(() => {
    const tiles = createSokobanTiles(board, useSokobanWords(), {
      top: 2,
      left: 3,
      columns: 4,
      rows: 1,
    });
    const healthy = tiles(board);
    const marked = tiles(board, new Set([0, 1]));
    expect(marked.map((tile) => tile.label)).toEqual([
      'D3: floor',
      'E3: floor, stuck crate, column 5, row 3',
      'F3: goal, crate',
      'G3: goal',
    ]);
    expect(marked[1]).not.toBe(healthy[1]);
    expect(marked[2]).toBe(healthy[2]);
    expect(tiles(board)[1]).toBe(healthy[1]);
    expect(tiles(board, new Set([0]))[1]).toBe(marked[1]);
    return null;
  });
});
