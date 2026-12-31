import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { BoardOrientation, FileChar, RankChar, Square } from './types';

const FILES: readonly FileChar[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS: readonly RankChar[] = ['1', '2', '3', '4', '5', '6', '7', '8'];

function isFileChar(c: string): c is FileChar {
  return FILES.some((f) => f === c);
}

function isRankChar(c: string): c is RankChar {
  return RANKS.some((r) => r === c);
}

export function squareFromCoordinates(file: number, rank: number): Square {
  const column = present(FILES[file], `board file ${file}`);
  const row = present(RANKS[rank], `board rank ${rank}`);
  return `${column}${row}`;
}

export function fileOf(square: Square): FileChar {
  return present(
    FILES.find((f) => f === square.charAt(0)),
    `file of ${square}`
  );
}

export function rankOf(square: Square): RankChar {
  return present(
    RANKS.find((r) => r === square.charAt(1)),
    `rank of ${square}`
  );
}

export function isSquare(v: string): v is Square {
  return v.length === 2 && isFileChar(v.charAt(0)) && isRankChar(v.charAt(1));
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function indexFromSquare(square: Square): number {
  const file = square.charCodeAt(0) - 97;
  const rank = square.charCodeAt(1) - 49;
  return rank * 8 + file;
}

export function squareFromIndex(index: number): Square {
  const i = Math.floor(clamp(index, 0, 63));
  return squareFromCoordinates(i % 8, Math.floor(i / 8));
}

export function squareFromDisplayCell(
  orientation: BoardOrientation,
  row: number,
  col: number
): Square {
  return orientation === 'white'
    ? squareFromCoordinates(col, 7 - row)
    : squareFromCoordinates(7 - col, row);
}

export function xyToSquare(
  x: number,
  y: number,
  boardPx: number,
  orientation: BoardOrientation
): Square | null {
  if (!Number.isFinite(boardPx) || boardPx <= 0) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || y < 0 || x >= boardPx || y >= boardPx) return null;
  const cell = boardPx / 8;
  assert.positive(cell, 'chess board cell size must be positive');
  const col = clamp(Math.floor(x / cell), 0, 7);
  const row = clamp(Math.floor(y / cell), 0, 7);
  return squareFromDisplayCell(orientation, row, col);
}

export function squareToXY(
  square: Square,
  boardPx: number,
  orientation: BoardOrientation
): { x: number; y: number; cell: number } {
  const cell = boardPx / 8;
  const file = square.charCodeAt(0) - 97;
  const rank = square.charCodeAt(1) - 49;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  return { x: col * cell, y: row * cell, cell };
}

export function squareCenter(
  square: Square,
  boardPx: number,
  orientation: BoardOrientation
): { x: number; y: number } {
  const { x, y, cell } = squareToXY(square, boardPx, orientation);
  return { x: x + cell / 2, y: y + cell / 2 };
}
