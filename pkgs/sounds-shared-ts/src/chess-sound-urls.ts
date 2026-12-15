import { soundAssetUrls } from './sound-urls';

export const chessSoundUrls = {
  move: soundAssetUrls['chess.move'],
  capture: soundAssetUrls['chess.capture'],
  check: soundAssetUrls['chess.check'],
  checkmate: soundAssetUrls['chess.checkmate'],
  stalemate: soundAssetUrls['chess.stalemate'],
  castle: soundAssetUrls['chess.castle'],
  promote: soundAssetUrls['chess.promote'],
  illegal: soundAssetUrls['chess.illegal'],
  gameEnd: soundAssetUrls['chess.gameEnd'],
} as const;

export type ChessSoundUrlId = keyof typeof chessSoundUrls;
