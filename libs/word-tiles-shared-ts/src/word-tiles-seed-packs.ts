import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  BundledPuzzle,
  BundledPuzzlePack,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import catalog from './word-tiles-catalog.json';
import { DEFAULT_LEXICON_KEY } from './word-tiles-lexicon';
import { encodePuzzle } from './word-tiles-puzzle';
import { THREE_RACK_RELAY_PACK } from './word-tiles-relay-starter';
import { RULESET } from './word-tiles-ruleset';

type CatalogPuzzleEntry = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly difficulty: string;
  readonly board: string;
  readonly rack: string;
  readonly nextRacks?: readonly string[];
  readonly target: number;
  readonly witness: readonly string[];
};

type CatalogPackEntry = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly difficulty: string;
  readonly puzzles: readonly CatalogPuzzleEntry[];
};

function parseNextRacks(
  puzzleId: string,
  raw: readonly string[] | undefined
): readonly [string, string] | undefined {
  if (raw === undefined) return undefined;
  const first = raw[0];
  const second = raw[1];
  if (raw.length === 2 && first !== undefined && second !== undefined)
    return [first, second];
  throw new Error(`${puzzleId}: expected two nextRacks entries`);
}

function puzzleOf(entry: CatalogPuzzleEntry): BundledPuzzle {
  const nextRacks = parseNextRacks(entry.id, entry.nextRacks);
  return {
    id: entry.id,
    title: entry.title,
    description: entry.description,
    difficulty: entry.difficulty,
    definition: encodePuzzle({
      ruleset: RULESET.id,
      lexicon: DEFAULT_LEXICON_KEY,
      board: entry.board,
      rack: entry.rack,
      ...(nextRacks ? { nextRacks } : {}),
      target: entry.target,
    }),
    witness: entry.witness,
  };
}

function packOf(pack: CatalogPackEntry): BundledPuzzlePack {
  return {
    id: pack.id,
    title: pack.title,
    description: pack.description,
    puzzles: pack.puzzles.map(puzzleOf),
  };
}

const verifiedCatalog: {
  readonly format: number;
  readonly packs: readonly CatalogPackEntry[];
} = catalog;

const catalogPacks: readonly BundledPuzzlePack[] =
  verifiedCatalog.packs.map(packOf);

export const wordTilesSeedPacks: readonly BundledPuzzlePack[] = [
  THREE_RACK_RELAY_PACK,
  ...catalogPacks,
];

const dailyPuzzles = wordTilesSeedPacks.flatMap((pack) => pack.puzzles);
export function dailyWordTiles(now: number): BundledPuzzle {
  const day = Math.floor(now / 86400000);
  const count = dailyPuzzles.length;
  assert.positiveInteger(
    count,
    'word tiles daily puzzle catalog must be non-empty'
  );
  const puzzle = dailyPuzzles[(((day * 37) % count) + count) % count];
  if (!puzzle) throw new Error('Daily puzzle unavailable');
  return puzzle;
}
