import { encodeMove, MOVE_FLAG, moveFlag, moveTo } from './engine-move-code';
import {
  at,
  BISHOP,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  STEPS,
} from './engine-piece';
import { type EnginePosition, kingEnd, rookEnd } from './engine-position';

const PROMOTIONS = [QUEEN, ROOK, BISHOP, KNIGHT] as const;

type Collector = {
  readonly position: EnginePosition;
  readonly moves: number[];
  readonly capturesOnly: boolean;
};

function onBoard(square: number): boolean {
  return (square & 0x88) === 0;
}

function addPawnMove(into: Collector, from: number, to: number): void {
  const last = into.position.side === 1 ? 7 : 0;
  if (to >> 4 !== last) {
    into.moves.push(encodeMove(from, to));
    return;
  }
  for (const piece of PROMOTIONS) into.moves.push(encodeMove(from, to, piece));
}

function pawnCaptures(into: Collector, from: number): void {
  const { position } = into;
  for (const side of [15, 17]) {
    const to = from + side * position.side;
    if (!onBoard(to)) continue;
    if (at(position.squares, to) * position.side < 0)
      addPawnMove(into, from, to);
    else if (to === position.enPassant)
      into.moves.push(encodeMove(from, to, 0, MOVE_FLAG.enPassant));
  }
}

function pawnPushes(into: Collector, from: number): void {
  const { position } = into;
  const ahead = 16 * position.side;
  const one = from + ahead;
  if (at(position.squares, one) !== 0) return;
  const last = position.side === 1 ? 7 : 0;
  if (!into.capturesOnly || one >> 4 === last) addPawnMove(into, from, one);
  const home = position.side === 1 ? 1 : 6;
  if (into.capturesOnly || from >> 4 !== home) return;
  if (at(position.squares, one + ahead) === 0)
    into.moves.push(encodeMove(from, one + ahead, 0, MOVE_FLAG.double));
}

function addMove(into: Collector, from: number, to: number): void {
  const target = at(into.position.squares, to) * into.position.side;
  if (target > 0 || (target === 0 && into.capturesOnly)) return;
  into.moves.push(encodeMove(from, to));
}

function stepMoves(
  into: Collector,
  from: number,
  steps: readonly number[]
): void {
  for (const step of steps)
    if (onBoard(from + step)) addMove(into, from, from + step);
}

function slideMoves(
  into: Collector,
  from: number,
  steps: readonly number[]
): void {
  for (const step of steps)
    for (let reach = 1; reach < 8; reach++) {
      const to = from + step * reach;
      if (!onBoard(to)) break;
      addMove(into, from, to);
      if (at(into.position.squares, to) !== 0) break;
    }
}

type Castle = { readonly king: number; readonly rook: number };

/** Every square from `start` to `end` is empty, not counting the two pieces that castle. */
function clearWay(
  position: EnginePosition,
  { king, rook }: Castle,
  start: number,
  end: number
): boolean {
  const last = Math.max(start, end);
  for (let square = Math.min(start, end); square <= last; square++)
    if (
      square !== king &&
      square !== rook &&
      at(position.squares, square) !== 0
    )
      return false;
  return true;
}

/** The king is not in check and crosses no attacked square. `make` checks where it lands. */
function safeWay(position: EnginePosition, king: number, end: number): boolean {
  const step = Math.sign(end - king);
  let square = king;
  do {
    if (position.attacked(square, -position.side)) return false;
    square += step;
  } while (step !== 0 && square !== end);
  return true;
}

function mayCastle(position: EnginePosition, king: number, to: number) {
  const castle = { king, rook: position.castlingRook(king, to) };
  const end = kingEnd(king, to);
  return (
    clearWay(position, castle, king, end) &&
    clearWay(position, castle, castle.rook, rookEnd(king, to)) &&
    safeWay(position, king, end)
  );
}

function castles(into: Collector, from: number): void {
  const { position } = into;
  const first = position.side === 1 ? 0 : 2;
  if (into.capturesOnly || ((position.castling >> first) & 3) === 0) return;
  for (const wing of [0, 1]) {
    if ((position.castling & (1 << (first + wing))) === 0) continue;
    const to = position.chess960
      ? at(position.castleRooks, first + wing)
      : from + (wing === 0 ? 2 : -2);
    if (mayCastle(position, from, to))
      into.moves.push(encodeMove(from, to, 0, MOVE_FLAG.castle));
  }
}

type Mover = (into: Collector, from: number) => void;

const MOVERS: Readonly<Record<number, Mover>> = {
  [PAWN]: (into, from) => {
    pawnCaptures(into, from);
    pawnPushes(into, from);
  },
  [KNIGHT]: (into, from) => stepMoves(into, from, STEPS.knight),
  [BISHOP]: (into, from) => slideMoves(into, from, STEPS.diagonal),
  [ROOK]: (into, from) => slideMoves(into, from, STEPS.straight),
  [QUEEN]: (into, from) => {
    slideMoves(into, from, STEPS.diagonal);
    slideMoves(into, from, STEPS.straight);
  },
  [KING]: (into, from) => {
    stepMoves(into, from, STEPS.king);
    castles(into, from);
  },
};

export function pseudoMoves(
  position: EnginePosition,
  capturesOnly = false
): number[] {
  const into: Collector = { position, moves: [], capturesOnly };
  for (let square = 0; square < 120; square++) {
    if (!onBoard(square)) continue;
    const piece = at(position.squares, square) * position.side;
    if (piece > 0) MOVERS[piece]?.(into, square);
  }
  return into.moves;
}

export function pieceMoves(position: EnginePosition, kind: number): number[] {
  const into: Collector = { position, moves: [], capturesOnly: false };
  const piece = kind * position.side;
  for (let square = 0; square < 120; square++)
    if (at(position.squares, square) === piece) MOVERS[kind]?.(into, square);
  return into.moves;
}

export function isCapture(position: EnginePosition, move: number): boolean {
  const flag = moveFlag(move);
  return (
    flag === MOVE_FLAG.enPassant ||
    (flag !== MOVE_FLAG.castle && at(position.squares, moveTo(move)) !== 0)
  );
}

export function isLegal(position: EnginePosition, move: number): boolean {
  if (!position.make(move)) return false;
  position.unmake();
  return true;
}

export function engineLegalMoves(position: EnginePosition): number[] {
  return pseudoMoves(position).filter((move) => isLegal(position, move));
}

export function hasLegalMove(position: EnginePosition): boolean {
  return pseudoMoves(position).some((move) => isLegal(position, move));
}
