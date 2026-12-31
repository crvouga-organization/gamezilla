import {
  boardAt,
  homeFiles,
  mayCastle,
} from '@product/chess-rules-shared/position-reading';
import type { Chess, Move } from 'chess.js';
import { minorsAtHome } from './army';
import { fileOf, other, rankFor } from './board-view';

export type Lapse = {
  readonly kind:
    | 'early queen'
    | 'gives up castling'
    | 'loosens king'
    | 'moves again'
    | 'slow pawn';
};

const OPENING_PLIES = 20;

function plyOf(fen: string): number {
  const [, turn = 'w', , , , full = '1'] = fen.split(' ');
  return (Number(full) - 1) * 2 + (turn === 'w' ? 0 : 1);
}

type Waste = (before: Chess, move: Move, home: boolean) => boolean;

function isAttacked(before: Chess, move: Move): boolean {
  return before.attackers(move.from, other(move.color)).length > 0;
}

const WASTES: readonly (readonly [Lapse['kind'], waiting: number, Waste])[] = [
  ['early queen', 3, (_before, move, home) => move.piece === 'q' && home],
  [
    'moves again',
    2,
    (before, move, home) =>
      'nb'.includes(move.piece) && !home && !isAttacked(before, move),
  ],
  [
    'slow pawn',
    3,
    (_before, move) =>
      move.piece === 'p' &&
      /^[ah]/.test(move.to) &&
      rankFor(move.color, move.to) >= 4,
  ],
];

function developmentLapse(
  fen: string,
  before: Chess,
  move: Move
): Lapse | null {
  if (plyOf(fen) >= OPENING_PLIES || move.captured !== undefined) return null;
  const waiting = minorsAtHome(before, move.color, homeFiles(fen)).length;
  const home = rankFor(move.color, move.from) === 1;
  const found = WASTES.find(
    ([, least, wastes]) => waiting >= least && wastes(before, move, home)
  );
  return found === undefined ? null : { kind: found[0] };
}

function castles(move: Move): boolean {
  return move.isKingsideCastle() || move.isQueensideCastle();
}

function losesCastling(before: string, after: string, move: Move): boolean {
  return (
    !castles(move) &&
    !boardAt(before).inCheck() &&
    mayCastle(before, move.color) &&
    !mayCastle(after, move.color)
  );
}

function loosensKing(before: Chess, move: Move): boolean {
  if (move.piece !== 'p' || rankFor(move.color, move.from) !== 2) return false;
  const king = before.findPiece({ type: 'k', color: move.color })[0];
  if (king === undefined || rankFor(move.color, king) !== 1) return false;
  return (
    /^[abcgh]/.test(king) && Math.abs(fileOf(king) - fileOf(move.from)) <= 1
  );
}

export function lapseOf(fen: string, move: Move, after: string): Lapse | null {
  const before = boardAt(fen);
  const slow = developmentLapse(fen, before, move);
  if (slow !== null) return slow;
  if (losesCastling(fen, after, move)) return { kind: 'gives up castling' };
  return loosensKing(before, move) ? { kind: 'loosens king' } : null;
}
