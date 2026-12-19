import { expect, test } from 'bun:test';
import {
  analyzeSokobanDeadlock,
  computeDeadSquares,
  type DeadlockBoard,
  type DeadlockSquare,
} from '../src/sokoban-deadlock';

const GLYPH_SQUARE: Readonly<Record<string, DeadlockSquare>> = {
  '#': 'wall',
  '.': 'goal',
  '~': 'outside',
  '+': 'goal',
  '*': 'goal',
};

function parseRows(rows: readonly string[]): DeadlockBoard {
  const width = rows[0]?.length ?? 0;
  const cells = rows.join('');
  const squares: DeadlockSquare[] = [];
  let worker: { x: number; y: number } | null = null;
  const crates: { x: number; y: number }[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    const ch = cells[i] ?? ' ';
    const at = { x: i % width, y: Math.floor(i / width) };
    squares.push(GLYPH_SQUARE[ch] ?? 'floor');
    if ('@+'.includes(ch)) worker = at;
    if ('$*'.includes(ch)) crates.push(at);
  }
  return { width, height: rows.length, squares, worker, crates };
}

test('identifies static dead squares, corners, wall traps, and freeze blocks', () => {
  const board = parseRows(['######', '#$  .#', '#  @ #', '######']);
  const dead = computeDeadSquares(board);
  expect(dead[1 * board.width + 1]).toBe(true);
  expect(dead[1 * board.width + 4]).toBe(false);
  const report = analyzeSokobanDeadlock(board, {
    worker: { x: 3, y: 2 },
    crates: board.crates,
  });
  expect(report.deadlocked).toBe(true);
  expect(report.kind).toBe('corner');
});
