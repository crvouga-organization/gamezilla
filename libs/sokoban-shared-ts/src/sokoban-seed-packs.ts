import { puzzleDifficultyRank } from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';
import type { BundledPuzzlePack } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { analyzeSokobanSolution } from './boxoban-import';
import { sokobanBoxobanPacks, sokobanWarehousePacks } from './sokoban-catalog';
import { validateSokobanDefinition } from './sokoban-definition';
import { sokobanStarterPack } from './sokoban-starter-pack';

type PackOrderKey = {
  readonly tier: number;
  readonly medianPushes: number;
  readonly minPushes: number;
};

function pushCountOf(definition: string, witness: readonly string[]): number {
  const board = validateSokobanDefinition(definition);
  if (!board.valid) return 0;
  return analyzeSokobanSolution(board.value, witness.join('')).pushes;
}

function packOrderKey(pack: BundledPuzzlePack): PackOrderKey {
  const rank = puzzleDifficultyRank(pack.puzzles[0]?.difficulty ?? '');
  const pushes = pack.puzzles
    .map((puzzle) => pushCountOf(puzzle.definition, puzzle.witness))
    .toSorted((a, b) => a - b);
  return {
    tier: rank === -1 ? 99 : rank,
    medianPushes: pushes[Math.floor(pushes.length / 2)] ?? 0,
    minPushes: pushes[0] ?? 0,
  };
}

function comparePackOrder(a: BundledPuzzlePack, b: BundledPuzzlePack): number {
  const ka = packOrderKey(a);
  const kb = packOrderKey(b);
  return (
    ka.tier - kb.tier ||
    ka.medianPushes - kb.medianPushes ||
    ka.minPushes - kb.minPushes
  );
}

export const sokobanSeedPacks: readonly BundledPuzzlePack[] = [
  sokobanStarterPack,
  ...[...sokobanWarehousePacks, ...sokobanBoxobanPacks].sort(comparePackOrder),
];
