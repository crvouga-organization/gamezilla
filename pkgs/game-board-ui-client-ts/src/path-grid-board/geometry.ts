import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  type PathTone,
  pathPoints,
  pathX,
  pathY,
} from '@pkgs/game-ui-client-ts/game-tile/board-art';
import { type PathWrap, wrapStep, wrapsGridX, wrapsGridY } from './wrap';

type Link = readonly [number, number];

export type { PathWrap };
export type PathGateDir = 'n' | 'e' | 's' | 'w';
export type PathLockMark = {
  readonly ordinal: number | undefined;
  readonly label: string;
  readonly tone: PathTone;
  readonly pairId: string;
};
export type PathTerrain = {
  readonly hex: boolean;
  readonly wrap?: PathWrap | undefined;
  readonly holes: ReadonlySet<number>;
  readonly bridges: ReadonlySet<number>;
  readonly portals: readonly Link[];
  readonly walls: readonly Link[];
  readonly locks?: ReadonlyMap<number, PathLockMark> | undefined;
  readonly gates?: ReadonlyMap<number, PathGateDir> | undefined;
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
  assert.positiveInteger(
    grid.columns,
    'path grid columns must be a positive integer'
  );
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
  assert.positive(width, 'path grid extent width must be positive');
  assert.positive(height, 'path grid extent height must be positive');
  const p = center(grid, index);
  const inscribedHeight = 50 / PITCH;
  return {
    left: `${(p.x - 50) / width}%`,
    top: `${(p.y - inscribedHeight / 2) / height}%`,
    width: `${100 / width}%`,
    height: `${inscribedHeight / height}%`,
  };
}
export function hexAt(grid: Grid, p: Point): number | null {
  assert.positiveInteger(
    grid.columns,
    'hex grid columns must be a positive integer'
  );
  assert.positiveInteger(grid.rows, 'hex grid rows must be a positive integer');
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
  assert.positiveInteger(
    grid.columns,
    'hex grid columns must be a positive integer'
  );
  assert.positiveInteger(grid.rows, 'hex grid rows must be a positive integer');
  const { width, height } = extent(grid);
  const delta = { x: to.x - from.x, y: to.y - from.y };
  const count = Math.ceil(Math.hypot(delta.x, delta.y) * 6);
  if (count <= 0) return [];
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
function wrapIndex(value: number, limit: number, wrap: boolean): number {
  if (!wrap) return value;
  assert.positiveInteger(limit, 'wrap limit must be a positive integer');
  return ((value % limit) + limit) % limit;
}

export function hexKey(grid: Grid, index: number, key: string): number | null {
  if (!['q', 'e', 'z', 'c'].includes(key)) return null;
  assert.positiveInteger(
    grid.columns,
    'hex grid columns must be a positive integer'
  );
  const row = Math.floor(index / grid.columns);
  const col = index % grid.columns;
  const x = wrapIndex(
    col + (row % 2) - (key === 'q' || key === 'z' ? 1 : 0),
    grid.columns,
    wrapsGridX(grid)
  );
  const y = wrapIndex(
    row + (key === 'q' || key === 'e' ? -1 : 1),
    grid.rows,
    wrapsGridY(grid)
  );
  return x >= 0 && y >= 0 && x < grid.columns && y < grid.rows
    ? y * grid.columns + x
    : index;
}
function corners(cells: readonly number[], columns: number) {
  assert.positiveInteger(
    columns,
    'path grid columns must be a positive integer'
  );
  const out: number[] = [];
  for (let index = 0; index < cells.length; index++) {
    const cell = cells[index];
    if (cell === undefined) continue;
    const before = cells[index - 1];
    const after = cells[index + 1];
    if (before === undefined || after === undefined) {
      out.push(cell);
      continue;
    }
    const step = cell - before;
    if (step !== after - cell) {
      out.push(cell);
      continue;
    }
    if (Math.abs(step) === columns) continue;
    if (Math.floor(before / columns) !== Math.floor(after / columns)) {
      out.push(cell);
    }
  }
  return out;
}

function isPortalHop(grid: Grid, a: number, b: number): boolean {
  return (
    grid.terrain?.portals.some(
      (link) => link.includes(a) && link.includes(b)
    ) === true
  );
}

function appendRunStep(
  grid: Grid,
  state: { sections: string[]; points: string; last: number | undefined },
  cell: number
): void {
  if (state.last !== undefined && isPortalHop(grid, state.last, cell)) {
    state.sections.push(state.points);
    state.points = '';
  } else if (state.last !== undefined) {
    const jump = wrapStep(grid, state.last, cell);
    if (jump) {
      state.sections.push(
        `${state.points}${state.points ? ' ' : ''}${jump.exit.x},${jump.exit.y}`
      );
      state.points = `${jump.entry.x},${jump.entry.y}`;
    }
  }
  const { x, y } = center(grid, cell);
  state.points = `${state.points}${state.points ? ' ' : ''}${x},${y}`;
  state.last = cell;
}

export function runs(
  grid: Grid,
  cells: readonly number[],
  live = false
): string[] {
  const terrain = grid.terrain;
  if (!terrain?.hex && !terrain?.portals.length && !terrain?.wrap) {
    const vertices = live ? corners(cells, grid.columns) : cells;
    return [pathPoints(vertices, grid.columns)];
  }
  const state: {
    sections: string[];
    points: string;
    last: number | undefined;
  } = {
    sections: [],
    points: '',
    last: undefined,
  };
  for (const cell of cells) appendRunStep(grid, state, cell);
  return [...state.sections, state.points];
}

export function watchTraceBounds(root: HTMLElement, invalidate: () => void) {
  const view = root.ownerDocument.defaultView;
  let observed = false;
  const observer =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => {
          if (!observed) {
            observed = true;
            return;
          }
          invalidate();
        });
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

export function announceDrawingBoard(
  board: HTMLElement,
  native?: (active: boolean) => void
) {
  const announce = (active: boolean) =>
    board.ownerDocument.dispatchEvent(
      new CustomEvent('drawingboard', {
        cancelable: true,
        detail: { board, active },
      })
    );
  if (announce(true)) return undefined;
  native?.(true);
  let active = true;
  const stop = watchTraceBounds(board, () => announce(active));
  return () => {
    active = false;
    native?.(false);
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
  const absDelta = Math.abs(delta);
  const cell = Math.floor(from);
  const direction = Math.sign(delta);
  return {
    cell,
    end: Math.floor(to),
    direction,
    step: absDelta === 0 ? Infinity : 1 / absDelta,
    cross:
      absDelta === 0
        ? Infinity
        : (direction > 0 ? cell + 1 - from : from - cell) / absDelta,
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
