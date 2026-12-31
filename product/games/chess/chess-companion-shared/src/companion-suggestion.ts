import {
  boardAt,
  chess960Castles,
  drawnOnBoard,
} from '@product/chess-rules-shared/position-reading';
import type { PieceSymbol, Square } from 'chess.js';
import { ChessReader } from './chess-reader';
import { type MoveFact, meritsOf } from './move-facts';

export type ChessSuggestion = {
  readonly uci: string;
  readonly san: string;
  readonly piece: PieceSymbol;
  readonly from: Square;
  readonly movable: readonly Square[];
  readonly mate: number | null;
  readonly merits: readonly MoveFact[];
};

const SUGGESTION_NODES = 40_000;

export function suggestChessMove(fen: string): ChessSuggestion | null {
  const chess = boardAt(fen);
  if (chess.isCheckmate() || drawnOnBoard(fen)) return null;
  const reading = new ChessReader(SUGGESTION_NODES).read(fen);
  if (reading === null || reading.best === '') return null;
  const castles = chess960Castles(fen);
  const movable = [
    ...new Set([
      ...chess.moves({ verbose: true }).map((legal) => legal.from),
      ...castles.map((castle) => castle.king),
    ]),
  ];
  const castle = castles.find(({ uci }) => uci === reading.best);
  const { san, piece, from } =
    castle === undefined
      ? chess.move(reading.best)
      : { san: castle.san, piece: 'k' as const, from: castle.king };
  return {
    uci: reading.best,
    san,
    piece,
    from,
    movable,
    mate: reading.mate !== null && reading.mate > 0 ? reading.mate : null,
    merits: meritsOf({ before: fen, uci: reading.best }),
  };
}
