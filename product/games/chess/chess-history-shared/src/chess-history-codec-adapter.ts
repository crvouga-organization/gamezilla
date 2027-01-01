import { readChessPosition } from '@product/chess-match-shared/chess-position';
import { isChess960 } from '@product/chess-rules-shared/chess960-position';
import type { ChessHistoryCodecPort } from '@product/match-history-shared/match-history-codec';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import {
  CHESS_HISTORY_FORMAT_VERSION,
  decodeChessHistory,
  encodeChessHistory,
} from './history-codec';

function startFenFromHeaders(
  headers: Readonly<Record<string, string>>
): string | undefined {
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === 'fen' && value.length > 0) return value;
  }
  return undefined;
}

function encodeEmptyPgn(input: {
  readonly fen: string;
  readonly remainingClocksMs?: readonly (number | null)[];
}) {
  const isCustom =
    input.fen.length > 0 &&
    input.fen !== DEFAULT_POSITION &&
    readChessPosition(input.fen) !== null;
  return encodeChessHistory({
    moves: [],
    ...(isCustom ? { startFen: input.fen } : {}),
    ...(input.remainingClocksMs?.length === 0 ? { remainingClocksMs: [] } : {}),
  });
}

function encodeChessFromPgn(input: {
  readonly pgn: string;
  readonly fen: string;
  readonly remainingClocksMs?: readonly (number | null)[];
}) {
  if (isChess960(input.fen)) {
    return {
      ok: false as const,
      error: {
        code: 'unsupported-variant',
        message: 'this format cannot keep Chess960 castling rights',
      },
    };
  }
  if (input.pgn.trim().length === 0) return encodeEmptyPgn(input);
  const board = new Chess();
  try {
    board.loadPgn(input.pgn);
  } catch {
    return {
      ok: false as const,
      error: { code: 'invalid-pgn', message: 'cannot parse chess PGN' },
    };
  }
  const startFen = startFenFromHeaders(board.getHeaders());
  if (startFen !== undefined && isChess960(startFen)) {
    return {
      ok: false as const,
      error: {
        code: 'unsupported-variant',
        message: 'this format cannot keep Chess960 castling rights',
      },
    };
  }
  const moves = board.history({ verbose: true }).map((move) => move.lan);
  const clocks =
    input.remainingClocksMs?.length === moves.length
      ? input.remainingClocksMs
      : undefined;
  return encodeChessHistory({
    moves,
    ...(startFen === undefined ? {} : { startFen }),
    ...(clocks === undefined ? {} : { remainingClocksMs: clocks }),
  });
}

export const chessHistoryCodecAdapter: ChessHistoryCodecPort = {
  version: CHESS_HISTORY_FORMAT_VERSION,
  encode: (input) => encodeChessHistory(input),
  encodeFromPgn: encodeChessFromPgn,
  decode: (bytes) => decodeChessHistory(bytes),
};
