import { present } from '@platform/assert-shared/present';
import { deferredModule } from '@platform/async-shared/deferred';
import type {
  BundledPuzzlePack,
  PuzzlePacks,
} from '@platform/turn-game-shared/game-puzzle-packs';
import type { GameWithPacks } from './game-puzzle-packs';

export type BuiltInPacks = Pick<PuzzlePacks, 'rulesVersion'> & {
  readonly packs: readonly BundledPuzzlePack[];
};

const NUMBERLINK = deferredModule(
  () => import('@product/numberlink-shared/numberlink-game')
);
const NUMBERLINK_PACKS = deferredModule(
  () => import('@product/numberlink-shared/numberlink-seed-packs')
);
const SOKOBAN = deferredModule(
  () => import('@product/sokoban-shared/sokoban-game')
);
const SOKOBAN_PACKS = deferredModule(
  () => import('@product/sokoban-shared/sokoban-seed-packs')
);
const WORD_TILES = deferredModule(
  () => import('@product/word-tiles-shared/word-tiles-game')
);
const WORD_TILES_PACKS = deferredModule(
  () => import('@product/word-tiles-shared/word-tiles-seed-packs')
);

function shippedWith(
  game: { readonly id: string; readonly puzzlePacks?: PuzzlePacks },
  packs: readonly BundledPuzzlePack[]
): BuiltInPacks {
  const { rulesVersion } = present(
    game.puzzlePacks,
    `puzzle packs of ${game.id}`
  );
  return { rulesVersion, packs };
}

async function numberlinkPacks(): Promise<BuiltInPacks> {
  const [game, packs] = await Promise.all([
    NUMBERLINK.load(),
    NUMBERLINK_PACKS.load(),
  ]);
  return shippedWith(game.numberlinkGameShared, packs.numberlinkSeedPacks);
}

async function sokobanPacks(): Promise<BuiltInPacks> {
  const [game, packs] = await Promise.all([
    SOKOBAN.load(),
    SOKOBAN_PACKS.load(),
  ]);
  return shippedWith(game.sokobanGameShared, packs.sokobanSeedPacks);
}

async function wordTilesPacks(): Promise<BuiltInPacks> {
  const [game, packs] = await Promise.all([
    WORD_TILES.load(),
    WORD_TILES_PACKS.load(),
  ]);
  return shippedWith(game.wordTilesGameShared, packs.wordTilesSeedPacks);
}

const PACKS_OF: Readonly<Record<GameWithPacks, () => Promise<BuiltInPacks>>> = {
  numberlink: numberlinkPacks,
  sokoban: sokobanPacks,
  'word-tiles': wordTilesPacks,
};

function hasPacks(gameId: string): gameId is GameWithPacks {
  return Object.hasOwn(PACKS_OF, gameId);
}

export async function loadBuiltInPacks(
  gameId: string
): Promise<BuiltInPacks | undefined> {
  return hasPacks(gameId) ? PACKS_OF[gameId]() : undefined;
}
