import type { ChessHistoryCodecPort } from '@product/match-history-shared/match-history-codec';
import {
  CHESS_HISTORY_FORMAT_VERSION,
  decodeChessHistory,
  encodeChessHistory,
} from './history-codec';

export const chessHistoryCodecAdapter: ChessHistoryCodecPort = {
  version: CHESS_HISTORY_FORMAT_VERSION,
  encode: (input) => encodeChessHistory(input),
  decode: (bytes) => decodeChessHistory(bytes),
};
