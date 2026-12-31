import { assert } from '@platform/assert-shared/singleton';
import {
  MOVE_FLAG,
  moveFlag,
  moveFrom,
  movePromotion,
  moveTo,
  squareAt,
} from './engine-move-code';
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

const NO_SQUARE = -1;
const LETTERS = ' pnbrqk';

const PIECE_KEYS = 13 * 128;
const CASTLE_KEYS = PIECE_KEYS;
const EN_PASSANT_KEYS = CASTLE_KEYS + 16;
const SIDE_KEY = EN_PASSANT_KEYS + 128;

function scrambled(seed: number): Int32Array {
  const keys = new Int32Array(SIDE_KEY + 1);
  let state = seed;
  for (let index = 0; index < keys.length; index++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    keys[index] = state;
  }
  return keys;
}

const HIGH_KEYS = scrambled(0x2545f491);
const LOW_KEYS = scrambled(0x1b873593);

const RIGHTS = 'KQkq';
const FILES = 'abcdefgh';
const STANDARD_KINGS = Int16Array.of(4, 116);
const STANDARD_ROOKS = Int16Array.of(7, 0, 119, 112);

/** What each square's occupant leaving, or being taken, does to the castling rights. */
function castleMasks(kings: Int16Array, rooks: Int16Array): Int8Array {
  const masks = new Int8Array(128).fill(15);
  const lose = (square: number, rights: number) => {
    if (square !== NO_SQUARE) masks[square] = at(masks, square) & ~rights;
  };
  for (const [side, king] of kings.entries()) lose(king, 3 << (2 * side));
  for (const [right, rook] of rooks.entries()) lose(rook, 1 << right);
  return masks;
}

const STANDARD_MASKS = castleMasks(STANDARD_KINGS, STANDARD_ROOKS);

/** Castling always ends with the king on the g or c file and the rook beside it. */
export function kingEnd(from: number, to: number): number {
  return (from & 0x70) + (to > from ? 6 : 2);
}

export function rookEnd(from: number, to: number): number {
  return (from & 0x70) + (to > from ? 5 : 3);
}

export const MAX_LINE = 96;
const UNDO_WIDTH = 7;

export class EnginePosition {
  readonly squares = new Int8Array(128);
  readonly kings = new Int16Array(2);
  side = 1;
  castling = 0;
  enPassant = NO_SQUARE;
  high = 0;
  low = 0;
  depth = 0;
  /** Chess960 castling: rights name the rook's file and a castle is the king taking its own rook. */
  chess960 = false;
  /** Where each castling rook starts, in `KQkq` order. */
  castleRooks = STANDARD_ROOKS;
  private masks = STANDARD_MASKS;
  private readonly undone = new Int32Array(MAX_LINE * UNDO_WIDTH);

  constructor(fen: string) {
    assert.nonEmptyString(fen, 'engine position requires a non-empty FEN');
    const [board = '', side = 'w', castling = '-', enPassant = '-'] =
      fen.split(' ');
    this.place(board);
    this.side = side === 'w' ? 1 : -1;
    if (/^[A-H]/i.test(castling)) this.claimFiles(castling);
    else
      for (const [index, right] of [...RIGHTS].entries())
        if (castling.includes(right)) this.castling |= 1 << index;
    if (enPassant !== '-') this.enPassant = squareAt(enPassant);
    if (this.side === -1) this.toggle(SIDE_KEY);
    this.toggle(CASTLE_KEYS + this.castling);
    if (this.enPassant !== NO_SQUARE)
      this.toggle(EN_PASSANT_KEYS + this.enPassant);
  }

  king(side: number): number {
    return at(this.kings, side === 1 ? 0 : 1);
  }

  inCheck(side = this.side): boolean {
    return this.attacked(this.king(side), -side);
  }

  attacked(square: number, by: number): boolean {
    return (
      this.pawnAttacks(square, by) ||
      this.stepAttacks(square, KNIGHT * by, STEPS.knight) ||
      this.stepAttacks(square, KING * by, STEPS.king) ||
      this.rayAttacks(square, BISHOP * by, QUEEN * by, STEPS.diagonal) ||
      this.rayAttacks(square, ROOK * by, QUEEN * by, STEPS.straight)
    );
  }

  make(move: number): boolean {
    assert.ok(
      this.depth < MAX_LINE,
      'engine position depth must stay below MAX_LINE'
    );
    const side = this.side;
    this.remember(move);
    this.carry(move);
    this.side = -side;
    this.toggle(SIDE_KEY);
    this.depth += 1;
    if (!this.attacked(this.king(side), -side)) return true;
    this.unmake();
    return false;
  }

  unmake(): void {
    assert.ok(this.depth > 0, 'engine position unmake requires positive depth');
    this.depth -= 1;
    const row = this.depth * UNDO_WIDTH;
    const move = at(this.undone, row);
    const captured = at(this.undone, row + 1);
    const side = -this.side;
    if (moveFlag(move) === MOVE_FLAG.castle) this.uncastle(move, side);
    else this.returnPiece(move, side, captured);
    this.side = side;
    this.castling = at(this.undone, row + 2);
    this.enPassant = at(this.undone, row + 3);
    this.high = at(this.undone, row + 4);
    this.low = at(this.undone, row + 5);
  }

  /** The square of the rook that castles with the king on `from` moving to `to`. */
  castlingRook(from: number, to: number): number {
    if (this.chess960) return to;
    return to > from ? to + 1 : to - 2;
  }

  repeats(): boolean {
    for (let back = this.depth - 4; back >= 0; back -= 2) {
      const row = back * UNDO_WIDTH;
      if (
        at(this.undone, row + 4) === this.high &&
        at(this.undone, row + 5) === this.low
      )
        return true;
    }
    return false;
  }

  private place(board: string): void {
    for (const [index, row] of board.split('/').entries()) {
      let square = (7 - index) * 16;
      for (const letter of row) {
        const piece = LETTERS.indexOf(letter.toLowerCase());
        if (piece <= 0) square += Number(letter);
        else {
          const side = letter === letter.toLowerCase() ? -1 : 1;
          this.put(square, piece * side);
          square += 1;
        }
      }
    }
  }

  private claimFiles(castling: string): void {
    const rooks = new Int16Array(RIGHTS.length).fill(NO_SQUARE);
    for (const right of castling) {
      const black = right === right.toLowerCase();
      const rook = FILES.indexOf(right.toLowerCase()) + (black ? 7 * 16 : 0);
      const index =
        (black ? 2 : 0) + (rook > this.king(black ? -1 : 1) ? 0 : 1);
      rooks[index] = rook;
      this.castling |= 1 << index;
    }
    this.chess960 = true;
    this.castleRooks = rooks;
    this.masks = castleMasks(this.kings, rooks);
  }

  private remember(move: number): void {
    const row = this.depth * UNDO_WIDTH;
    this.undone[row] = move;
    this.undone[row + 1] =
      moveFlag(move) === MOVE_FLAG.castle
        ? 0
        : at(this.squares, this.captureSquare(move, this.side));
    this.undone[row + 2] = this.castling;
    this.undone[row + 3] = this.enPassant;
    this.undone[row + 4] = this.high;
    this.undone[row + 5] = this.low;
  }

  private carry(move: number): void {
    const from = moveFrom(move);
    const to = moveTo(move);
    const flag = moveFlag(move);
    if (flag === MOVE_FLAG.castle) this.castle(from, to);
    else {
      const promotion = movePromotion(move);
      const piece = at(this.squares, from);
      this.lift(this.captureSquare(move, this.side));
      this.lift(from);
      this.put(to, promotion === 0 ? piece : promotion * this.side);
    }
    this.turnRights(this.castling & at(this.masks, from) & at(this.masks, to));
    this.offer(flag === MOVE_FLAG.double ? (from + to) >> 1 : NO_SQUARE);
  }

  private captureSquare(move: number, side: number): number {
    const to = moveTo(move);
    return moveFlag(move) === MOVE_FLAG.enPassant ? to - 16 * side : to;
  }

  private castle(from: number, to: number): void {
    const home = this.castlingRook(from, to);
    const king = at(this.squares, from);
    const rook = at(this.squares, home);
    this.lift(from);
    this.lift(home);
    this.put(kingEnd(from, to), king);
    this.put(rookEnd(from, to), rook);
  }

  private uncastle(move: number, side: number): void {
    const from = moveFrom(move);
    const to = moveTo(move);
    this.squares[kingEnd(from, to)] = 0;
    this.squares[rookEnd(from, to)] = 0;
    this.squares[from] = KING * side;
    this.squares[this.castlingRook(from, to)] = ROOK * side;
    this.kings[side === 1 ? 0 : 1] = from;
  }

  private returnPiece(move: number, side: number, captured: number): void {
    const from = moveFrom(move);
    const to = moveTo(move);
    const moved =
      movePromotion(move) === 0 ? at(this.squares, to) : PAWN * side;
    this.squares[from] = moved;
    this.squares[to] = 0;
    if (moved === KING * side) this.kings[side === 1 ? 0 : 1] = from;
    if (captured !== 0) this.squares[this.captureSquare(move, side)] = captured;
  }

  private lift(square: number): void {
    const piece = at(this.squares, square);
    if (piece === 0) return;
    this.squares[square] = 0;
    this.toggle((piece + 6) * 128 + square);
  }

  private put(square: number, piece: number): void {
    this.squares[square] = piece;
    this.toggle((piece + 6) * 128 + square);
    if (piece === KING) this.kings[0] = square;
    if (piece === -KING) this.kings[1] = square;
  }

  private turnRights(castling: number): void {
    assert.inRange(
      castling,
      0,
      15,
      'castling rights mask must be within 0..15'
    );
    if (castling === this.castling) return;
    this.toggle(CASTLE_KEYS + this.castling);
    this.castling = castling;
    this.toggle(CASTLE_KEYS + castling);
  }

  private offer(square: number): void {
    assert.ok(
      square === NO_SQUARE || (square & 0x88) === 0,
      'en passant square must be NO_SQUARE or a valid 0x88 square'
    );
    if (this.enPassant !== NO_SQUARE)
      this.toggle(EN_PASSANT_KEYS + this.enPassant);
    this.enPassant = square;
    if (square !== NO_SQUARE) this.toggle(EN_PASSANT_KEYS + square);
  }

  private toggle(key: number): void {
    assert.inRange(key, 0, SIDE_KEY, 'zobrist key index must be within bounds');
    this.high ^= at(HIGH_KEYS, key);
    this.low ^= at(LOW_KEYS, key);
  }

  private pawnAttacks(square: number, by: number): boolean {
    return (
      this.holds(square - 15 * by, PAWN * by) ||
      this.holds(square - 17 * by, PAWN * by)
    );
  }

  private holds(square: number, piece: number): boolean {
    return (square & 0x88) === 0 && at(this.squares, square) === piece;
  }

  private stepAttacks(
    square: number,
    piece: number,
    steps: readonly number[]
  ): boolean {
    for (const step of steps) if (this.holds(square + step, piece)) return true;
    return false;
  }

  private rayAttacks(
    square: number,
    slider: number,
    queen: number,
    steps: readonly number[]
  ): boolean {
    for (const step of steps) {
      const piece = this.firstAlong(square, step);
      if (piece === slider || piece === queen) return true;
    }
    return false;
  }

  private firstAlong(square: number, step: number): number {
    for (let reach = 1; reach < 8; reach++) {
      const seen = square + step * reach;
      if ((seen & 0x88) !== 0) return 0;
      const piece = at(this.squares, seen);
      if (piece !== 0) return piece;
    }
    return 0;
  }
}
