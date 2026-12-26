import { expect, test } from 'bun:test';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { PUZZLE_MODES } from '@platform/turn-game-shared/puzzle-modes';
import { warehousePuzzlePacks } from './warehouse-puzzle';

test('Daily Puzzles belong to Puzzle Practice alongside both puzzle sources', () => {
  expect(PUZZLE_MODES.practice).toEqual([
    'puzzle-packs',
    'puzzle-feed',
    'daily-puzzles',
  ]);
  expect(PUZZLE_MODES.challenges).toEqual(['sprint', 'survival']);
});

test('the Puzzle Packs catalog skips games without packs', () => {
  const catalog = createPuzzlePacksCatalog([
    { id: 'no-packs' },
    { id: 'warehouse', puzzlePacks: warehousePuzzlePacks },
  ]);
  expect(catalog.byId('no-packs')).toBeUndefined();
  expect(catalog.byId('warehouse')).toBe(warehousePuzzlePacks);
});

test('duplicate Puzzle Packs registrations cannot overwrite a game', () => {
  const game = { id: 'warehouse', puzzlePacks: warehousePuzzlePacks };
  expect(() => createPuzzlePacksCatalog([game, game])).toThrow(
    'Duplicate Puzzle Packs registration for game warehouse'
  );
});
