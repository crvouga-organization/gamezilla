import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  type Cell,
  isStandable,
  refuse,
  SOKOBAN_MAX_SIZE,
  SOKOBAN_MIN_SIZE,
  type SokobanBoard,
  type SokobanIssue,
  type SokobanSquare,
  squareAt,
  type Validation,
} from './sokoban-types';

type Glyph = {
  readonly square: SokobanSquare;
  readonly piece: 'worker' | 'crate' | null;
};

const GLYPHS: Readonly<Record<string, Glyph>> = {
  '#': { square: 'wall', piece: null },
  ' ': { square: 'floor', piece: null },
  '.': { square: 'goal', piece: null },
  '~': { square: 'outside', piece: null },
  '@': { square: 'floor', piece: 'worker' },
  '+': { square: 'goal', piece: 'worker' },
  $: { square: 'floor', piece: 'crate' },
  '*': { square: 'goal', piece: 'crate' },
};

const TERRAIN_CHARS: Readonly<Record<SokobanSquare, string>> = {
  wall: '#',
  floor: ' ',
  goal: '.',
  outside: '~',
};

export const UNREADABLE: SokobanIssue = {
  code: 'invalid_board',
  message:
    'This board cannot be read. Open a saved revision or build the board again.',
};
export const TOO_LARGE: SokobanIssue = {
  code: 'board_too_large',
  message: 'A board has at most 20 columns and 20 rows.',
};

function pieceChar(square: SokobanSquare, piece: 'worker' | 'crate'): string {
  if (!isStandable(square))
    throw new Error('A piece stands only on floor or a goal');
  if (piece === 'worker') return square === 'goal' ? '+' : '@';
  return square === 'goal' ? '*' : '$';
}

export function sokobanBoardRows(board: SokobanBoard): string[] {
  assert.nonNegativeInteger(
    board.height,
    'sokoban board height must be a non-negative integer'
  );
  if (board.squares.length !== board.width * board.height)
    throw new Error('A board has one square per column and row');
  const grid = board.squares.map((square) => TERRAIN_CHARS[square]);
  const place = (cell: Cell, piece: 'worker' | 'crate'): void => {
    const square = squareAt(board, cell);
    const index = cell.y * board.width + cell.x;
    if (square === null || grid[index] !== TERRAIN_CHARS[square])
      throw new Error('Pieces stand on separate squares of the board');
    grid[index] = pieceChar(square, piece);
  };
  if (board.worker !== null) place(board.worker, 'worker');
  for (const crate of board.crates) place(crate, 'crate');
  return Array.from({ length: board.height }, (_, y) =>
    grid.slice(y * board.width, (y + 1) * board.width).join('')
  );
}

type Scan = {
  readonly squares: SokobanSquare[];
  readonly crates: Cell[];
  readonly workers: Cell[];
};

function scanGlyph(scan: Scan, char: string, cell: Cell): boolean {
  const glyph = GLYPHS[char];
  if (glyph === undefined) return false;
  scan.squares.push(glyph.square);
  if (glyph.piece === 'worker') scan.workers.push(cell);
  if (glyph.piece === 'crate') scan.crates.push(cell);
  return true;
}

function scanRows(rows: readonly string[]): Scan | null {
  const scan: Scan = { squares: [], crates: [], workers: [] };
  for (const [y, row] of rows.entries())
    for (const [x, char] of row.split('').entries())
      if (!scanGlyph(scan, char, { x, y })) return null;
  return scan;
}

export function boardFromRows(
  rows: readonly string[]
): Validation<SokobanBoard> {
  const width = rows[0]?.length ?? 0;
  if (width > SOKOBAN_MAX_SIZE) return { valid: false, issues: [TOO_LARGE] };
  if (width < SOKOBAN_MIN_SIZE || rows.some((row) => row.length !== width))
    return { valid: false, issues: [UNREADABLE] };
  const scan = scanRows(rows);
  if (scan === null) return { valid: false, issues: [UNREADABLE] };
  if (scan.workers.length > 1)
    return refuse(
      'several_workers',
      'A board has one worker. Remove the extra workers.'
    );
  return {
    valid: true,
    value: {
      width,
      height: rows.length,
      squares: scan.squares,
      worker: scan.workers[0] ?? null,
      crates: scan.crates,
    },
  };
}

const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

type GridShape = Pick<SokobanBoard, 'width' | 'height' | 'squares'>;

function enqueueStandableNeighbors(
  board: GridShape,
  at: number,
  reached: Set<number>,
  queue: number[]
): void {
  assert.positiveInteger(board.width, 'sokoban board width must be positive');
  const x = at % board.width;
  const y = Math.floor(at / board.width);
  for (const [dx, dy] of ORTHOGONAL) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= board.width || ny < 0 || ny >= board.height) continue;
    const next = ny * board.width + nx;
    if (!reached.has(next) && isStandable(board.squares[next] ?? null)) {
      reached.add(next);
      queue.push(next);
    }
  }
}

export function reachableStandable(
  board: Pick<SokobanBoard, 'width' | 'height' | 'squares' | 'worker'>
): Set<number> {
  if (board.worker === null) return new Set();
  const start = board.worker.y * board.width + board.worker.x;
  if (!isStandable(board.squares[start] ?? null)) return new Set();
  const reached = new Set([start]);
  const queue = [start];
  for (const at of queue) enqueueStandableNeighbors(board, at, reached, queue);
  return reached;
}

function isReachableNeighbor(
  grid: GridShape,
  nx: number,
  ny: number,
  reached: ReadonlySet<number>
): boolean {
  if (nx < 0 || nx >= grid.width || ny < 0 || ny >= grid.height) return false;
  const neighbor = ny * grid.width + nx;
  return reached.has(neighbor) && isStandable(grid.squares[neighbor] ?? null);
}

export function standableNeighborCount(
  grid: GridShape,
  reached: ReadonlySet<number>,
  index: number
): number {
  assert.positiveInteger(grid.width, 'sokoban grid width must be positive');
  const x = index % grid.width;
  const y = Math.floor(index / grid.width);
  let count = 0;
  for (const [dx, dy] of ORTHOGONAL) {
    if (isReachableNeighbor(grid, x + dx, y + dy, reached)) count += 1;
  }
  return count;
}

function transformedChar(
  rows: readonly string[],
  width: number,
  height: number,
  coords: { readonly x: number; readonly y: number; readonly transform: number }
): string {
  const swapAxes = coords.transform >= 4;
  const ox = (coords.transform & 1) !== 0 ? width - 1 - coords.x : coords.x;
  const oy = (coords.transform & 2) !== 0 ? height - 1 - coords.y : coords.y;
  const sx = swapAxes ? oy : ox;
  const sy = swapAxes ? ox : oy;
  return rows[sy]?.[sx] ?? '';
}

function orientedBoardKey(
  rows: readonly string[],
  origWidth: number,
  origHeight: number,
  transform: number
): string {
  const swapAxes = transform >= 4;
  const width = swapAxes ? origHeight : origWidth;
  const height = swapAxes ? origWidth : origHeight;
  const transformed: string[] = [];
  for (let y = 0; y < height; y += 1) {
    let line = '';
    for (let x = 0; x < width; x += 1)
      line += transformedChar(rows, width, height, { x, y, transform });
    transformed.push(line);
  }
  return transformed.join('/');
}

export function sokobanSymmetryKey(board: SokobanBoard): string {
  const rows = sokobanBoardRows(board);
  let best = '';
  for (let transform = 0; transform < 8; transform += 1) {
    const candidate = orientedBoardKey(
      rows,
      board.width,
      board.height,
      transform
    );
    if (best === '' || candidate < best) best = candidate;
  }
  return best;
}
