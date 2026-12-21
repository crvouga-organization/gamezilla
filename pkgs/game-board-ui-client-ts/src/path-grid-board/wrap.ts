import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  pathColor,
  pathX,
  pathY,
} from '@pkgs/game-ui-client-ts/game-tile/board-art';

type Link = readonly [number, number];
export type PathWrap = 'x' | 'y' | 'xy';

type WrapGrid = {
  readonly columns: number;
  readonly rows: number;
  readonly terrain?:
    | {
        readonly hex: boolean;
        readonly wrap?: PathWrap | undefined;
        readonly holes: ReadonlySet<number>;
        readonly walls: readonly Link[];
      }
    | undefined;
};

type LineLike = {
  readonly cells: readonly number[];
  readonly tone: Parameters<typeof pathColor>[0];
  readonly ghost?: boolean | undefined;
};

type BoardLike = WrapGrid & { readonly lines: readonly LineLike[] };
type Point = { readonly x: number; readonly y: number };

const PITCH = Math.sqrt(3) / 2;
const WRAP_OVERSHOOT = 0.15;

function tileCenter(grid: WrapGrid, index: number): Point {
  assert.positiveInteger(
    grid.columns,
    'wrap grid columns must be a positive integer'
  );
  const row = Math.floor(index / grid.columns);
  return grid.terrain?.hex
    ? {
        x: ((index % grid.columns) + 0.5 + 0.5 * (row % 2)) * 100,
        y: (row + 2 / 3) * PITCH * 100,
      }
    : { x: pathX(index, grid.columns), y: pathY(index, grid.columns) };
}

export function wrapsGridX(grid: WrapGrid): boolean {
  const wrap = grid.terrain?.wrap;
  return wrap === 'x' || wrap === 'xy';
}

export function wrapsGridY(grid: WrapGrid): boolean {
  const wrap = grid.terrain?.wrap;
  return wrap === 'y' || wrap === 'xy';
}

export type WrapJump = {
  readonly exit: Point;
  readonly entry: Point;
  readonly dx: number;
  readonly dy: number;
};

function wrappedDeltaY(grid: WrapGrid, ay: number, by: number): number | null {
  const raw = by - ay;
  if (Math.abs(raw) <= 1) return raw;
  if (!wrapsGridY(grid)) return null;
  if (ay === grid.rows - 1 && by === 0) return 1;
  if (ay === 0 && by === grid.rows - 1) return -1;
  return null;
}

function wrappedDeltaX(grid: WrapGrid, aCol: number, bCol: number): number {
  const raw = bCol - aCol;
  if (!wrapsGridX(grid)) return raw;
  if (raw > grid.columns / 2) return raw - grid.columns;
  if (raw < -grid.columns / 2) return raw + grid.columns;
  return raw;
}

export function wrapStep(
  grid: WrapGrid,
  from: number,
  to: number
): WrapJump | null {
  if (!grid.terrain?.wrap) return null;
  assert.positiveInteger(
    grid.columns,
    'wrap grid columns must be a positive integer'
  );
  const ay = Math.floor(from / grid.columns);
  const by = Math.floor(to / grid.columns);
  const dy = wrappedDeltaY(grid, ay, by);
  if (dy === null) return null;
  const hex = grid.terrain.hex;
  const aCol = (from % grid.columns) + (hex ? (ay % 2) / 2 : 0);
  const bCol = (to % grid.columns) + (hex ? (by % 2) / 2 : 0);
  const dx = wrappedDeltaX(grid, aCol, bCol);
  if (Math.abs(by - ay) <= 1 && Math.abs(bCol - aCol - dx) <= 0.01) return null;
  const start = tileCenter(grid, from);
  const end = tileCenter(grid, to);
  const scaleX = hex ? 52 : 50;
  const scaleY = hex ? PITCH * 52 : 50;
  return {
    dx,
    dy,
    exit: { x: start.x + dx * scaleX, y: start.y + dy * scaleY },
    entry: { x: end.x - dx * scaleX, y: end.y - dy * scaleY },
  };
}

function wrappedHorizontalKey(
  grid: WrapGrid,
  key: string,
  index: number
): number | null {
  if (!wrapsGridX(grid)) return null;
  assert.positiveInteger(
    grid.columns,
    'wrap grid columns must be a positive integer'
  );
  const col = index % grid.columns;
  const row = Math.floor(index / grid.columns);
  if (key === 'ArrowLeft' && col === 0)
    return row * grid.columns + grid.columns - 1;
  if (key === 'ArrowRight' && col === grid.columns - 1)
    return row * grid.columns;
  return null;
}

function wrappedVerticalKey(
  grid: WrapGrid,
  key: string,
  index: number
): number | null {
  if (!wrapsGridY(grid)) return null;
  assert.positiveInteger(
    grid.columns,
    'wrap grid columns must be a positive integer'
  );
  const col = index % grid.columns;
  const row = Math.floor(index / grid.columns);
  if (key === 'ArrowUp' && row === 0)
    return (grid.rows - 1) * grid.columns + col;
  if (key === 'ArrowDown' && row === grid.rows - 1) return col;
  return null;
}

export function wrappedArrowKey(
  grid: WrapGrid,
  key: string,
  index: number
): number | null {
  return (
    wrappedHorizontalKey(grid, key, index) ??
    wrappedVerticalKey(grid, key, index)
  );
}

function wrapOvershootX(grid: WrapGrid, x: number, col: number, row: number) {
  if (!wrapsGridX(grid)) return null;
  if (x >= grid.columns + WRAP_OVERSHOOT && col === grid.columns - 1)
    return row * grid.columns;
  if (x <= -WRAP_OVERSHOOT && col === 0)
    return row * grid.columns + grid.columns - 1;
  return null;
}

function wrapOvershootY(grid: WrapGrid, y: number, col: number, row: number) {
  if (!wrapsGridY(grid)) return null;
  if (y >= grid.rows + WRAP_OVERSHOOT && row === grid.rows - 1) return col;
  if (y <= -WRAP_OVERSHOOT && row === 0)
    return (grid.rows - 1) * grid.columns + col;
  return null;
}

export function wrapOvershootTarget(
  grid: WrapGrid,
  raw: Point,
  lastCell: number
): number | null {
  if (!grid.terrain?.wrap || lastCell < 0) return null;
  assert.positiveInteger(
    grid.columns,
    'wrap grid columns must be a positive integer'
  );
  const col = lastCell % grid.columns;
  const row = Math.floor(lastCell / grid.columns);
  return (
    wrapOvershootX(grid, raw.x, col, row) ??
    wrapOvershootY(grid, raw.y, col, row)
  );
}

export type WrapSeamMark = {
  readonly key: string;
  readonly d: string;
  readonly tone?: string | undefined;
};

function seamPairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function activeWrapTones(board: BoardLike): ReadonlyMap<string, string> {
  const tones = new Map<string, string>();
  for (const line of board.lines) {
    if (line.ghost) continue;
    for (let i = 1; i < line.cells.length; i++) {
      const a = line.cells[i - 1];
      const b = line.cells[i];
      if (a !== undefined && b !== undefined && wrapStep(board, a, b))
        tones.set(seamPairKey(a, b), pathColor(line.tone));
    }
  }
  return tones;
}

function seamGeometry(
  board: BoardLike,
  seam: { a: number; b: number; axis: 'x' | 'y'; tone: string | undefined }
): readonly [WrapSeamMark, WrapSeamMark] {
  const { a, b, axis, tone } = seam;
  const hex = board.terrain?.hex === true;
  const pa = tileCenter(board, a);
  const pb = tileCenter(board, b);
  if (axis === 'x') {
    const lx = hex ? pa.x - 48 : 4;
    const rx = hex ? pb.x + 48 : board.columns * 100 - 4;
    return [
      { key: `l-${a}`, d: `M${lx} ${pa.y - 26}L${lx} ${pa.y + 26}`, tone },
      { key: `r-${b}`, d: `M${rx} ${pb.y - 26}L${rx} ${pb.y + 26}`, tone },
    ];
  }
  const ty = hex ? pa.y - 46 : 4;
  const by = hex ? pb.y + 46 : board.rows * 100 - 4;
  return [
    { key: `t-${a}`, d: `M${pa.x - 26} ${ty}L${pa.x + 26} ${ty}`, tone },
    { key: `b-${b}`, d: `M${pb.x - 26} ${by}L${pb.x + 26} ${by}`, tone },
  ];
}

export function wrapSeamMarks(board: BoardLike): WrapSeamMark[] {
  const terrain = board.terrain;
  if (!terrain?.wrap) return [];
  const blocked = new Set(terrain.walls.map(([a, b]) => seamPairKey(a, b)));
  const tones = activeWrapTones(board);
  const marks: WrapSeamMark[] = [];
  const add = (a: number, b: number, axis: 'x' | 'y') => {
    const pairKey = seamPairKey(a, b);
    if (terrain.holes.has(a) || terrain.holes.has(b) || blocked.has(pairKey))
      return;
    marks.push(
      ...seamGeometry(board, { a, b, axis, tone: tones.get(pairKey) })
    );
  };
  if (wrapsGridX(board))
    for (let row = 0; row < board.rows; row++)
      add(row * board.columns, row * board.columns + board.columns - 1, 'x');
  if (wrapsGridY(board))
    for (let col = 0; col < board.columns; col++)
      add(col, (board.rows - 1) * board.columns + col, 'y');
  return marks;
}
