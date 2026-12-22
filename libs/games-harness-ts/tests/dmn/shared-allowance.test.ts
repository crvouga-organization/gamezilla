import { expect, test } from 'bun:test';
import { gamesSharingAllowance } from './shared-allowance';

test('regression: one game offering puzzles shares its allowance with no other game', () => {
  expect(gamesSharingAllowance(['chess'])).toEqual([]);
  expect(gamesSharingAllowance([])).toEqual([]);
});

test('two games offering puzzles each share the allowance with the other', () => {
  expect(gamesSharingAllowance(['chess', 'sokoban'])).toEqual([
    'chess',
    'sokoban',
  ]);
});
