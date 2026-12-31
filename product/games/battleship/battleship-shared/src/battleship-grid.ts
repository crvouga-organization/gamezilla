const COLUMN_LETTERS = 'abcdefghijkl';
function cellAt(column: number, row: number): string {
  return `${COLUMN_LETTERS[column]}${row + 1}`;
}
export type CellCoordinates = { readonly column: number; readonly row: number };
export const MAX_SIZE = COLUMN_LETTERS.length;
export const ALL_CELLS = Array.from({ length: MAX_SIZE * MAX_SIZE }, (_, i) =>
  cellAt(i % MAX_SIZE, Math.floor(i / MAX_SIZE))
);
const CELL_COORDS = new Map<string, CellCoordinates>(
  ALL_CELLS.map((cell, index): [string, CellCoordinates] => [
    cell,
    Object.freeze({
      column: index % MAX_SIZE,
      row: Math.floor(index / MAX_SIZE),
    }),
  ])
);
export function cellCoordinates(cell: string): CellCoordinates | null {
  return CELL_COORDS.get(cell) ?? null;
}
export function isCell(cell: string): boolean {
  return CELL_COORDS.has(cell);
}
export function cellLabel(cell: string): string {
  return cell.toUpperCase();
}

function inBounds(column: number, row: number, size: number): boolean {
  return column >= 0 && column < size && row >= 0 && row < size;
}

export function offsetCell(
  cell: string,
  delta: { readonly dc: number; readonly dr: number },
  steps = 1,
  size = MAX_SIZE
): string | null {
  const at = CELL_COORDS.get(cell);
  if (
    at === undefined ||
    !Number.isInteger(size) ||
    size > MAX_SIZE ||
    !inBounds(at.column, at.row, size) ||
    !Number.isInteger(steps) ||
    !Number.isInteger(delta.dc) ||
    !Number.isInteger(delta.dr)
  )
    return null;
  const column = at.column + delta.dc * steps;
  const row = at.row + delta.dr * steps;
  return inBounds(column, row, size)
    ? (ALL_CELLS[row * MAX_SIZE + column] ?? null)
    : null;
}
export const ORTHOGONAL = [
  { dc: 1, dr: 0 },
  { dc: -1, dr: 0 },
  { dc: 0, dr: 1 },
  { dc: 0, dr: -1 },
] as const;
export function orthogonalNeighbours(cell: string): readonly string[] {
  return ORTHOGONAL.map((delta) => offsetCell(cell, delta)).filter(
    (next): next is string => next !== null
  );
}
export type Orientation = 'h' | 'v';
export const ORIENTATIONS: readonly Orientation[] = ['h', 'v'];
export type Placement = {
  readonly bow: string;
  readonly orientation: Orientation;
};

export function placementCells(
  placement: Placement,
  length: number,
  size = MAX_SIZE
): readonly string[] | null {
  if (!Number.isInteger(length) || length < 1 || length > size) return null;
  const delta =
    placement.orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
  const cells: string[] = [];
  for (let step = 0; step < length; step++) {
    const cell = offsetCell(placement.bow, delta, step, size);
    if (cell === null) return null;
    cells.push(cell);
  }
  return cells;
}
