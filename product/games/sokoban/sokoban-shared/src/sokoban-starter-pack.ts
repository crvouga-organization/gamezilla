import {
  type DailyPuzzles,
  dealShelves,
  numberedShelf,
} from '@platform/turn-game-shared/daily-puzzles';
import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import warehouseBasics from './catalog/warehouse-basics.json';

export const sokobanStarterPack: BundledPuzzlePack = warehouseBasics;

export const sokobanDaily: DailyPuzzles = [
  {
    firstNumber: 1,
    puzzleIds: [
      ...dealShelves([
        numberedShelf('sokoban-packing', 64),
        numberedShelf('sokoban-sorting', 64),
        numberedShelf('sokoban-boxoban-medium-3', 64),
        numberedShelf('sokoban-boxoban-unfiltered-1', 64),
        numberedShelf('sokoban-boxoban-unfiltered-3', 64),
        numberedShelf('sokoban-transfer', 64),
        numberedShelf('sokoban-freight', 64),
        numberedShelf('sokoban-dispatch', 64),
        numberedShelf('sokoban-boxoban-hard-1', 64),
        numberedShelf('sokoban-boxoban-unfiltered-2', 64),
        numberedShelf('sokoban-boxoban-medium-1', 64),
        numberedShelf('sokoban-boxoban-medium-2', 64),
      ]),
      ...dealShelves([
        numberedShelf('sokoban-receiving', 64),
        numberedShelf('sokoban-dry-dock', 64),
        numberedShelf('sokoban-stockroom', 64),
        numberedShelf('sokoban-boxoban-hard-2', 64),
        [
          'sokoban-starter-1',
          'sokoban-starter-2',
          'sokoban-starter-3',
          'sokoban-starter-4',
        ],
        numberedShelf('sokoban-boxoban-hard-3', 64),
      ]),
    ],
  },
];
