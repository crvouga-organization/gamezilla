import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import { numberlinkSeedPacks } from '@product/numberlink-shared/numberlink-seed-packs';
import { sokobanSeedPacks } from '@product/sokoban-shared/sokoban-seed-packs';
import { wordTilesSeedPacks } from '@product/word-tiles-shared/word-tiles-seed-packs';

export type PuzzlePackGameId = 'numberlink' | 'sokoban' | 'word-tiles';

export const GAME_PUZZLE_PACKS = [
  { gameId: 'numberlink', packs: numberlinkSeedPacks },
  { gameId: 'sokoban', packs: sokobanSeedPacks },
  { gameId: 'word-tiles', packs: wordTilesSeedPacks },
] as const satisfies readonly {
  readonly gameId: PuzzlePackGameId;
  readonly packs: readonly BundledPuzzlePack[];
}[];

export type GameWithPacks = (typeof GAME_PUZZLE_PACKS)[number]['gameId'];
