import {
  type Cell,
  SOKOBAN_MAX_SIZE,
  type SokobanDirection,
} from './sokoban-types';

const OFFSETS: Readonly<Record<SokobanDirection, Cell>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export function stepCell(cell: Cell, direction: SokobanDirection): Cell {
  const offset = OFFSETS[direction];
  return { x: cell.x + offset.x, y: cell.y + offset.y };
}

const COLUMN_LETTERS = 'ABCDEFGHIJKLMNOPQRST';
const SQUARE_NAME = /^([A-T])([1-9]|1[0-9]|20)$/;

export function squareName(cell: Cell): string {
  const letter = COLUMN_LETTERS[cell.x];
  if (
    letter === undefined ||
    !Number.isInteger(cell.y) ||
    cell.y < 0 ||
    cell.y >= SOKOBAN_MAX_SIZE
  )
    throw new Error(`No square is named for ${cell.x},${cell.y}`);
  return `${letter}${cell.y + 1}`;
}

export function parseSquareName(name: string): Cell | null {
  const match = SQUARE_NAME.exec(name);
  if (match === null) return null;
  return {
    x: COLUMN_LETTERS.indexOf(match[1] ?? ''),
    y: Number(match[2]) - 1,
  };
}
