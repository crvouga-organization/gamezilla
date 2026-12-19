import type { ConnectFour, Disc } from './connect-four';

const BIT_COLUMNS = 7;
const BIT_ROWS = 6;
const BIT_STRIDE = 7;
const LO_BITS = 28;

export type BitboardState = {
  curLo: number;
  curHi: number;
  oppLo: number;
  oppHi: number;
  heights: Uint8Array;
  discs: number;
  turn: Disc;
};

function hasFourDirection(lo: number, hi: number, shift: number): boolean {
  const mask1 = (1 << shift) - 1;
  const carry1 = LO_BITS - shift;
  const pairLo = lo & ((lo >>> shift) | ((hi & mask1) << carry1));
  const pairHi = hi & (hi >>> shift);
  const shift2 = shift << 1;
  const mask2 = (1 << shift2) - 1;
  const carry2 = LO_BITS - shift2;
  const quadLo = pairLo & ((pairLo >>> shift2) | ((pairHi & mask2) << carry2));
  const quadHi = pairHi & (pairHi >>> shift2);
  return (quadLo | quadHi) !== 0;
}

export function boardHasFour(lo: number, hi: number): boolean {
  return (
    hasFourDirection(lo, hi, 1) ||
    hasFourDirection(lo, hi, 7) ||
    hasFourDirection(lo, hi, 6) ||
    hasFourDirection(lo, hi, 8)
  );
}

function setDiscBit(
  state: BitboardState,
  column: number,
  row: number,
  isCurrent: boolean
): void {
  const idx = column * BIT_STRIDE + row;
  if (idx < LO_BITS) {
    if (isCurrent) state.curLo |= 1 << idx;
    else state.oppLo |= 1 << idx;
    return;
  }
  const bit = 1 << (idx - LO_BITS);
  if (isCurrent) state.curHi |= bit;
  else state.oppHi |= bit;
}

function loadColumn(
  state: BitboardState,
  game: ConnectFour,
  column: number
): void {
  for (let row = 0; row < BIT_ROWS; row++) {
    const disc = game.board[row * BIT_COLUMNS + column] ?? 0;
    if (disc === 0) continue;
    state.heights[column] = row + 1;
    state.discs++;
    setDiscBit(state, column, row, disc === game.turn);
  }
}

export function bitboardFromGame(game: ConnectFour): BitboardState {
  const state: BitboardState = {
    curLo: 0,
    curHi: 0,
    oppLo: 0,
    oppHi: 0,
    heights: new Uint8Array(BIT_COLUMNS),
    discs: 0,
    turn: game.turn,
  };
  for (let column = 0; column < BIT_COLUMNS; column++) {
    loadColumn(state, game, column);
  }
  return state;
}

export function playBitMove(state: BitboardState, column: number): boolean {
  const row = state.heights[column] ?? BIT_ROWS;
  if (row >= BIT_ROWS) return false;
  const idx = column * BIT_STRIDE + row;
  const nextCurLo = idx < LO_BITS ? state.curLo | (1 << idx) : state.curLo;
  const nextCurHi =
    idx >= LO_BITS ? state.curHi | (1 << (idx - LO_BITS)) : state.curHi;
  const won = boardHasFour(nextCurLo, nextCurHi);
  state.heights[column] = row + 1;
  state.discs++;
  state.curLo = state.oppLo;
  state.curHi = state.oppHi;
  state.oppLo = nextCurLo;
  state.oppHi = nextCurHi;
  state.turn = state.turn === 1 ? 2 : 1;
  return won;
}

export function undoBitMove(state: BitboardState, column: number): void {
  const row = (state.heights[column] ?? 1) - 1;
  state.heights[column] = row;
  state.discs--;
  const idx = column * BIT_STRIDE + row;
  const prevCurLo = idx < LO_BITS ? state.oppLo & ~(1 << idx) : state.oppLo;
  const prevCurHi =
    idx >= LO_BITS ? state.oppHi & ~(1 << (idx - LO_BITS)) : state.oppHi;
  state.oppLo = state.curLo;
  state.oppHi = state.curHi;
  state.curLo = prevCurLo;
  state.curHi = prevCurHi;
  state.turn = state.turn === 1 ? 2 : 1;
}

export function bitMoveWins(
  lo: number,
  hi: number,
  column: number,
  row: number
): boolean {
  const idx = column * BIT_STRIDE + row;
  if (idx < LO_BITS) return boardHasFour(lo | (1 << idx), hi);
  return boardHasFour(lo, hi | (1 << (idx - LO_BITS)));
}

export function positionHash(
  curLo: number,
  curHi: number,
  oppLo: number,
  oppHi: number
): readonly [number, number] {
  let h1 = Math.imul(curLo ^ 0x9e3779b1, 0x85ebca77);
  h1 = Math.imul(h1 ^ (curHi << 11) ^ oppLo, 0xc2b2ae3d);
  h1 ^= (oppHi << 7) ^ (h1 >>> 16);
  let h2 = Math.imul(oppLo ^ 0x27d4eb2f, 0x165667b1);
  h2 = Math.imul(h2 ^ (oppHi << 9) ^ curLo, 0x9e3779b9);
  h2 ^= (curHi << 5) ^ (h2 >>> 15);
  return [h1 >>> 0, h2 >>> 0];
}
