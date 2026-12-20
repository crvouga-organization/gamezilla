import { canCheckmate } from '@pkgs/chess-rules-shared-ts/mating-material';
import type {
  GameBots,
  GameRecordMetadata,
  GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { Chess, DEFAULT_POSITION, validateFen } from 'chess.js';
import { chooseChessBotMove } from './chess-bots';
import { chessMoves, playChess, replayChess } from './chess-line';
import { chessRecord } from './chess-record';

export {
  capturedPiecesText,
  type MaterialBalance,
  materialAdvantageLabel,
  materialBalance,
} from '@pkgs/chess-rules-shared-ts/material';
export { chessMoveInput } from './chess-line';

export function chessPositionDraw(position: string): string | null {
  if (!validateFen(position).ok) return null;
  const board = new Chess(position);
  if (board.isStalemate()) return 'stalemate';
  if (board.isInsufficientMaterial()) return 'insufficient material';
  return board.isDrawByFiftyMoves() ? 'fifty moves' : null;
}
export function chessPositionInCheck(position: string): boolean {
  return validateFen(position).ok && new Chess(position).inCheck();
}
function legalActions(board: Chess): readonly string[] {
  return board
    .moves({ verbose: true })
    .map((m) => m.from + m.to + (m.promotion ?? ''));
}
export const chessRules: GameRules = {
  id: 'chess',
  recognizes: (position) => validateFen(position).ok,
  initial: () => DEFAULT_POSITION,
  play: playChess,
  replay: replayChess,
  legal: (position) => legalActions(new Chess(position)),
  canWin: (position, side) =>
    canCheckmate(new Chess(position), side === 'white' ? 'w' : 'b'),
  moves: chessMoves,
};
export const chessBots: GameBots = {
  difficulties: ['easy', 'medium', 'hard'],
  choose: chooseChessBotMove,
};
export function chessGameRecord(
  position: string,
  history: string,
  metadata: GameRecordMetadata
): string {
  const board = new Chess(position);
  if (history !== '') board.loadPgn(history);
  return chessRecord(board, metadata);
}
