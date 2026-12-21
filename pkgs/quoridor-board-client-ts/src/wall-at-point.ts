import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type Point = { x: number; y: number };

export type WallReach = 'groove' | 'board';

type Span = { first: DOMRect; last: DOMRect };
type Axis = { line: number; gap: number };

function gridSpan(board: HTMLElement, size: number): Span | null {
  const lastColumn = String.fromCharCode(96 + size);
  const first = board
    .querySelector(`[data-cell="a${size}"]`)
    ?.getBoundingClientRect();
  const last = board
    .querySelector(`[data-cell="${lastColumn}1"]`)
    ?.getBoundingClientRect();
  if (!first || !last || last.left <= first.left || last.top <= first.top)
    return null;
  return { first, last };
}

function insideSpan(point: Point, { first, last }: Span): boolean {
  return !(
    point.x < first.left ||
    point.x > last.right ||
    point.y < first.top ||
    point.y > last.bottom
  );
}

function snap(coordinate: number, size: number): Axis {
  const line = Math.round(coordinate);
  const gap = line > 0 && line < size ? Math.abs(line - coordinate) : 1;
  return { line, gap };
}

function wallName(column: Axis, row: Axis, size: number): string {
  const maxAnchor = size - 1;
  const file = Math.max(1, Math.min(maxAnchor, column.line));
  const rank = size - Math.max(1, Math.min(maxAnchor, row.line));
  const orientation = row.gap <= column.gap ? 'h' : 'v';
  return `${String.fromCharCode(96 + file)}${rank}` + orientation;
}

export function wallAtPoint(
  board: HTMLElement,
  point: Point,
  size = 9,
  reach: WallReach = 'groove'
): string | null {
  const span = gridSpan(board, size);
  if (!span || !insideSpan(point, span)) return null;
  const { first, last } = span;
  const intervals = size - 1;
  const widthSpan = last.left - first.left;
  const heightSpan = last.top - first.top;
  assert.positive(
    intervals,
    'quoridor board must have at least one wall interval'
  );
  assert.positive(widthSpan, 'quoridor grid horizontal span must be positive');
  assert.positive(heightSpan, 'quoridor grid vertical span must be positive');
  const x =
    ((point.x - first.left - first.width / 2) * intervals) / widthSpan + 0.5;
  const y =
    ((point.y - first.top - first.height / 2) * intervals) / heightSpan + 0.5;
  const column = snap(x, size);
  const row = snap(y, size);
  const pitch = widthSpan / intervals;
  const tolerance = Math.max(
    (pitch - first.width) / 2,
    Math.min(8, pitch * 0.17)
  );
  if (reach === 'groove' && Math.min(column.gap, row.gap) * pitch > tolerance)
    return null;
  return wallName(column, row, size);
}
