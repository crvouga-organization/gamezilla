import { expect, test } from 'bun:test';
import { START_FEN } from '../src/fen';
import { openingBucket } from '../src/opening-position';

test('the archive and the board use the same file across move counters', () => {
  expect(openingBucket(START_FEN)).toBe(28);
  expect(openingBucket(START_FEN.replace('0 1', '8 5'))).toBe(28);
  expect(openingBucket(START_FEN.replaceAll(' ', '  '))).toBe(28);
});

test('published opening keys include the turn, castling and en passant', () => {
  expect(openingBucket(START_FEN.replace(' w ', ' b '))).toBe(173);
  expect(openingBucket(START_FEN.replace('KQkq', '-'))).toBe(73);
  const afterD5 = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq';
  expect(openingBucket(afterD5 + ' d6 0 3')).toBe(181);
  expect(openingBucket(afterD5 + ' - 0 3')).toBe(182);
});
