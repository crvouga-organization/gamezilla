import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import { sokobanBoxobanPacks, sokobanWarehousePacks } from './sokoban-catalog';
import { sokobanStarterPack } from './sokoban-starter-pack';

const DIFFICULTY_RANK: ReadonlyMap<string, number> = new Map([
  ['Beginner', 0],
  ['Easy', 1],
  ['Medium', 2],
  ['Hard', 3],
  ['Expert', 4],
  ['Master', 5],
]);

function packDifficultyRank(pack: BundledPuzzlePack): number {
  const difficulty = pack.puzzles[0]?.difficulty ?? '';
  return DIFFICULTY_RANK.get(difficulty) ?? DIFFICULTY_RANK.size;
}

export const sokobanSeedPacks: readonly BundledPuzzlePack[] = [
  sokobanStarterPack,
  ...[...sokobanWarehousePacks, ...sokobanBoxobanPacks].sort(
    (a, b) => packDifficultyRank(a) - packDifficultyRank(b)
  ),
];
