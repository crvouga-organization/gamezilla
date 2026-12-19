import { expect, test } from 'bun:test';
import {
  historyMoveIndex,
  historyNotation,
} from '@libs/game-session-client-ts/history-notation';

test('numbered chess searches land immediately after the last complete move', () => {
  const find = historyNotation(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], true);
  expect(find('1. e4 e5 2.Nf3 Nc6')).toBe(4);
  expect(find('1... e5 2. Nf3')).toBe(3);
  expect(find('1.e4 1...e5\n2.Nf3 2...Nc6 3.Bb5')).toBe(5);
  expect(find('e5 2. Nf3')).toBe(3);
  expect(find('e5 nf3')).toBe(3);
  expect(find('2. f3')).toBeUndefined();
  expect(find('2. Nf3 N')).toBeUndefined();
});

test('move numbers disambiguate repetitions and must agree throughout the line', () => {
  const find = historyNotation(
    ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6'],
    true
  );
  expect(find('nf3 nf6')).toBe(2);
  expect(find('3.Nf3 Nf6')).toBe(6);
  expect(find('3...Nf6')).toBe(6);
  for (const term of [
    '2.Nf3',
    '3...Nf3',
    '1.Nf3 3...Nf6',
    '1.Nf3 Nf6 3.Ng1',
    'nf6 1.Nf3',
    '4.Nf3',
    '0.Nf3',
    '1..Nf6',
    '1. 1.Nf3',
    '1.Nf3 1...',
    '1.',
    '1',
  ])
    expect(find(term)).toBeUndefined();
});

test('numbered SAN distinguishes bishop captures from b-pawn captures', () => {
  const bishop = historyNotation(['Bxc3'], true);
  const pawn = historyNotation(['bxc3'], true);
  expect(bishop('1.Bxc3')).toBe(1);
  expect(bishop('1.bxc3')).toBeUndefined();
  expect(pawn('1. bxc3')).toBe(1);
  expect(pawn('1. Bxc3')).toBeUndefined();
  expect(bishop('bxc3')).toBe(1);
});

test('zeroes in castling preserve the exact wing and check suffix', () => {
  const find = historyNotation(['O-O', 'O-O-O+'], true);
  expect(find('1. 0-0 0-0-0+')).toBe(2);
  expect(find('1.O-O 1...O-O-O+')).toBe(2);
  expect(find('1.0-0-0')).toBeUndefined();
  expect(find('1...0-0-0')).toBeUndefined();
  expect(find('1...0-0-0#')).toBeUndefined();
});

test('numeric and multiword moves remain literal outside chess', () => {
  const find = historyNotation(['4', '3', 'Pop 4'], false);
  expect(find('4 3 pop 4')).toBe(3);
  expect(find('3 pop 4')).toBe(3);
  expect(find('1. 4 3')).toBeUndefined();
  expect(find('1...3')).toBeUndefined();
  expect(find('3 pop')).toBeUndefined();
  expect(find('2')).toBeUndefined();
  expect(historyNotation(['e4', 'e5'], false)('1.e4')).toBeUndefined();
});

test('cached move lists keep chess numbering separate from literal searches', () => {
  const index = historyMoveIndex();
  const labels = ['e4', 'e5'];
  expect(index(labels)?.('1.e4')).toBeUndefined();
  expect(index(labels, true)?.('1.e4')).toBe(1);
  expect(index(labels, false)?.('1.e4')).toBeUndefined();
  expect(index(labels, true)).toBe(index(labels, true));
});
