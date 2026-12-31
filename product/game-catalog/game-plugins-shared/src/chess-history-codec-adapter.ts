import {
  CHESS_HISTORY_FORMAT_VERSION,
  decodeChessHistory,
  encodeChessHistory,
} from '@product/chess-history-shared/history-codec';
import type { ChessHistoryCodecPort } from '@product/game-matchmaking-shared/match-history-codec';

export const chessHistoryCodecAdapter: ChessHistoryCodecPort = {
  version: CHESS_HISTORY_FORMAT_VERSION,
  encode: (input) => encodeChessHistory(input),
  decode: (bytes) => decodeChessHistory(bytes),
};
