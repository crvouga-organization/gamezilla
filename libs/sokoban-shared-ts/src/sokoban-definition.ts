import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import * as z from 'zod';
import {
  readSokobanNotation,
  SOKOBAN_DEFINITION_TEXT_LIMIT,
} from './sokoban-notation';
import {
  boardFromRows,
  reachableStandable,
  sokobanBoardRows,
  TOO_LARGE,
  UNREADABLE,
} from './sokoban-rows';
import {
  isStandable,
  refuse,
  SOKOBAN_MAX_SIZE,
  SOKOBAN_MIN_SIZE,
  type SokobanBoard,
  type SokobanIssue,
  type SokobanSquare,
  type Validation,
} from './sokoban-types';

export { SOKOBAN_DEFINITION_TEXT_LIMIT } from './sokoban-notation';
export { sokobanBoardRows } from './sokoban-rows';

const definitionSchema = z
  .object({
    format: z.literal(1),
    rows: z.array(z.string()).min(SOKOBAN_MIN_SIZE).max(SOKOBAN_MAX_SIZE),
  })
  .strict();

export function encodeSokobanBoard(board: SokobanBoard): string {
  return JSON.stringify({ format: 1, rows: sokobanBoardRows(board) });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function decodeNotationBoard(text: string): Validation<SokobanBoard> {
  const parsed = readSokobanNotation(text);
  if (!parsed.valid) return parsed;
  if (parsed.value.extensions.length > 0)
    return refuse(
      'unsupported_extension',
      `This board needs ${parsed.value.extensions.map(([key]) => key).join(', ')}. Choose a classic Sokoban board to play.`
    );
  return { valid: true, value: parsed.value.board };
}

function rowCountOf(input: unknown): number {
  return typeof input === 'object' &&
    input !== null &&
    'rows' in input &&
    Array.isArray(input.rows)
    ? input.rows.length
    : 0;
}

function decodeJsonBoard(text: string): Validation<SokobanBoard> {
  const input = parseJson(text);
  if (rowCountOf(input) > SOKOBAN_MAX_SIZE)
    return { valid: false, issues: [TOO_LARGE] };
  const parsed = definitionSchema.safeParse(input);
  if (!parsed.success) return { valid: false, issues: [UNREADABLE] };
  const board = boardFromRows(parsed.data.rows);
  if (!board.valid) return board;
  return encodeSokobanBoard(board.value) === text
    ? board
    : { valid: false, issues: [UNREADABLE] };
}

export function decodeSokobanBoard(text: unknown): Validation<SokobanBoard> {
  if (typeof text !== 'string') return { valid: false, issues: [UNREADABLE] };
  if (text.length > SOKOBAN_DEFINITION_TEXT_LIMIT)
    return { valid: false, issues: [TOO_LARGE] };
  if (text.startsWith('SK')) return decodeNotationBoard(text);
  return decodeJsonBoard(text);
}

export function sokobanGoalCount(board: SokobanBoard): number {
  let goals = 0;
  for (const square of board.squares) if (square === 'goal') goals += 1;
  return goals;
}

export function sokobanCorrections(board: SokobanBoard): SokobanIssue[] {
  const issues: SokobanIssue[] = [];
  if (board.worker === null)
    issues.push({
      code: 'needs_worker',
      message: 'Place the worker on the board.',
    });
  if (board.crates.length === 0)
    issues.push({ code: 'needs_crate', message: 'Place at least one crate.' });
  if (board.crates.length !== sokobanGoalCount(board))
    issues.push({
      code: 'crate_goal_mismatch',
      message: 'Use as many crates as goals.',
    });
  return issues;
}

export function validateSokobanDefinition(
  text: unknown
): Validation<SokobanBoard> {
  const board = decodeSokobanBoard(text);
  if (!board.valid) return board;
  const issues = sokobanCorrections(board.value);
  return issues.length === 0 ? board : { valid: false, issues };
}

type BoardBounds = {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
};

function isReachedAt(
  grid: Pick<SokobanBoard, 'width' | 'height'>,
  nx: number,
  ny: number,
  reached: ReadonlySet<number>
): boolean {
  return (
    nx >= 0 &&
    nx < grid.width &&
    ny >= 0 &&
    ny < grid.height &&
    reached.has(ny * grid.width + nx)
  );
}

function nearReachable(
  grid: Pick<SokobanBoard, 'width' | 'height'>,
  index: number,
  reached: ReadonlySet<number>
): boolean {
  assert.positiveInteger(grid.width, 'sokoban grid width must be positive');
  const x = index % grid.width;
  const y = Math.floor(index / grid.width);
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (isReachedAt(grid, x + dx, y + dy, reached)) return true;
    }
  }
  return false;
}

function allTargetsReachable(
  board: SokobanBoard,
  reached: ReadonlySet<number>
): boolean {
  if (reached.size === 0) return false;
  for (const crate of board.crates) {
    if (!reached.has(crate.y * board.width + crate.x)) return false;
  }
  for (let index = 0; index < board.squares.length; index += 1) {
    if (board.squares[index] === 'goal' && !reached.has(index)) return false;
  }
  return true;
}

function trimmedOutsideSquares(
  board: SokobanBoard,
  reached: ReadonlySet<number>
): SokobanSquare[] {
  const wallClosed = board.squares.map((square, index) =>
    isStandable(square) && !reached.has(index) ? 'wall' : square
  );
  return wallClosed.map((square, index) => {
    if (square !== 'wall') return square;
    return nearReachable(board, index, reached) ? 'wall' : 'outside';
  });
}

function visibleBoardBounds(
  width: number,
  height: number,
  squares: readonly SokobanSquare[]
): BoardBounds | null {
  assert.positiveInteger(width, 'sokoban board width must be positive');
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let index = 0; index < squares.length; index += 1) {
    if (squares[index] === 'outside') continue;
    const x = index % width;
    const y = Math.floor(index / width);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return minX > maxX || minY > maxY ? null : { minX, maxX, minY, maxY };
}

function withinBoardLimits(width: number, height: number): boolean {
  return (
    width >= SOKOBAN_MIN_SIZE &&
    width <= SOKOBAN_MAX_SIZE &&
    height >= SOKOBAN_MIN_SIZE &&
    height <= SOKOBAN_MAX_SIZE
  );
}

export function cropSokobanWalls(board: SokobanBoard): SokobanBoard | null {
  if (board.worker === null) return null;
  const reached = reachableStandable(board);
  if (!allTargetsReachable(board, reached)) return null;

  const trimmedSquares = trimmedOutsideSquares(board, reached);
  const bounds = visibleBoardBounds(board.width, board.height, trimmedSquares);
  if (bounds === null) return null;
  const width = bounds.maxX - bounds.minX + 1;
  const height = bounds.maxY - bounds.minY + 1;
  if (!withinBoardLimits(width, height)) return null;

  const squares: SokobanSquare[] = [];
  for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
    for (let x = bounds.minX; x <= bounds.maxX; x += 1)
      squares.push(trimmedSquares[y * board.width + x] ?? 'outside');
  }

  const cropped: SokobanBoard = {
    width,
    height,
    squares,
    worker: {
      x: board.worker.x - bounds.minX,
      y: board.worker.y - bounds.minY,
    },
    crates: board.crates.map((crate) => ({
      x: crate.x - bounds.minX,
      y: crate.y - bounds.minY,
    })),
  };
  return sokobanCorrections(cropped).length === 0 ? cropped : null;
}
