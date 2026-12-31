import { assert } from '@platform/assert-shared/singleton';
import {
  MOVE_FLAG,
  moveFlag,
  moveFrom,
  movePromotion,
  moveTo,
  moveUci,
} from '@product/chess-companion-shared/engine-move-code';
import {
  engineLegalMoves,
  isCapture,
} from '@product/chess-companion-shared/engine-moves';
import {
  at,
  BISHOP,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
} from '@product/chess-companion-shared/engine-piece';
import {
  EnginePosition,
  MAX_LINE,
} from '@product/chess-companion-shared/engine-position';
import {
  checkMark,
  moveNotation,
  positionText,
} from '@product/chess-match-shared/board-notation';
import type { PrefixBucket } from './move-bit-stream';

export const MOVE_ORDER_VERSION_V1 = 1;

export const MOVE_PREFIX_BUCKETS_V1: readonly PrefixBucket[] = [
  { prefixBits: 0b0, prefixLength: 1, payloadBits: 2, base: 0 },
  { prefixBits: 0b10, prefixLength: 2, payloadBits: 3, base: 4 },
  { prefixBits: 0b110, prefixLength: 3, payloadBits: 4, base: 12 },
  { prefixBits: 0b1110, prefixLength: 4, payloadBits: 5, base: 28 },
  { prefixBits: 0b11110, prefixLength: 5, payloadBits: 6, base: 60 },
  { prefixBits: 0b11111, prefixLength: 5, payloadBits: 8, base: 124 },
] as const;

const PIECE_VALUES = [0, 1, 3, 3, 5, 9, 100] as const;
const PAWN_FILE_SCORES = [4, 10, 26, 40, 40, 26, 10, 4] as const;
const QUIET_PIECE_BIAS = [0, 0, 28, 26, 18, 14, -25] as const;
const REBASE_DEPTH = MAX_LINE / 2;

export type PositionCursor = {
  board: EnginePosition;
  halfmoveClock: number;
  fullmoveNumber: number;
  fen: string;
};

export type StepOutcome = {
  readonly uci: string;
  readonly san: string;
  readonly beforeFen: string;
  readonly afterFen: string;
};

function centerProximity(square: number): number {
  const file = square & 7;
  const rank = square >> 4;
  const fileDist = file <= 3 ? 3 - file : file - 4;
  const rankDist = rank <= 3 ? 3 - rank : rank - 4;
  return 6 - fileDist - rankDist;
}

function attackedByEnemyPawn(
  position: EnginePosition,
  square: number
): boolean {
  const pawn = -PAWN * position.side;
  const left = square + 15 * position.side;
  const right = square + 17 * position.side;
  const leftHit = (left & 0x88) === 0 && at(position.squares, left) === pawn;
  const rightHit = (right & 0x88) === 0 && at(position.squares, right) === pawn;
  return leftHit || rightHit;
}

function promotionScore(promotion: number): number {
  if (promotion === 0) return 0;
  if (promotion === QUEEN) return 900;
  if (promotion === KNIGHT) return 40;
  return -200;
}

function moveGivesCheck(position: EnginePosition, move: number): boolean {
  const made = position.make(move);
  assert.ok(made, 'move ordering only inspects legal moves');
  const checked = position.inCheck();
  position.unmake();
  return checked;
}

function captureScore(position: EnginePosition, move: number): number {
  const from = moveFrom(move);
  const to = moveTo(move);
  const attacker = Math.abs(at(position.squares, from));
  const victim =
    moveFlag(move) === MOVE_FLAG.enPassant
      ? PAWN
      : Math.abs(at(position.squares, to));
  const attackerValue = PIECE_VALUES[attacker] ?? 0;
  const victimValue = PIECE_VALUES[victim] ?? 0;
  if (victimValue >= attackerValue)
    return 500 + victimValue * 20 - attackerValue * 2;
  if (!attackedByEnemyPawn(position, to))
    return 180 + victimValue * 15 - attackerValue * 5;
  return -60 + victimValue * 10 - attackerValue * 2;
}

function quietPawnScore(
  from: number,
  to: number,
  side: number,
  flag: number
): number {
  const file = to & 7;
  const relativeRank = side === 1 ? to >> 4 : 7 - (to >> 4);
  const advanceBonus =
    relativeRank >= 4 ? (relativeRank - 3) * 18 : relativeRank * 4;
  const doubleBonus = flag === MOVE_FLAG.double ? 35 : 0;
  const centerBonus =
    centerProximity(to) * 6 + (centerProximity(to) - centerProximity(from)) * 4;
  return (
    (PAWN_FILE_SCORES[file] ?? 0) + advanceBonus + doubleBonus + centerBonus
  );
}

function developmentBonus(kind: number, from: number, side: number): number {
  const homeRank = side === 1 ? 0 : 7;
  const isMinor = kind === KNIGHT || kind === BISHOP;
  return isMinor && from >> 4 === homeRank ? 45 : 0;
}

function rookFileBonus(kind: number, to: number): number {
  const file = to & 7;
  return kind === ROOK && file >= 2 && file <= 5 ? 14 : 0;
}

function quietPieceScore(
  position: EnginePosition,
  kind: number,
  from: number,
  to: number
): number {
  const fromDanger = attackedByEnemyPawn(position, from) ? 90 : 0;
  const toDanger = attackedByEnemyPawn(position, to) ? -110 : 0;
  const centerBonus =
    centerProximity(to) * 8 + (centerProximity(to) - centerProximity(from)) * 4;
  return (
    (QUIET_PIECE_BIAS[kind] ?? 0) +
    fromDanger +
    toDanger +
    developmentBonus(kind, from, position.side) +
    rookFileBonus(kind, to) +
    centerBonus
  );
}

function scoreMoveV1(position: EnginePosition, move: number): number {
  const from = moveFrom(move);
  const to = moveTo(move);
  const flag = moveFlag(move);
  const kind = Math.abs(at(position.squares, from));
  const forcing =
    promotionScore(movePromotion(move)) +
    (moveGivesCheck(position, move) ? 320 : 0);
  if (flag === MOVE_FLAG.castle) return forcing + (to > from ? 420 : 390);
  if (isCapture(position, move)) return forcing + captureScore(position, move);
  if (kind === PAWN)
    return forcing + quietPawnScore(from, to, position.side, flag);
  return forcing + quietPieceScore(position, kind, from, to);
}

export function orderedLegalMovesV1(
  position: EnginePosition
): readonly number[] {
  const scored = engineLegalMoves(position).map((move) => ({
    move,
    score: scoreMoveV1(position, move),
    uci: moveUci(move),
  }));
  scored.sort((left, right) => {
    if (left.score !== right.score) return right.score - left.score;
    return left.uci < right.uci ? -1 : left.uci > right.uci ? 1 : 0;
  });
  return scored.map((entry) => entry.move);
}

export function createPositionCursor(startFen: string): PositionCursor {
  const parts = startFen.split(' ');
  const halfmoveClock = Number(parts[4]);
  const fullmoveNumber = Number(parts[5]);
  assert.nonNegativeInteger(halfmoveClock, 'halfmove clock must be integer');
  assert.positiveInteger(fullmoveNumber, 'fullmove number must be positive');
  return {
    board: new EnginePosition(startFen),
    halfmoveClock,
    fullmoveNumber,
    fen: startFen,
  };
}

export function stepPositionCursor(
  cursor: PositionCursor,
  move: number,
  legalMoves: readonly number[]
): StepOutcome {
  const beforeFen = cursor.fen;
  const piece = at(cursor.board.squares, moveFrom(move));
  const sameKind = legalMoves.filter(
    (other) => at(cursor.board.squares, moveFrom(other)) === piece
  );
  const sanBase = moveNotation(cursor.board, move, sameKind);
  const resetsHalfmove =
    Math.abs(piece) === PAWN || isCapture(cursor.board, move);
  const movedBlack = cursor.board.side === -1;
  const made = cursor.board.make(move);
  assert.ok(made, 'stepPositionCursor only applies legal moves');
  const san = sanBase + checkMark(cursor.board);
  cursor.halfmoveClock = resetsHalfmove ? 0 : cursor.halfmoveClock + 1;
  if (movedBlack) cursor.fullmoveNumber += 1;
  const afterFen = `${positionText(cursor.board)} ${cursor.halfmoveClock} ${cursor.fullmoveNumber}`;
  cursor.fen = afterFen;
  if (cursor.board.depth >= REBASE_DEPTH)
    cursor.board = new EnginePosition(afterFen);
  return { uci: moveUci(move), san, beforeFen, afterFen };
}
