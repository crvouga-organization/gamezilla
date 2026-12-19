import type { BundledPuzzlePack } from '@pkgs/turn-game-shared-ts/puzzle-content';
import catalog from './numberlink-catalog.json';
import { type CatalogEntry, CatalogPuzzle } from './numberlink-catalog-puzzle';
import { crossroads } from './numberlink-crossroads';
import { seams, signals } from './numberlink-routes';
import tsunagiCatalog from './numberlink-tsunagi-catalog.json';

type CatalogPack = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly difficulty: string;
  readonly puzzles: readonly CatalogEntry[];
};

function packOf(pack: CatalogPack): BundledPuzzlePack {
  return {
    id: pack.id,
    title: pack.title,
    description: pack.description,
    puzzles: pack.puzzles.map((entry) => new CatalogPuzzle(pack, entry)),
  };
}

export const numberlinkCatalogSource: {
  readonly format: number;
  readonly packs: readonly CatalogPack[];
} = catalog;

export const numberlinkCatalogPacks: readonly BundledPuzzlePack[] =
  catalog.packs.map(packOf);

export const numberlinkImportedSource: typeof tsunagiCatalog = tsunagiCatalog;

export const numberlinkImportedPacks: readonly BundledPuzzlePack[] =
  tsunagiCatalog.packs.map(packOf);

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

export const numberlinkShippedPacks: readonly BundledPuzzlePack[] = [
  ...numberlinkCatalogPacks,
  ...numberlinkImportedPacks,
  crossroads,
  signals,
  seams,
].sort((a, b) => packDifficultyRank(a) - packDifficultyRank(b));
