import type {
  GameBots,
  GameRecordMetadata,
  GameRules,
} from '@platform/turn-game-shared/game-rules';
import { canCheckmate } from '@product/chess-rules-shared/mating-material';
import { DEFAULT_POSITION } from 'chess.js';
import { chooseChessBotMove } from './chess-bots';
import {
  boardForRecord,
  chessMoves,
  playChess,
  replayChess,
} from './chess-line';
import { playablePosition, readChessPosition } from './chess-position';
import { chessRecord } from './chess-record';

export {
  capturedPiecesText,
  materialAdvantageLabel,
  materialBalance,
} from '@product/chess-rules-shared/material';
export { chessMoveInput } from './chess-line';

export function chessPositionDraw(position: string): string | null {
  const board = readChessPosition(position);
  if (!board || board.isCheckmate()) return null;
  if (board.isStalemate()) return 'stalemate';
  if (board.isInsufficientMaterial()) return 'insufficient material';
  return board.isDrawByFiftyMoves() ? 'fifty moves' : null;
}

export function chessSideInCheck(position: string): 'white' | 'black' | null {
  const board = readChessPosition(position);
  if (!board?.inCheck()) return null;
  return board.turn() === 'w' ? 'white' : 'black';
}

function legalActions(position: string): readonly string[] {
  const board = playablePosition(position);
  if (!board) return [];
  return board
    .moves({ verbose: true })
    .map((m) => m.from + m.to + (m.promotion ?? ''));
}
export const chessRules: GameRules = {
  id: 'chess',
  recognizes: (position) => readChessPosition(position) !== null,
  initial: () => DEFAULT_POSITION,
  play: playChess,
  replay: replayChess,
  legal: legalActions,
  canWin: (position, side) => {
    const board = readChessPosition(position);
    return board !== null && canCheckmate(board, side === 'white' ? 'w' : 'b');
  },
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
  return chessRecord(boardForRecord(position, history), metadata);
}
