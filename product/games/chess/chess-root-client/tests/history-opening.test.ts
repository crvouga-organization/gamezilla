import { expect, test } from 'bun:test';
import { historyOpening } from '@product/chess-root-client/chess-opening-lines';

test('a standard match and a space use the same opening names', () => {
  expect(historyOpening('[Event "?"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 *')).toBe(
    'Italian Game'
  );
  expect(historyOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])).toBe(
    'Italian Game'
  );
  expect(historyOpening('1. e4 c5 2. Nf3 d6 3. d4 *')).toBe('Sicilian Defense');
  expect(
    historyOpening('[Variant "Chess960"]\n\n1. e4 c5 2. Nf3 *')
  ).toBeNull();
  expect(
    historyOpening(
      '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 1-0'
    )
  ).toBe('Italian Game');
  expect(
    historyOpening(
      '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
    )
  ).toBe('Open Game');
  expect(historyOpening('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#')).toBe(
    'Open Game'
  );
});
