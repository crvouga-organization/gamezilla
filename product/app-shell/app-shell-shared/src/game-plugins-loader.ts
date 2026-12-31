import { composeSubs } from '@product/app-module-shared/compose';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { chessHistoryCodecAdapter } from '@product/game-plugins-shared/chess-history-codec-adapter';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { gamePuzzleSubs } from '@product/game-puzzle-shared/sub';

export const LOADED_GAME_PLUGINS = {
  games: GAME_DEFINITIONS,
  turnGames: TURN_GAMES,
  chessHistoryCodec: chessHistoryCodecAdapter,
  puzzlePacksCatalog: composeSubs(gamePuzzleSubs(GAME_DEFINITIONS))
    .puzzlePacksCatalog,
} as const;
