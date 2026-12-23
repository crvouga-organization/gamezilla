import { expect, test } from 'bun:test';
import { readNotation, writePgn } from '@platform/chess-rules-shared/notation';

test('PGN and black-to-move FEN retain the initial position and legal main line', () => {
  const line = readNotation('1. e4 e5 2. Nf3 Nc6', 64);
  expect(line?.actions).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
  if (!line) throw new Error('No game');
  expect(readNotation(writePgn(line), 64)).toEqual(line);
  const position = '7k/8/8/8/8/8/1p6/4K3 b - - 0 42';
  expect(readNotation(position, 64)).toEqual({ position, actions: [] });
  const promotion = { position, actions: ['b2b1n'] };
  expect(readNotation(writePgn(promotion), 64)).toEqual(promotion);
});

test('invalid, incomplete, oversized and nonstandard records cannot replace a line', () => {
  for (const input of [
    '',
    'garbage',
    '1. e4 e5 2. Ke4',
    '1. e4 e5 2. Nf3',
    '[Variant "Atomic"]\n\n1. e4 *',
    '8/8/8/8/8/8/8/8 w - - 0 1',
  ])
    expect(readNotation(input, 2)).toBeNull();
});
