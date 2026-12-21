import type { ConnectFour, Disc } from './connect-four';

const BIT_COLUMNS = 7;
const BIT_ROWS = 6;
const BIT_STRIDE = 7;
const LO_BITS = 28;
const LO_MASK = 0x0fffffff;
const HI_MASK = 0x001fffff;
const BOARD_LO = 0x07efdfbf;
const BOARD_HI = 0x000fdfbf;
const BOTTOM_LO = 0x00204081;
const BOTTOM_HI = 0x00004081;
const WIN_SCRATCH = new Int32Array(2);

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

export function pushBitMove(state: BitboardState, column: number): void {
  const row = state.heights[column] ?? BIT_ROWS;
  const idx = column * BIT_STRIDE + row;
  const nextCurLo = idx < LO_BITS ? state.curLo | (1 << idx) : state.curLo;
  const nextCurHi =
    idx >= LO_BITS ? state.curHi | (1 << (idx - LO_BITS)) : state.curHi;
  state.heights[column] = row + 1;
  state.discs++;
  state.curLo = state.oppLo;
  state.curHi = state.oppHi;
  state.oppLo = nextCurLo;
  state.oppHi = nextCurHi;
  state.turn = state.turn === 1 ? 2 : 1;
}

export function playBitMove(state: BitboardState, column: number): boolean {
  const row = state.heights[column] ?? BIT_ROWS;
  if (row >= BIT_ROWS) return false;
  pushBitMove(state, column);
  return boardHasFour(state.oppLo, state.oppHi);
}

function addDirectionThreats(
  lo: number,
  hi: number,
  d: number,
  out: Int32Array
): void {
  const d2 = d * 2;
  const d3 = d * 3;
  const s1Lo = (lo << d) & LO_MASK;
  const s1Hi = ((hi << d) | (lo >>> (LO_BITS - d))) & HI_MASK;
  const s2Lo = (lo << d2) & LO_MASK;
  const s2Hi = ((hi << d2) | (lo >>> (LO_BITS - d2))) & HI_MASK;
  const s3Lo = (lo << d3) & LO_MASK;
  const s3Hi = ((hi << d3) | (lo >>> (LO_BITS - d3))) & HI_MASK;
  const r1Lo = (lo >>> d) | ((hi << (LO_BITS - d)) & LO_MASK);
  const r1Hi = hi >>> d;
  const r2Lo = (lo >>> d2) | ((hi << (LO_BITS - d2)) & LO_MASK);
  const r2Hi = hi >>> d2;
  const r3Lo = (lo >>> d3) | ((hi << (LO_BITS - d3)) & LO_MASK);
  const r3Hi = hi >>> d3;
  out[0] =
    (out[0] ?? 0) |
    (s1Lo & s2Lo & (s3Lo | r1Lo)) |
    (r1Lo & r2Lo & (r3Lo | s1Lo));
  out[1] =
    (out[1] ?? 0) |
    (s1Hi & s2Hi & (s3Hi | r1Hi)) |
    (r1Hi & r2Hi & (r3Hi | s1Hi));
}

export function writeWinningMask(
  lo: number,
  hi: number,
  out: Int32Array
): void {
  out[0] = 0;
  out[1] = 0;
  addDirectionThreats(lo, hi, 1, out);
  addDirectionThreats(lo, hi, 7, out);
  addDirectionThreats(lo, hi, 6, out);
  addDirectionThreats(lo, hi, 8, out);
  out[0] = (out[0] ?? 0) & BOARD_LO;
  out[1] = (out[1] ?? 0) & BOARD_HI;
}

export function hasImmediateWin(state: BitboardState): boolean {
  writeWinningMask(state.curLo, state.curHi, WIN_SCRATCH);
  const playableLo = ((state.curLo | state.oppLo) + BOTTOM_LO) & BOARD_LO;
  const playableHi = ((state.curHi | state.oppHi) + BOTTOM_HI) & BOARD_HI;
  return (
    (((WIN_SCRATCH[0] ?? 0) & playableLo) |
      ((WIN_SCRATCH[1] ?? 0) & playableHi)) !==
    0
  );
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
