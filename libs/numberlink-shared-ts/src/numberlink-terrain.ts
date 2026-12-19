import {
  gateAllowsDelta,
  gateDirection,
  lockOwner,
  specialTileIssues,
} from './numberlink-special-tiles';
import {
  type NumberlinkDefinition as Board,
  type Cell,
  type CellLink,
  cellKey,
  inBounds,
  type NumberlinkIssue,
  sameCell,
  wrapsX,
  wrapsY,
} from './numberlink-types';

export function hasCell(cells: readonly Cell[] | undefined, at: Cell): boolean {
  return cells?.some((cell) => sameCell(cell, at)) ?? false;
}

export function portalExit(board: Board, at: Cell): Cell | undefined {
  for (const [a, b] of board.portals ?? []) {
    if (sameCell(a, at)) return b;
    if (sameCell(b, at)) return a;
  }
  return undefined;
}

export function reserved(board: Board, at: Cell): boolean {
  return (
    hasCell(board.holes, at) ||
    hasCell(board.bridges, at) ||
    portalExit(board, at) !== undefined ||
    lockOwner(board, at) !== undefined ||
    gateDirection(board, at) !== undefined
  );
}

function linked([a, b]: CellLink, from: Cell, to: Cell): boolean {
  return (
    (sameCell(a, from) && sameCell(b, to)) ||
    (sameCell(a, to) && sameCell(b, from))
  );
}

function column(board: Board, cell: Cell): number {
  return cell.x + (board.hex ? (cell.y % 2) / 2 : 0);
}

function wrappedDeltaY(board: Board, a: Cell, b: Cell): number | null {
  const raw = b.y - a.y;
  if (raw === 0 || raw === 1 || raw === -1) return raw;
  if (!wrapsY(board)) return null;
  if (a.y === board.height - 1 && b.y === 0) return 1;
  if (a.y === 0 && b.y === board.height - 1) return -1;
  return null;
}

function wrappedDeltaX(board: Board, a: Cell, b: Cell): number {
  const raw = column(board, b) - column(board, a);
  if (!wrapsX(board)) return raw;
  if (raw > board.width / 2) return raw - board.width;
  if (raw < -board.width / 2) return raw + board.width;
  return raw;
}

function stepDelta(
  board: Board,
  a: Cell,
  b: Cell
): { readonly dx: number; readonly dy: number } | null {
  const dy = wrappedDeltaY(board, a, b);
  if (dy === null) return null;
  const dx = wrappedDeltaX(board, a, b);
  const adx = Math.abs(dx);
  const valid = dy === 0 ? adx === 1 : adx === (board.hex ? 0.5 : 0);
  return valid ? { dx, dy } : null;
}

export function touching(board: Board, a: Cell, b: Cell): boolean {
  return stepDelta(board, a, b) !== null;
}

export function openEdge(board: Board, a: Cell, b: Cell): boolean {
  return (
    touching(board, a, b) &&
    !hasCell(board.holes, b) &&
    !board.walls?.some((w) => linked(w, a, b))
  );
}

function lane(board: Board, a: Cell, b: Cell): number {
  const delta = stepDelta(board, a, b);
  if (!delta || delta.dy === 0) return 0;
  return delta.dx * delta.dy < 0 ? 2 : 1;
}

export function track(
  board: Board | undefined,
  cell: Cell,
  previous: Cell | undefined
): string {
  const key = cellKey(cell);
  return board && previous && hasCell(board.bridges, cell)
    ? `${key}:${lane(board, previous, cell)}`
    : key;
}

export function slots(board: Board): number {
  return (
    board.width * board.height -
    (board.holes?.length ?? 0) +
    (board.bridges?.length ?? 0) * (board.hex ? 2 : 1)
  );
}

export function forcedExit(
  board: Board,
  previous: Cell | undefined,
  at: Cell
): Cell | undefined {
  const exit = portalExit(board, at);
  return exit && (!previous || !sameCell(previous, exit)) ? exit : undefined;
}

export function allowsStep(
  board: Board,
  previous: Cell | undefined,
  at: Cell,
  to: Cell
): boolean {
  const forced = forcedExit(board, previous, at);
  if (forced) return sameCell(forced, to);
  if (!openEdge(board, at, to)) return false;
  const delta = stepDelta(board, at, to);
  if (delta && !gateAllowsDelta(board, at, to, delta)) return false;
  return (
    !previous ||
    !hasCell(board.bridges, at) ||
    lane(board, previous, at) === lane(board, at, to)
  );
}

function wrapIssues(board: Board): NumberlinkIssue[] {
  const issues: NumberlinkIssue[] = [];
  if (wrapsX(board) && board.width < 3)
    issues.push({
      code: 'invalid_terrain',
      message: 'Horizontal wrap needs at least 3 columns.',
    });
  if (wrapsY(board) && board.height < 3)
    issues.push({
      code: 'invalid_terrain',
      message: 'Vertical wrap needs at least 3 rows.',
    });
  if (board.hex && wrapsY(board) && board.height % 2 !== 0)
    issues.push({
      code: 'invalid_terrain',
      message: 'Vertical wrap on a hex board needs an even number of rows.',
    });
  return issues;
}

export function terrainIssues(board: Board): NumberlinkIssue[] {
  const issues: NumberlinkIssue[] = wrapIssues(board);
  const occupied = new Set(
    board.pairs.flatMap((pair) => pair.endpoints.map(cellKey))
  );
  for (const cell of [
    ...(board.holes ?? []),
    ...(board.bridges ?? []),
    ...(board.portals?.flat() ?? []),
  ]) {
    if (!inBounds(board, cell) || occupied.has(cellKey(cell)))
      issues.push({
        code: 'invalid_terrain',
        cell,
        message: 'Place each feature on a different open cell.',
      });
    occupied.add(cellKey(cell));
  }
  return [
    ...issues,
    ...specialTileIssues(board, occupied, openEdge),
    ...wallIssues(board),
  ];
}
function wallIssues(board: Board): NumberlinkIssue[] {
  const issues: NumberlinkIssue[] = [];
  const edges = new Set<string>();
  for (const [a, b] of board.walls ?? []) {
    const key = [cellKey(a), cellKey(b)].sort().join('/');
    if (
      edges.has(key) ||
      !touching(board, a, b) ||
      [a, b].some(
        (cell) => !inBounds(board, cell) || hasCell(board.holes, cell)
      )
    )
      issues.push({
        code: 'invalid_wall',
        cell: a,
        message: 'Walls must separate two neighboring playable cells.',
      });
    edges.add(key);
  }
  return issues;
}
