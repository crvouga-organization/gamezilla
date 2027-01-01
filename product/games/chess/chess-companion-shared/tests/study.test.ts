import { expect, test } from 'bun:test';
import {
  studyEnding,
  studyVariations,
} from '@product/chess-companion-shared/chess-reader';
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

test('moving the king reveals a rook attack through the vacated square', () => {
  const ending = studyEnding('8/8/8/8/8/4k3/8/r3K3 w - - 0 1');
  if (!ending || typeof ending === 'string') throw new Error('Expected mate');
  expect(ending.exits).toHaveLength(5);
  expect(ending.exits.find((exit) => exit.square === 'f1')?.guards).toEqual([
    { piece: 'r', square: 'a1', color: 'b' },
  ]);
});

test('a protected queen cannot be captured, and checking pieces are distinct from guards', () => {
  const ending = studyEnding('7k/6Q1/5K2/8/8/8/8/8 b - - 0 1');
  if (!ending || typeof ending === 'string') throw new Error('Expected mate');
  expect(ending.checkers).toEqual([{ piece: 'q', color: 'w', square: 'g7' }]);
  expect(ending.exits.find((exit) => exit.square === 'g7')?.guards).toEqual([
    { piece: 'k', square: 'f6', color: 'w' },
  ]);
  expect(studyEnding('8/8/8/8/7b/4k3/8/r3K3 w - - 0 1')).toMatchObject({
    checkers: expect.arrayContaining([
      { piece: 'b', color: 'b', square: 'h4' },
      { piece: 'r', color: 'b', square: 'a1' },
    ]),
  });
});

test('material, the fifty-move rule and stalemate have different explanations', () => {
  expect(studyEnding('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).toBe('material');
  expect(studyEnding('4k3/8/8/8/8/8/8/R3K3 w - - 100 51')).toBe('fifty moves');
  expect(studyEnding('7k/5Q2/6K1/8/8/8/8/8 b - - 100 51')).toMatchObject({
    king: 'h8',
    checkers: [],
  });
  expect(studyEnding(new Chess().fen())).toBeNull();
  expect(studyEnding('invalid')).toBeNull();
});
