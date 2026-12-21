import { expect, test } from 'bun:test';
import { chessPositionInCheck } from '@libs/chess-rules-shared-ts/chess-rules';

test('only the side to move being attacked counts as check', () => {
  expect(chessPositionInCheck('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1')).toBe(true);
  expect(chessPositionInCheck('4k3/8/8/8/8/8/3R4/4K3 b - - 0 1')).toBe(false);
});

test('an unreadable position is never reported as check', () => {
  expect(chessPositionInCheck('')).toBe(false);
  expect(chessPositionInCheck('not a position')).toBe(false);
});
