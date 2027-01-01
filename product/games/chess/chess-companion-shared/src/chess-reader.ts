import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { loadChess } from '@product/chess-rules-shared/moves';
import {
  boardAt,
  drawnOnBoard,
} from '@product/chess-rules-shared/position-reading';
import type { Chess, Color, PieceSymbol, Square } from 'chess.js';
import { fileOf, other, type PieceOn, squareAt } from './board-view';
import { moveUci } from './engine-move-code';
import { EngineSearch, mateDistance } from './engine-search';
import { slides } from './sight';
import { finished, type Slices } from './slices';

export type Reading = {
  readonly score: number;
  readonly mate: number | null;
  readonly mateMoves?: readonly string[] | undefined;
  readonly best: string;
  readonly raw: number;
};

const REVIEW_NODES = 24_000;
const REVIEW_DEPTH = 14;
const MAX_MATE_EXAMPLE = 3;
const SLOPE = 0.003_682_08;

function examplePlies(mate: number | null): number {
  return mate !== null && mate > 0 && mate <= MAX_MATE_EXAMPLE
    ? 2 * mate - 1
    : 0;
}

function winningShare(score: number): number {
  return 1 / (1 + Math.exp(-SLOPE * score));
}

export function shareOf(reading: Reading): number {
  if (reading.mate !== null) return reading.mate > 0 ? 1 : 0;
  return reading.score < -20_000 ? 0 : winningShare(reading.score);
}

export class ChessReader {
  private search: EngineSearch | null = null;
  private readonly nodes: number;

  constructor(nodes = REVIEW_NODES) {
    assert.positiveInteger(
      nodes,
      'chess reader node budget must be a positive integer'
    );
    this.nodes = nodes;
  }

  read(fen: string): Reading | null {
    return finished(this.reading(fen));
  }

  *reading(fen: string, without = 0): Slices<Reading | null> {
    assert.nonEmptyString(fen, 'chess reading requires a non-empty FEN');
    if (drawnOnBoard(fen)) return { score: 0, mate: null, best: '', raw: 0 };
    this.search = this.search?.turnTo(fen) ?? new EngineSearch(fen);
    const run = yield* this.search.search({
      depth: REVIEW_DEPTH,
      nodes: this.nodes,
      without,
    });
    if (run === null) return null;
    const mated = run.move === 0 && run.score < 0;
    const mate = mated ? null : mateDistance(run.score);
    const plies = examplePlies(mate);
    return {
      score: run.score,
      mate,
      mateMoves:
        without === 0 && plies ? this.search.line(run.move, plies) : undefined,
      best: run.move === 0 ? '' : moveUci(run.move),
      raw: run.move,
    };
  }
}

export function studyVariations(fen: string) {
  const board = boardAt(fen);
  if (board.isCheckmate() || drawnOnBoard(fen)) return [];
  const engine = new EngineSearch(fen);
  const sign = board.turn() === 'w' ? 1 : -1;
  const lines = [];
  let without = 0;
  for (let rank = 0; rank < 2; rank++) {
    const found = engine.best({ depth: 8, nodes: 6000, without });
    if (!found?.move) break;
    without = found.move;
    const actions = engine.line(found.move, 5);
    if (!actions.length) break;
    const score = found.score * sign;
    lines.push({ actions, score, mate: mateDistance(score) });
  }
  return lines;
}

export type KingExit = {
  readonly square: Square;
  readonly blocked: PieceSymbol | null;
  readonly guards: readonly PieceOn[];
};

export type TrappedKing = {
  readonly king: Square;
  readonly turn: Color;
  readonly checkers: readonly PieceOn[];
  readonly exits: readonly KingExit[];
};

function attackers(board: Chess, target: Square, color: Color): PieceOn[] {
  return board.attackers(target, color).map((square) => ({
    square,
    color,
    piece: present(board.get(square), 'piece attacking a king square').type,
  }));
}

function exitsAfterLeaving(
  board: Chess,
  king: Square,
  turn: Color
): KingExit[] {
  board.remove(king);
  const exits: KingExit[] = [];
  for (const [dx, dy] of slides('q')) {
    const square = squareAt(fileOf(king) + dx, Number(king[1]) + dy);
    if (!square) continue;
    const piece = board.get(square);
    const blocked = piece?.color === turn ? piece.type : null;
    const guards = blocked ? [] : attackers(board, square, other(turn));
    exits.push({ square, blocked, guards });
  }
  return exits;
}

export function studyEnding(
  fen: string
): TrappedKing | 'material' | 'fifty moves' | null {
  const board = loadChess(fen);
  if (!board) return null;
  if (!board.isCheckmate() && !board.isStalemate()) {
    if (board.isInsufficientMaterial()) return 'material';
    return board.isDrawByFiftyMoves() ? 'fifty moves' : null;
  }
  const turn = board.turn();
  const king = present(board.findPiece({ type: 'k', color: turn })[0], 'king');
  const checkers = attackers(board, king, other(turn));
  return { king, turn, checkers, exits: exitsAfterLeaving(board, king, turn) };
}
