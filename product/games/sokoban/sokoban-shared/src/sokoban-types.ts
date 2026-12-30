import type { DeadlockCell } from '@product/sokoban-mechanics-shared/sokoban-deadlock';

export type Cell = DeadlockCell;

export const SOKOBAN_SQUARES = ['wall', 'floor', 'goal', 'outside'] as const;
export type SokobanSquare = (typeof SOKOBAN_SQUARES)[number];

export type SokobanBoard = {
  readonly width: number;
  readonly height: number;
  readonly squares: readonly SokobanSquare[];
  readonly worker: Cell | null;
  readonly crates: readonly Cell[];
};

export type SokobanPosition = {
  readonly worker: Cell;
  readonly crates: readonly Cell[];
  readonly moves: number;
  readonly pushes: number;
};

export const SOKOBAN_DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
export type SokobanDirection = (typeof SOKOBAN_DIRECTIONS)[number];

export const SOKOBAN_MAX_SIZE = 20;
export const SOKOBAN_MIN_SIZE = 1;

export type SokobanIssue = {
  readonly code: string;
  readonly message: string;
};

export type Validation<T> =
  | { readonly valid: true; readonly value: T }
  | { readonly valid: false; readonly issues: readonly SokobanIssue[] };

export function refuse<T>(code: string, message: string): Validation<T> {
  return { valid: false, issues: [{ code, message }] };
}

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

export function compareCells(a: Cell, b: Cell): number {
  return a.y === b.y ? a.x - b.x : a.y - b.y;
}

export function inBounds(
  board: Pick<SokobanBoard, 'width' | 'height'>,
  cell: Cell
): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.y) &&
    cell.x >= 0 &&
    cell.y >= 0 &&
    cell.x < board.width &&
    cell.y < board.height
  );
}

export function squareAt(
  board: Pick<SokobanBoard, 'width' | 'height' | 'squares'>,
  cell: Cell
): SokobanSquare | null {
  return inBounds(board, cell)
    ? (board.squares[cell.y * board.width + cell.x] ?? null)
    : null;
}

export function isStandable(square: SokobanSquare | null): boolean {
  return square === 'floor' || square === 'goal';
}
