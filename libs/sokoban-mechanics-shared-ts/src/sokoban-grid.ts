import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { cellAt } from './packed-cells';

export const UNREACHABLE = 1_000_000_000;

export const DIRECTION_INDEXES = [0, 1, 2, 3] as const;
export const OPPOSITE_INDEX = [1, 0, 3, 2] as const;

export type CrateGrid = {
  readonly size: number;
  readonly walkable: Uint8Array;
  readonly goal: Uint8Array;
  readonly neighbours: Int32Array;
  readonly openings: Int32Array;
  readonly goalDistances: readonly Int32Array[];
};

type GridShape = Omit<CrateGrid, 'goalDistances'>;

type CrateGridInput = {
  readonly width: number;
  readonly height: number;
  readonly squares: readonly string[];
};

function neighbourSquares({ width, squares }: CrateGridInput): Int32Array {
  assert.positiveInteger(width, 'sokoban grid width must be positive');
  const size = squares.length;
  const neighbours = new Int32Array(squares.length * 4).fill(-1);
  for (let square = 0; square < size; square += 1) {
    const column = square % width;
    const at = square * 4;
    if (square >= width) neighbours[at] = square - width;
    if (square < size - width) neighbours[at + 1] = square + width;
    if (column > 0) neighbours[at + 2] = square - 1;
    if (column < width - 1) neighbours[at + 3] = square + 1;
  }
  return neighbours;
}

function gridShape(input: CrateGridInput): GridShape {
  const { squares } = input;
  const size = squares.length;
  const goal = Uint8Array.from(squares, (kind) => (kind === 'goal' ? 1 : 0));
  const walkable = Uint8Array.from(squares, (kind) =>
    kind === 'goal' || kind === 'floor' ? 1 : 0
  );
  const neighbours = neighbourSquares(input);
  const openings = neighbours.map((square) =>
    square >= 0 && walkable[square] === 1 ? square : size
  );
  return { size, walkable, goal, neighbours, openings };
}

function pushDistances(grid: GridShape, goal: number): Int32Array {
  const distance = new Int32Array(grid.walkable.length).fill(UNREACHABLE);
  const queue = [goal];
  distance[goal] = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const at = present(queue[head], 'queue[head]');
    const next = cellAt(distance, at) + 1;
    for (const direction of DIRECTION_INDEXES) {
      const behind = OPPOSITE_INDEX[direction];
      const before = cellAt(grid.openings, at * 4 + behind);
      if (before === grid.size || distance[before] !== UNREACHABLE) continue;
      if (grid.openings[before * 4 + behind] === grid.size) continue;
      distance[before] = next;
      queue.push(before);
    }
  }
  return distance;
}

export function crateGridOf(input: CrateGridInput): CrateGrid {
  assert.equals(
    input.squares.length,
    input.width * input.height,
    'a sokoban grid needs one square for every cell'
  );
  const shape = gridShape(input);
  const goals = [...shape.goal.keys()].filter(
    (square) => shape.goal[square] === 1
  );
  return {
    ...shape,
    goalDistances: goals.map((goal) => pushDistances(shape, goal)),
  };
}

export function nearestGoalDistances(grid: CrateGrid): Int32Array {
  const nearest = new Int32Array(grid.walkable.length).fill(UNREACHABLE);
  for (const distances of grid.goalDistances)
    for (let square = 0; square < nearest.length; square += 1) {
      const distance = cellAt(distances, square);
      if (distance < cellAt(nearest, square)) nearest[square] = distance;
    }
  return nearest;
}

export function goalsWithinReach(
  grid: CrateGrid
): readonly (readonly number[])[] {
  const goals = Array.from(grid.walkable, (): number[] => []);
  for (const [goal, distances] of grid.goalDistances.entries())
    for (const [square, reachable] of goals.entries())
      if (distances[square] !== UNREACHABLE) reachable.push(goal);
  return goals;
}

function isSolid(
  grid: CrateGrid,
  occupied: Uint8Array,
  square: number
): boolean {
  return square < 0 || grid.walkable[square] === 0 || occupied[square] === 1;
}

function isStrayCrate(
  grid: CrateGrid,
  occupied: Uint8Array,
  square: number
): boolean {
  return square >= 0 && occupied[square] === 1 && grid.goal[square] === 0;
}

function stepFrom(grid: CrateGrid, square: number, direction: number): number {
  return square < 0 ? -1 : cellAt(grid.neighbours, square * 4 + direction);
}

function blockFreezes(
  grid: CrateGrid,
  occupied: Uint8Array,
  square: number,
  turn: number
): boolean {
  const vertical = turn >> 1;
  const side = stepFrom(grid, square, 2 + (turn & 1));
  if (!isSolid(grid, occupied, side)) return false;
  const above = stepFrom(grid, square, vertical);
  if (!isSolid(grid, occupied, above)) return false;
  const corner = above < 0 ? -1 : stepFrom(grid, side, vertical);
  return (
    isSolid(grid, occupied, corner) &&
    (isStrayCrate(grid, occupied, square) ||
      isStrayCrate(grid, occupied, side) ||
      isStrayCrate(grid, occupied, above) ||
      isStrayCrate(grid, occupied, corner))
  );
}

export function freezesCrate(
  grid: CrateGrid,
  occupied: Uint8Array,
  square: number
): boolean {
  for (let turn = 0; turn < 4; turn += 1)
    if (blockFreezes(grid, occupied, square, turn)) return true;
  return false;
}

export type CrateWalk = {
  readonly steps: Int32Array;
  readonly queue: Int32Array;
};

const UNSEEN = -1;
const BLOCKED = -2;

export function createCrateWalk(grid: CrateGrid): CrateWalk {
  return {
    steps: new Int32Array(grid.walkable.length + 1).fill(UNSEEN),
    queue: new Int32Array(grid.walkable.length + 1),
  };
}

export function walkFrom(
  walk: CrateWalk,
  grid: CrateGrid,
  occupied: Uint8Array,
  from: number
): number {
  const { steps, queue } = walk;
  const { openings, size } = grid;
  steps.fill(UNSEEN);
  steps[size] = BLOCKED;
  steps[from] = 0;
  queue[0] = from;
  let lowest = from;
  let reached = 1;
  for (let head = 0; head < reached; head += 1) {
    const square = cellAt(queue, head);
    const next = cellAt(steps, square) + 1;
    for (let edge = square * 4; edge < square * 4 + 4; edge += 1) {
      const to = cellAt(openings, edge);
      if (steps[to] !== UNSEEN || occupied[to] === 1) continue;
      steps[to] = next;
      queue[reached] = to;
      reached += 1;
      if (to < lowest) lowest = to;
    }
  }
  return lowest;
}

export function stepsTo(walk: CrateWalk, square: number): number {
  return square < 0 ? UNSEEN : cellAt(walk.steps, square);
}
