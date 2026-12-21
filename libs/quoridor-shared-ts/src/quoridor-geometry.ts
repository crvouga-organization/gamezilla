import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  QUORIDOR_SIZE,
  type QuoridorBoardSize,
  type QuoridorMode,
  quoridorCenter,
  quoridorGoalDirection,
} from './quoridor-config';

export {
  QUORIDOR_MODES,
  QUORIDOR_SIZE,
  type QuoridorBoardSize,
  type QuoridorGoalDirection,
  type QuoridorMode,
} from './quoridor-config';

export type QuoridorWall = {
  readonly x: number;
  readonly y: number;
  readonly direction: 'h' | 'v';
};

export type Quoridor = {
  readonly mode: QuoridorMode;
  readonly size: QuoridorBoardSize;
  readonly startingWalls: number;
  readonly pawns: readonly number[];
  readonly remaining: readonly number[];
  readonly walls: readonly string[];
  readonly turn: number;
  readonly winner: number | null;
  readonly actions: readonly string[];
};

export function quoridorCell(
  cell: string,
  size: QuoridorBoardSize = QUORIDOR_SIZE
): number | null {
  if (cell.length !== 2) return null;
  const x = cell.charCodeAt(0) - 97;
  const y = cell.charCodeAt(1) - 49;
  if (x < 0 || x >= size || y < 0 || y >= size) return null;
  return x + y * size;
}

export function quoridorCellName(
  cell: number,
  size: QuoridorBoardSize = QUORIDOR_SIZE
): string {
  assert.positiveInteger(
    size,
    'Quoridor board size must be a positive integer'
  );
  if (!Number.isInteger(cell) || cell < 0 || cell >= size * size)
    throw new Error('Invalid Quoridor square');
  return `${String.fromCharCode(97 + (cell % size))}${Math.floor(cell / size) + 1}`;
}

export function quoridorWall(
  action: string,
  size: QuoridorBoardSize = QUORIDOR_SIZE
): QuoridorWall | null {
  if (action.length !== 3) return null;
  const direction = action[2];
  if (direction !== 'h' && direction !== 'v') return null;
  const x = action.charCodeAt(0) - 97;
  const y = action.charCodeAt(1) - 49;
  if (x < 0 || x >= size - 1 || y < 0 || y >= size - 1) return null;
  return { x, y, direction };
}

export function quoridorGoal(
  game: Quoridor,
  player: number,
  cell: number
): boolean {
  const size = game.size;
  const direction = quoridorGoalDirection(game.mode, player);
  if (direction === 'center') return cell === quoridorCenter(size);
  if (direction === 'north') return Math.floor(cell / size) === size - 1;
  if (direction === 'south') return Math.floor(cell / size) === 0;
  if (direction === 'east') return cell % size === size - 1;
  return cell % size === 0;
}

export function quoridorNeighbor(
  cell: number,
  dx: number,
  dy: number,
  size: QuoridorBoardSize = QUORIDOR_SIZE
): number | null {
  assert.positiveInteger(
    size,
    'Quoridor board size must be a positive integer'
  );
  const x = (cell % size) + dx;
  const y = Math.floor(cell / size) + dy;
  return x < 0 || x >= size || y < 0 || y >= size ? null : y * size + x;
}

export const QUORIDOR_DIRECTIONS = [
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 0],
] as const;

type Goal = 'hill' | 'north' | 'south' | 'east' | 'west';
type WallTopology = {
  readonly size: QuoridorBoardSize;
  readonly blocked: Uint8Array;
  readonly distances: Partial<Record<Goal, Int16Array>>;
};

function buildNeighbors(size: QuoridorBoardSize): Int16Array {
  const cellCount = size * size;
  assert.inRange(
    cellCount,
    1,
    256,
    'Quoridor board cell count must be bounded'
  );
  return Int16Array.from(
    Array.from({ length: cellCount }, (_, cell) =>
      QUORIDOR_DIRECTIONS.map(
        ([dx, dy]) => quoridorNeighbor(cell, dx, dy, size) ?? -1
      )
    ).flat()
  );
}

function buildGoals(
  size: QuoridorBoardSize
): Readonly<Record<Goal, readonly number[]>> {
  assert.inRange(size, 1, 16, 'Quoridor board size must be bounded');
  return {
    hill: [quoridorCenter(size)],
    north: Array.from(
      { length: size },
      (_, column) => (size - 1) * size + column
    ),
    south: Array.from({ length: size }, (_, column) => column),
    east: Array.from({ length: size }, (_, row) => row * size + (size - 1)),
    west: Array.from({ length: size }, (_, row) => row * size),
  };
}

const NEIGHBORS_BY_SIZE: Readonly<Record<QuoridorBoardSize, Int16Array>> = {
  5: buildNeighbors(5),
  7: buildNeighbors(7),
  9: buildNeighbors(9),
};

const GOALS_BY_SIZE: Readonly<
  Record<QuoridorBoardSize, Readonly<Record<Goal, readonly number[]>>>
> = {
  5: buildGoals(5),
  7: buildGoals(7),
  9: buildGoals(9),
};

const TOPOLOGIES_BY_SIZE: Readonly<
  Record<QuoridorBoardSize, WeakMap<readonly string[], WallTopology>>
> = {
  5: new WeakMap(),
  7: new WeakMap(),
  9: new WeakMap(),
};

const RECENT_TOPOLOGIES = new Map<string, WallTopology>();
const MAX_RECENT_TOPOLOGIES = 512;

function buildTopology(
  walls: readonly string[],
  size: QuoridorBoardSize
): WallTopology {
  const cellCount = size * size;
  assert.inRange(
    cellCount,
    1,
    256,
    'Quoridor topology cell count must be bounded'
  );
  const blocked = new Uint8Array(cellCount);
  for (const action of walls) {
    const wall = present(quoridorWall(action, size), 'quoridorWall(action)');
    const start = wall.y * size + wall.x;
    const horizontal = wall.direction === 'h';
    const across = horizontal ? size : 1;
    const along = horizontal ? 1 : size;
    const direction = horizontal ? 0 : 3;
    for (const from of [start, start + along]) {
      const to = from + across;
      blocked[from] =
        present(blocked[from], 'blocked[from]') | (1 << direction);
      blocked[to] =
        present(blocked[to], 'blocked[to]') | (1 << ((direction + 2) % 4));
    }
  }
  return { size, blocked, distances: {} };
}

function topology(
  walls: readonly string[],
  size: QuoridorBoardSize
): WallTopology {
  const map = TOPOLOGIES_BY_SIZE[size];
  const held = map.get(walls);
  if (held !== undefined) return held;
  const key = `${size}:${walls.join(',')}`;
  const recent = RECENT_TOPOLOGIES.get(key) ?? buildTopology(walls, size);
  RECENT_TOPOLOGIES.delete(key);
  RECENT_TOPOLOGIES.set(key, recent);
  if (RECENT_TOPOLOGIES.size > MAX_RECENT_TOPOLOGIES)
    RECENT_TOPOLOGIES.delete(
      present(
        RECENT_TOPOLOGIES.keys().next().value,
        'RECENT_TOPOLOGIES.keys().next().value'
      )
    );
  map.set(walls, recent);
  return recent;
}

function distanceField(board: WallTopology, goal: Goal): Int16Array {
  const held = board.distances[goal];
  if (held !== undefined) return held;
  const count = board.size * board.size;
  const neighbors = NEIGHBORS_BY_SIZE[board.size];
  const distances = new Int16Array(count).fill(-1);
  const queue = new Int16Array(count);
  let tail = 0;
  for (const cell of GOALS_BY_SIZE[board.size][goal]) {
    distances[cell] = 0;
    queue[tail++] = cell;
  }
  for (let head = 0; head < tail; head++) {
    const cell = present(queue[head], 'queue[head]');
    for (let direction = 0; direction < 4; direction++) {
      const next = present(
        neighbors[cell * 4 + direction],
        'neighbors[cell * 4 + direction]'
      );
      if (
        next < 0 ||
        present(distances[next], 'distances[next]') >= 0 ||
        (present(board.blocked[cell], 'board.blocked[cell]') &
          (1 << direction)) !==
          0
      )
        continue;
      distances[next] = present(distances[cell], 'distances[cell]') + 1;
      queue[tail++] = next;
    }
  }
  board.distances[goal] = distances;
  return distances;
}

export function quoridorConnected(
  walls: readonly string[],
  a: number,
  b: number,
  size: QuoridorBoardSize = QUORIDOR_SIZE
): boolean {
  assert.positiveInteger(
    size,
    'Quoridor board size must be a positive integer'
  );
  const ax = a % size;
  const ay = Math.floor(a / size);
  const bx = b % size;
  const by = Math.floor(b / size);
  if (Math.abs(ax - bx) + Math.abs(ay - by) !== 1) return false;
  const direction = by > ay ? 0 : bx < ax ? 1 : by < ay ? 2 : 3;
  return (
    (present(
      topology(walls, size).blocked[a],
      'topology(walls, size).blocked[a]'
    ) &
      (1 << direction)) ===
    0
  );
}

function goalKey(game: Quoridor, player: number): Goal {
  const direction = quoridorGoalDirection(game.mode, player);
  return direction === 'center' ? 'hill' : direction;
}

export function quoridorDistance(
  game: Quoridor,
  player: number,
  start = present(game.pawns[player], 'game.pawns[player]')
): number {
  const distance =
    distanceField(topology(game.walls, game.size), goalKey(game, player))[
      start
    ] ?? -1;
  return distance < 0 ? Infinity : distance;
}
