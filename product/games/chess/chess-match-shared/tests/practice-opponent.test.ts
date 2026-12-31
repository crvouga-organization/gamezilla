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

test('Advanced Kit prefers a rook check when the search also likes a quiet pawn push', () => {
  const fen = '4k3/5ppp/8/8/8/8/5PPP/R3K2R w KQ - 0 1';
  expect(practiceMove(fen, 'advanced', 'ellis', () => 0)).toBe('g2g4');
  expect(practiceMove(fen, 'advanced', 'kit', () => 0)).toBe('a1a8');
});

test.each(['sharp', 'skilled'] as const)(
  'at %s Rue develops a knight while Kit keeps the central pawn break',
  (level) => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(practiceMove(fen, level, 'ellis', () => 0)).toBe('d2d4');
    expect(practiceMove(fen, level, 'kit', () => 0)).toBe('d2d4');
    expect(practiceMove(fen, level, 'rue', () => 0)).toBe('b1c3');
  }
);

test('Summit keeps a winning capture and plays the only escape from check', () => {
  const freeQueen = '6k1/8/8/3q4/8/8/8/3R2K1 w - - 0 1';
  const onlyEscape = 'k7/8/2K5/8/8/8/8/R7 b - - 0 1';
  expect(practiceMove(freeQueen, 'summit', 'rue', () => 0)).toBe('d1d5');
  expect(practiceMove(onlyEscape, 'summit', 'kit', () => 0)).toBe('a8b8');
});
