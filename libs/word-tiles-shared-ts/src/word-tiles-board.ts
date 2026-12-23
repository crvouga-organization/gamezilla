import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
export const BOARD_SIZE = 15;
export const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;
export const CENTER_CELL = 7 * BOARD_SIZE + 7;
const COLUMNS = 'abcdefghijklmnopqrstu';

export type BonusSquare = 'DL' | 'TL' | 'DW' | 'TW';

export function sizeFor(ruleset: string): number {
  if (ruleset.split('.')[0] === 'mini') return 11;
  if (ruleset.split('.')[0] === 'super') return 21;
  return BOARD_SIZE;
}
export function layoutValid(value: string): boolean {
  return /^(r1|mini|modern|super)(?:\.short)?(?:\.(single|double|five))?$/.test(
    value
  );
}
export function cellRow(cell: number, size = BOARD_SIZE): number {
  assert.positiveInteger(
    size,
    'word tiles board size must be a positive integer'
  );
  return Math.floor(cell / size);
}
export function cellColumn(cell: number, size = BOARD_SIZE): number {
  assert.positiveInteger(
    size,
    'word tiles board size must be a positive integer'
  );
  return cell % size;
}
export function cellAt(
  row: number,
  column: number,
  size = BOARD_SIZE
): number | null {
  return row < 0 || row >= size || column < 0 || column >= size
    ? null
    : row * size + column;
}
export function cellName(cell: number, size = BOARD_SIZE): string {
  return (
    (COLUMNS[cellColumn(cell, size)] ?? '') + String(cellRow(cell, size) + 1)
  );
}
export function parseCell(name: string, size = BOARD_SIZE): number | null {
  const match = /^([a-u])([1-9]|1[0-9]|2[01])$/.exec(name);
  if (!match) return null;
  return cellAt(
    Number(match[2]) - 1,
    COLUMNS.indexOf(present(match[1], 'match[1]')),
    size
  );
}
const CANONICAL_BONUS_SQUARES: readonly (readonly [
  number,
  number,
  BonusSquare,
])[] = [
  [0, 4, 'TW'],
  [1, 6, 'DW'],
  [3, 3, 'DW'],
  [7, 7, 'DW'],
  [2, 4, 'TL'],
  [5, 7, 'TL'],
  [0, 0, 'DL'],
  [0, 7, 'DL'],
  [1, 3, 'DL'],
  [4, 6, 'DL'],
  [6, 6, 'DL'],
];

function orbit(
  row: number,
  column: number,
  size = BOARD_SIZE
): readonly number[] {
  const last = size - 1;
  const cells = new Set<number>();
  for (const [r, c] of [
    [row, column],
    [column, row],
  ] as const)
    for (const rr of [r, last - r])
      for (const cc of [c, last - c]) cells.add(rr * size + cc);
  return [...cells];
}

function buildBonusSquares(): ReadonlyMap<number, BonusSquare> {
  const squares = new Map<number, BonusSquare>();
  for (const [row, column, square] of CANONICAL_BONUS_SQUARES) {
    if (!(row <= column && column <= 7))
      throw new Error(
        `bonus square ${row},${column} is outside the canonical part`
      );
    for (const cell of orbit(row, column)) {
      const existing = squares.get(cell);
      if (existing !== undefined && existing !== square)
        throw new Error(`bonus square conflict at ${cellName(cell)}`);
      squares.set(cell, square);
    }
  }
  if (squares.get(CENTER_CELL) !== 'DW')
    throw new Error('the centre must be a double-word square');
  return squares;
}

const BONUS_SQUARES: ReadonlyMap<number, BonusSquare> = buildBonusSquares();

function layout(size: number, seeds: typeof CANONICAL_BONUS_SQUARES) {
  const map = new Map<number, BonusSquare>();
  for (const [r, c, bonus] of seeds)
    for (const cell of orbit(r, c, size)) map.set(cell, bonus);
  map.set(Math.floor((size * size) / 2), 'DW');
  return map;
}
const MINI = layout(11, [
  [0, 0, 'TW'],
  [0, 4, 'DL'],
  [1, 2, 'TL'],
  [2, 2, 'DW'],
  [2, 5, 'DL'],
  [3, 4, 'DL'],
  [4, 4, 'TL'],
]);
const SUPER = layout(21, [
  [0, 0, 'TW'],
  [0, 5, 'DL'],
  [0, 10, 'TW'],
  [1, 3, 'DW'],
  [1, 7, 'TL'],
  [2, 2, 'DL'],
  [2, 6, 'TW'],
  [2, 9, 'DL'],
  [3, 5, 'TL'],
  [3, 8, 'DW'],
  [4, 4, 'DW'],
  [4, 7, 'DL'],
  [4, 10, 'TL'],
  [5, 6, 'DL'],
  [6, 6, 'TW'],
  [6, 9, 'DL'],
  [7, 8, 'TL'],
  [8, 10, 'DL'],
  [9, 9, 'DW'],
]);
const MODERN = layout(15, [
  [0, 2, 'TW'],
  [0, 6, 'TL'],
  [1, 4, 'DL'],
  [2, 2, 'DW'],
  [2, 6, 'DL'],
  [3, 5, 'TW'],
  [4, 4, 'TL'],
  [4, 7, 'DL'],
  [5, 6, 'DW'],
  [6, 6, 'DL'],
]);
export function bonusSquareAt(
  cell: number,
  size = BOARD_SIZE,
  ruleset = 'r1'
): BonusSquare | null {
  const squares =
    size === 11
      ? MINI
      : size === 21
        ? SUPER
        : ruleset.split('.')[0] === 'modern'
          ? MODERN
          : BONUS_SQUARES;
  return squares.get(cell) ?? null;
}
export function letterMultiplier(square: BonusSquare | null): number {
  return square === 'DL' ? 2 : square === 'TL' ? 3 : 1;
}

export function wordMultiplier(square: BonusSquare | null): number {
  return square === 'DW' ? 2 : square === 'TW' ? 3 : 1;
}

export function neighbours(cell: number, size = BOARD_SIZE): readonly number[] {
  const row = cellRow(cell, size);
  const column = cellColumn(cell, size);
  return [
    cellAt(row - 1, column, size),
    cellAt(row + 1, column, size),
    cellAt(row, column - 1, size),
    cellAt(row, column + 1, size),
  ].filter((n): n is number => n !== null);
}
