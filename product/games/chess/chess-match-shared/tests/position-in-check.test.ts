import { expect, test } from 'bun:test';
import {
  chessRules,
  chessSideInCheck,
} from '@product/chess-match-shared/chess-rules';

test('only the side to move being attacked counts as check', () => {
  expect(chessSideInCheck('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1')).toBe('black');
  expect(chessSideInCheck('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1')).toBe('white');
  expect(chessSideInCheck('4k3/8/8/8/8/8/3R4/4K3 b - - 0 1')).toBeNull();
});

test('an unreadable position is never reported as check', () => {
  expect(chessSideInCheck('')).toBeNull();
  expect(chessSideInCheck('not a position')).toBeNull();
});

test('repeat recognition still checks changed positions and the side to move', () => {
  const checked = '4k3/8/8/8/8/8/4R3/4K3 b - - 0 1';
  const otherTurn = checked.replace(' b ', ' w ');
  for (const position of [
    checked,
    checked,
    otherTurn,
    otherTurn,
    checked,
    checked + ' ',
    '',
    chessRules.initial(),
    checked,
  ]) {
    expect(chessRules.recognizes(position)).toBe(
      position === checked || position === chessRules.initial()
    );
  }
});
