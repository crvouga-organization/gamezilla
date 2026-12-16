import { puzzleDifficultyRank } from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';
import type { BundledPuzzlePack } from '@pkgs/turn-game-shared-ts/puzzle-content';
import catalog from './numberlink-catalog.json';
import { type CatalogEntry, CatalogPuzzle } from './numberlink-catalog-puzzle';
import { crossroads } from './numberlink-crossroads';
import { parseNumberlinkNotation } from './numberlink-notation';
import { analyzeGridQuality } from './numberlink-path-validation';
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

type PackRankKey = {
  readonly tier: number;
  readonly special: number;
  readonly medianArea: number;
  readonly medianTurns: number;
};

function middleArea(pack: BundledPuzzlePack): number {
  const sample = pack.puzzles[Math.floor(pack.puzzles.length / 2)];
  const parsed = sample ? parseNumberlinkNotation(sample.definition) : null;
  return parsed?.valid ? parsed.value.width * parsed.value.height : 0;
}

function rawTurnsOf(packId: string, puzzleId: string): number {
  const sourcePack = [...catalog.packs, ...tsunagiCatalog.packs].find(
    (item) => item.id === packId
  );
  if (!sourcePack) return 0;
  const entry = sourcePack.puzzles.find(
    (item) => `${sourcePack.id}-${item.id}` === puzzleId
  );
  return entry ? analyzeGridQuality(entry.board, entry.solution).turns : 0;
}

function packRankKey(pack: BundledPuzzlePack): PackRankKey {
  const tier = puzzleDifficultyRank(pack.puzzles[0]?.difficulty ?? '');
  const special = pack.id === crossroads.id ? 1 : 0;
  const middle = pack.puzzles[Math.floor(pack.puzzles.length / 2)];
  return {
    tier: tier === -1 ? 99 : tier,
    special,
    medianArea: middleArea(pack),
    medianTurns: middle ? rawTurnsOf(pack.id, middle.id) : 0,
  };
}

export const numberlinkShippedPacks: readonly BundledPuzzlePack[] = [
  ...numberlinkCatalogPacks,
  ...numberlinkImportedPacks,
  crossroads,
].sort((a, b) => {
  const ka = packRankKey(a);
  const kb = packRankKey(b);
  return (
    ka.tier - kb.tier ||
    ka.special - kb.special ||
    ka.medianArea - kb.medianArea ||
    ka.medianTurns - kb.medianTurns
  );
});
