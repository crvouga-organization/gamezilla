import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import boxoban from './catalog/boxoban.json';
import warehouses from './catalog/warehouses.json';
import { sokobanStarterPack } from './sokoban-starter-pack';

type CatalogPack = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly difficulty: string;
  readonly puzzles: readonly {
    readonly id: string;
    readonly title: string;
    readonly board: string;
    readonly solution: string;
  }[];
};

function packOf(pack: CatalogPack): BundledPuzzlePack {
  return {
    id: pack.id,
    title: pack.title,
    description: pack.description,
    puzzles: pack.puzzles.map((puzzle) => ({
      id: puzzle.id,
      title: puzzle.title,
      description: '',
      difficulty: pack.difficulty,
      definition: puzzle.board,
      witness: [...puzzle.solution],
    })),
  };
}

export const sokobanWarehousePacks: readonly BundledPuzzlePack[] =
  warehouses.map(packOf);

export const sokobanBoxobanSource: typeof boxoban = boxoban;

export const sokobanBoxobanPacks: readonly BundledPuzzlePack[] =
  boxoban.packs.map(packOf);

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
