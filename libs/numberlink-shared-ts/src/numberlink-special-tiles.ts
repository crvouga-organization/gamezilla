import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  type NumberlinkDefinition as Board,
  type Cell,
  cellKey,
  type GateDirection,
  inBounds,
  type NumberlinkIssue,
  sameCell,
  wrapsX,
  wrapsY,
} from './numberlink-types';

export const GATE_DIRECTIONS = ['n', 'e', 's', 'w'] as const;

const GATE_VECTORS: Readonly<
  Record<GateDirection, { readonly dx: number; readonly dy: number }>
> = {
  n: { dx: 0, dy: -1 },
  e: { dx: 1, dy: 0 },
  s: { dx: 0, dy: 1 },
  w: { dx: -1, dy: 0 },
};

export function lockOwner(board: Board, at: Cell): string | undefined {
  return board.locks?.find((lock) => sameCell(lock.cell, at))?.pairId;
}

export function gateDirection(
  board: Board,
  at: Cell
): GateDirection | undefined {
  return board.gates?.find((gate) => sameCell(gate.cell, at))?.direction;
}

export function waypointAllows(
  board: Board,
  pairId: string,
  cells: readonly Cell[],
  to: Cell
): boolean {
  const owner = lockOwner(board, to);
  if (owner === undefined) return true;
  if (owner !== pairId) return false;
  const chain = board.locks?.filter((lock) => lock.pairId === pairId) ?? [];
  if (chain.length < 3) return true;
  const visited = cells.filter((cell) => lockOwner(board, cell) === pairId);
  const next = [...visited, to];
  return [chain, [...chain].reverse()].some((order) =>
    next.every((cell, i) => {
      const lock = order[i];
      return lock !== undefined && sameCell(lock.cell, cell);
    })
  );
}

export function gateAllowsDelta(
  board: Board,
  from: Cell,
  to: Cell,
  delta: { readonly dx: number; readonly dy: number }
): boolean {
  const fromGate = gateDirection(board, from);
  if (fromGate !== undefined) {
    const v = GATE_VECTORS[fromGate];
    if (delta.dx !== v.dx || delta.dy !== v.dy) return false;
  }
  const toGate = gateDirection(board, to);
  if (toGate !== undefined) {
    const v = GATE_VECTORS[toGate];
    if (delta.dx !== v.dx || delta.dy !== v.dy) return false;
  }
  return true;
}

function stepFrom(
  board: Board,
  cell: Cell,
  dx: number,
  dy: number
): Cell | null {
  assert.positiveInteger(board.width, 'board width must be a positive integer');
  assert.positiveInteger(
    board.height,
    'board height must be a positive integer'
  );
  let x = cell.x + dx;
  let y = cell.y + dy;
  if (wrapsX(board)) x = ((x % board.width) + board.width) % board.width;
  if (wrapsY(board)) y = ((y % board.height) + board.height) % board.height;
  const target = { x, y };
  return inBounds(board, target) ? target : null;
}

function lockIssues(board: Board, occupied: Set<string>): NumberlinkIssue[] {
  const issues: NumberlinkIssue[] = [];
  const pairIds = new Set(board.pairs.map((pair) => pair.id));
  for (const lock of board.locks ?? []) {
    const key = cellKey(lock.cell);
    if (!inBounds(board, lock.cell) || occupied.has(key))
      issues.push({
        code: 'invalid_terrain',
        cell: lock.cell,
        message: 'Place each feature on a different open cell.',
      });
    else if (!pairIds.has(lock.pairId))
      issues.push({
        code: 'invalid_terrain',
        cell: lock.cell,
        pairId: lock.pairId,
        message: 'Assign each waypoint to an existing pair.',
      });
    occupied.add(key);
  }
  return issues;
}

function gateEndpointsValid(
  board: Board,
  cell: Cell,
  direction: GateDirection,
  openEdge: (board: Board, a: Cell, b: Cell) => boolean
): boolean {
  if (board.hex && (direction === 'n' || direction === 's')) return false;
  const v = GATE_VECTORS[direction];
  const before = stepFrom(board, cell, -v.dx, -v.dy);
  const after = stepFrom(board, cell, v.dx, v.dy);
  if (!before || !after) return false;
  return openEdge(board, before, cell) && openEdge(board, cell, after);
}

function gateIssues(
  board: Board,
  occupied: Set<string>,
  openEdge: (board: Board, a: Cell, b: Cell) => boolean
): NumberlinkIssue[] {
  const issues: NumberlinkIssue[] = [];
  for (const gate of board.gates ?? []) {
    const key = cellKey(gate.cell);
    if (!inBounds(board, gate.cell) || occupied.has(key)) {
      issues.push({
        code: 'invalid_terrain',
        cell: gate.cell,
        message: 'Place each feature on a different open cell.',
      });
    } else if (
      !gateEndpointsValid(board, gate.cell, gate.direction, openEdge)
    ) {
      issues.push({
        code: 'invalid_terrain',
        cell: gate.cell,
        message: 'Point each one-way gate between two open neighboring cells.',
      });
    }
    occupied.add(key);
  }
  return issues;
}

export function specialTileIssues(
  board: Board,
  occupied: Set<string>,
  openEdge: (board: Board, a: Cell, b: Cell) => boolean
): NumberlinkIssue[] {
  return [
    ...lockIssues(board, occupied),
    ...gateIssues(board, occupied, openEdge),
  ];
}
