import type {
  GameBots,
  GameRecordMetadata,
  GameRules,
} from '@platform/turn-game-shared/game-rules';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import {
  chess960Initial,
  chess960Start,
  isChess960,
} from '@product/chess-rules-shared/chess960-position';
import { canCheckmate } from '@product/chess-rules-shared/mating-material';
import { DEFAULT_POSITION } from 'chess.js';
import { chessActions, chessStalemate } from './chess-actions';
import { chooseChessBotMove } from './chess-bots';
import {
  boardForRecord,
  chessMoves,
  playChess,
  replayChess,
} from './chess-line';
import { readChessPosition } from './chess-position';
import { chess960Record, chessRecord } from './chess-record';
import { chess960Moves, playChess960, replayChess960 } from './chess960-line';

export {
  capturedPiecesText,
  materialAdvantageLabel,
  materialBalance,
} from '@product/chess-rules-shared/material';
export { chessMoveInput } from './chess-line';

export function chessPositionDraw(position: string): string | null {
  const board = readChessPosition(position);
  if (!board || board.isCheckmate()) return null;
  if (chessStalemate(board, position)) return 'stalemate';
  if (board.isInsufficientMaterial()) return 'insufficient material';
  return board.isDrawByFiftyMoves() ? 'fifty moves' : null;
}

export function chessSideInCheck(position: string): 'white' | 'black' | null {
  const board = readChessPosition(position);
  if (!board?.inCheck()) return null;
  return board.turn() === 'w' ? 'white' : 'black';
}

export type ChessRulesChoice = 'standard' | 'chess960';

export function chessRulesOf(position: string): ChessRulesChoice {
  return isChess960(position) ? 'chess960' : 'standard';
}

function drawnStart(seed: string): string {
  return chess960Initial(createSeededRng(seed).int(960));
}

function unplayed(position: string): boolean {
  const start = chess960Start(position);
  return (
    position === (start === null ? DEFAULT_POSITION : chess960Initial(start))
  );
}

const configuration: NonNullable<GameRules['configuration']> = {
  apply(position, choice, seed = '') {
    if (!unplayed(position)) return null;
    if (choice === 'standard') return DEFAULT_POSITION;
    if (choice !== 'chess960') return null;
    return isChess960(position) ? position : drawnStart(seed);
  },
  restart(position) {
    if (!isChess960(position)) return DEFAULT_POSITION;
    return unplayed(position) ? position : drawnStart(position);
  },
};

function createPositionRecognizer(): GameRules['recognizes'] {
  let accepted: string | null = null;
  return (position) => {
    if (accepted !== null && position === accepted) return true;
    if (readChessPosition(position) === null) return false;
    if (position.length <= 160) accepted = position;
    return true;
  };
}

export const chessRules: GameRules = {
  id: 'chess',
  configuration,
  recognizes: createPositionRecognizer(),
  initial: () => DEFAULT_POSITION,
  play: (position, ...move) =>
    isChess960(position)
      ? playChess960(position, ...move)
      : playChess(position, ...move),
  replay: (actions, ply, retained) =>
    retained !== undefined && isChess960(retained)
      ? replayChess960(actions, ply, retained)
      : replayChess(actions, ply),
  legal: chessActions,
  canWin: (position, side) => {
    const board = readChessPosition(position);
    return board !== null && canCheckmate(board, side === 'white' ? 'w' : 'b');
  },
  moves: (position, ...line) =>
    isChess960(position)
      ? chess960Moves(position, ...line)
      : chessMoves(position, ...line),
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
  if (!isChess960(position))
    return chessRecord(boardForRecord(position, history), metadata);
  const moves = history === '' ? [] : chess960Moves(position, history, []);
  return chess960Record(moves[0]?.before ?? position, moves, metadata);
}
