import { expect, test } from 'bun:test';
import { levels, practiceMove } from '../src/practice-opponent';

const bait = '6k1/8/4p3/3p4/8/2N5/8/6K1 w - - 0 1';
const queen = '6k1/8/4p3/3p4/8/8/8/3Q2K1 w - - 0 1';
const loose = '6k1/8/8/3p4/8/8/8/3Q2K1 w - - 0 1';
const mate = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';

test('the first level grabs the pawn while Steady notices the recapture', () => {
  expect(practiceMove(loose, 'first', 'ellis', () => 0)).toBe('d1d5');
  expect(practiceMove(queen, 'first', 'ellis', () => 0)).not.toBe('d1d5');
  expect(practiceMove(bait, 'first', 'ellis', () => 0)).toBe('c3d5');
  expect(practiceMove(bait, 'steady', 'ellis', () => 0)).not.toBe('c3d5');
});

test('all levels take mate even when they prefer quiet moves', () => {
  for (const { key } of levels)
    expect(practiceMove(mate, key, 'rue', () => 0.9)).toBe('d1d8');
});

test('no move in stalemate', () => {
  expect(
    practiceMove('k7/8/1QK5/8/8/8/8/8 b - - 0 1', 'first', 'kit', () => 0)
  ).toBeNull();
});

test('out of book at equal strength, Kit checks and Rue castles', () => {
  const fen = '4k3/5ppp/8/8/8/8/5PPP/R3K2R w KQ - 0 1';
  expect(practiceMove(fen, 'steady', 'kit', () => 0.5)).toBe('a1a8');
  expect(practiceMove(fen, 'steady', 'rue', () => 0.5)).toBe('e1g1');
  expect(practiceMove(fen, 'steady', 'ellis', () => 0.5)).toBe('g2g4');
});
