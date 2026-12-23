import { expect, test } from 'bun:test';
import { studyVariations } from '@platform/chess-companion-shared/chess-reader';
import { Chess } from 'chess.js';

test('study shows distinct legal continuations and stops at mate', () => {
  const start = new Chess();
  const lines = studyVariations(start.fen());
  expect(new Set(lines.map((line) => line.actions[0])).size).toBe(2);
  for (const line of lines) {
    const board = new Chess();
    for (const action of line.actions)
      expect(board.move(action).lan).toBe(action);
  }
  start.loadPgn('1. f3 e5 2. g4');
  const best = studyVariations(start.fen())[0];
  expect(best?.mate).toBe(-1);
  expect(best?.actions[0]).toBe('d8h4');
  start.move('Qh4#');
  expect(studyVariations(start.fen())).toEqual([]);
});
