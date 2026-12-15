import {
  pathPoints,
  pathX,
  pathY,
} from '@pkgs/game-ui-client-ts/game-tile/board-art';

type Link = readonly [number, number];
export type PathTerrain = {
  readonly hex: boolean;
  readonly holes: ReadonlySet<number>;
  readonly bridges: ReadonlySet<number>;
  readonly portals: readonly Link[];
  readonly walls: readonly Link[];
};
type Grid = {
  readonly columns: number;
  readonly rows: number;
  readonly terrain?: PathTerrain | undefined;
};
type Point = { x: number; y: number };
const PITCH = Math.sqrt(3) / 2;
export function extent(grid: Grid) {
  return gridSize(grid.columns, grid.rows, grid.terrain?.hex === true);
}
function gridSize(columns: number, rows: number, hex: boolean) {
  return hex
    ? { width: columns + 0.5, height: (rows + 1 / 3) * PITCH }
    : { width: columns, height: rows };
}
export function center(grid: Grid, index: number): Point {
  const row = Math.floor(index / grid.columns);
  return grid.terrain?.hex
    ? {
        x: ((index % grid.columns) + 0.5 + 0.5 * (row % 2)) * 100,
        y: (row + 2 / 3) * PITCH * 100,
      }
    : { x: pathX(index, grid.columns), y: pathY(index, grid.columns) };
}
export function cellBox(grid: Grid, index: number) {
  if (!grid.terrain?.hex) return {};
  const { width, height } = extent(grid);
  const p = center(grid, index);
  return {
    left: `${(p.x - 50) / width}%`,
    top: `${(p.y - 50 / PITCH) / height}%`,
    width: `${100 / width}%`,
    height: `${100 / PITCH / height}%`,
  };
}
export function hexAt(grid: Grid, p: Point): number | null {
  const { width, height } = extent(grid);
  const x = (p.x * width) / grid.columns,
    y = (p.y * height) / grid.rows;
  const row = Math.round(y / PITCH - 2 / 3);
  for (
    let r = Math.max(0, row - 1);
    r <= Math.min(row + 1, grid.rows - 1);
    r++
  ) {
    const c = Math.floor(x - (r % 2) * 0.5);
    if (c < 0 || c >= grid.columns) continue;
    const dx = Math.abs(x - c - 0.5 - (r % 2) * 0.5);
    const dy = Math.abs(y - (r + 2 / 3) * PITCH);
    if (dx + dy * Math.sqrt(3) <= 1 + 1e-8) return r * grid.columns + c;
  }
  return null;
}
const TRACE_RADIUS = PITCH / 2;

export function hexSegment(
  grid: Grid,
  from: Point,
  to: Point,
  last: number
): number[] {
  const { width, height } = extent(grid);
  const delta = { x: to.x - from.x, y: to.y - from.y };
  const count = Math.ceil(Math.hypot(delta.x, delta.y) * 6);
  const cells: number[] = [];
  let accepted = last;
  for (let i = 1; i <= count; i++) {
    const sample = {
      x: from.x + (delta.x * i) / count,
      y: from.y + (delta.y * i) / count,
    };
    const next = hexAt(grid, sample);
    if (next === null || next === accepted) continue;
    const c = center(grid, next);
    const dx = (sample.x * width) / grid.columns - c.x / 100;
    const dy = (sample.y * height) / grid.rows - c.y / 100;
    if (dx * dx + dy * dy > TRACE_RADIUS * TRACE_RADIUS) continue;
    cells.push(next);
    accepted = next;
  }
  return cells;
}
export function hexKey(grid: Grid, index: number, key: string): number | null {
  const row = Math.floor(index / grid.columns);
  const col = index % grid.columns;
  if (!['q', 'e', 'z', 'c'].includes(key)) return null;
  const left = ['q', 'z'].includes(key);
  const x = col + (row % 2) - (left ? 1 : 0);
  const y = row + (key === 'q' || key === 'e' ? -1 : 1);
  return x >= 0 && y >= 0 && x < grid.columns && y < grid.rows
    ? y * grid.columns + x
    : index;
}
function corners(cells: readonly number[], columns: number) {
  return cells.filter((cell, index) => {
    const before = cells[index - 1];
    const after = cells[index + 1];
    if (before === undefined || after === undefined) return true;
    const step = cell - before;
    if (step !== after - cell) return true;
    if (Math.abs(step) === columns) return false;
    return Math.floor(before / columns) !== Math.floor(after / columns);
  });
}

function straightRun(grid: Grid, cells: readonly number[]) {
  const first = cells[0];
  const second = cells[1];
  if (first === undefined || second === undefined) return undefined;
  const step = second - first;
  if (Math.abs(step) !== 1 && Math.abs(step) !== grid.columns) return undefined;
  if (!cells.every((cell, i) => cell === first + i * step)) return undefined;
  const { x, y } = center(grid, first);
  const length = cells.length - 1;
  const horizontal = Math.abs(step) !== grid.columns;
  const transform = horizontal
    ? `matrix(${length},0,0,1,${x * (1 - length)},0)`
    : `matrix(1,0,0,${length},0,${y * (1 - length)})`;
  return { points: [pathPoints([first, second], grid.columns)], transform };
}

export function runs(
  grid: Grid,
  cells: readonly number[],
  live = false
): { points: string[]; transform?: string } {
  if (!grid.terrain?.hex && !grid.terrain?.portals.length) {
    const straight = live && straightRun(grid, cells);
    if (straight) return straight;
    const vertices = live ? corners(cells, grid.columns) : cells;
    return { points: [pathPoints(vertices, grid.columns)] };
  }
  const sections: string[] = [];
  let points = '';
  let last: number | undefined;
  for (const cell of cells) {
    if (
      last !== undefined &&
      grid.terrain.portals.some(
        (link) => link.includes(cell) && link.includes(last ?? -1)
      )
    ) {
      sections.push(points);
      points = '';
    }
    const { x, y } = center(grid, cell);
    points += `${points ? ' ' : ''}${x},${y}`;
    last = cell;
  }
  return { points: [...sections, points] };
}

export function watchTraceBounds(root: HTMLElement, invalidate: () => void) {
  const view = root.ownerDocument.defaultView;
  const observer =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(invalidate);
  observer?.observe(root);
  view?.addEventListener('scroll', invalidate, true);
  view?.addEventListener('resize', invalidate);
  return () => {
    observer?.disconnect();
    view?.removeEventListener('scroll', invalidate, true);
    view?.removeEventListener('resize', invalidate);
    invalidate();
  };
}

export function announceDrawingBoard(board: HTMLElement) {
  const announce = (active: boolean) =>
    board.ownerDocument.dispatchEvent(
      new CustomEvent('drawingboard', {
        cancelable: true,
        detail: { board, active },
      })
    );
  if (announce(true)) return undefined;
  let active = true;
  const stop = watchTraceBounds(board, () => announce(active));
  return () => {
    active = false;
    stop();
  };
}

type Axis = {
  cell: number;
  readonly end: number;
  readonly direction: number;
  readonly step: number;
  cross: number;
};

function axisWalk(from: number, to: number): Axis {
  const delta = to - from;
  const cell = Math.floor(from);
  const direction = Math.sign(delta);
  return {
    cell,
    end: Math.floor(to),
    direction,
    step: delta === 0 ? Infinity : Math.abs(1 / delta),
    cross:
      delta === 0
        ? Infinity
        : (direction > 0 ? cell + 1 - from : from - cell) / Math.abs(delta),
  };
}

function stepNearestBoundary(x: Axis, y: Axis): void {
  const stepX = y.cell === y.end || (x.cell !== x.end && x.cross <= y.cross);
  const axis = stepX ? x : y;
  axis.cell += axis.direction;
  axis.cross += axis.step;
}

function outsideGrid(x: Axis, y: Axis, grid: Grid): boolean {
  return (
    x.cell < 0 || y.cell < 0 || x.cell >= grid.columns || y.cell >= grid.rows
  );
}

export function pathGridSegment(from: Point, to: Point, grid: Grid): number[] {
  const x = axisWalk(from.x, to.x);
  const y = axisWalk(from.y, to.y);
  const cells: number[] = [];
  for (
    let n = 0;
    n < grid.columns + grid.rows && (x.cell !== x.end || y.cell !== y.end);
    n++
  ) {
    stepNearestBoundary(x, y);
    if (outsideGrid(x, y, grid)) break;
    cells.push(y.cell * grid.columns + x.cell);
  }
  return cells;
}
