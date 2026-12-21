import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type DeadlockCell = { readonly x: number; readonly y: number };
export type DeadlockSquare = 'wall' | 'floor' | 'goal' | 'outside';
export type DeadlockDirection = 'up' | 'down' | 'left' | 'right';

export type DeadlockBoard = {
  readonly width: number;
  readonly height: number;
  readonly squares: readonly DeadlockSquare[];
  readonly worker: DeadlockCell | null;
  readonly crates: readonly DeadlockCell[];
};

export type SokobanDeadlockKind =
  | 'corner'
  | 'wall-trap'
  | 'freeze'
  | 'goal-conflict';

export type SokobanDeadlockedCrate = {
  readonly crateIndex: number;
  readonly cell: DeadlockCell;
  readonly kind: SokobanDeadlockKind;
};

export type SokobanDeadlockReport = {
  readonly deadlocked: boolean;
  readonly crates: readonly SokobanDeadlockedCrate[];
  readonly kind: SokobanDeadlockKind | null;
};

const DIRECTIONS: readonly DeadlockDirection[] = [
  'up',
  'down',
  'left',
  'right',
];

const DELTAS: Readonly<Record<DeadlockDirection, readonly [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

const OPPOSITE: Readonly<Record<DeadlockDirection, DeadlockDirection>> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

type DeadlockGrid = {
  readonly width: number;
  readonly height: number;
  readonly walkable: readonly boolean[];
  readonly goal: readonly boolean[];
  readonly dead: readonly boolean[];
  readonly reachableGoals: readonly (readonly number[])[];
};

function isStandableSquare(square: DeadlockSquare | undefined): boolean {
  return square === 'floor' || square === 'goal';
}

function neighbour(
  grid: Pick<DeadlockGrid, 'width' | 'height'>,
  index: number,
  direction: DeadlockDirection
): number {
  assert.positiveInteger(
    grid.width,
    'sokoban deadlock grid width must be a positive integer'
  );
  const [dx, dy] = DELTAS[direction];
  const x = (index % grid.width) + dx;
  const y = Math.floor(index / grid.width) + dy;
  return x < 0 || y < 0 || x >= grid.width || y >= grid.height
    ? -1
    : y * grid.width + x;
}

function canPullFrom(
  grid: Pick<DeadlockGrid, 'width' | 'height' | 'walkable'>,
  reached: readonly boolean[],
  before: number,
  stand: number
): boolean {
  return (
    before >= 0 &&
    stand >= 0 &&
    grid.walkable[before] === true &&
    grid.walkable[stand] === true &&
    reached[before] === false
  );
}

function pullReachableFrom(
  grid: Pick<DeadlockGrid, 'width' | 'height' | 'walkable'>,
  goalIndex: number
): boolean[] {
  const reached = grid.walkable.map(() => false);
  reached[goalIndex] = true;
  const queue = [goalIndex];
  for (let head = 0; head < queue.length; head += 1) {
    const at = present(queue[head], 'queue[head]');
    for (const direction of DIRECTIONS) {
      const opp = OPPOSITE[direction];
      const before = neighbour(grid, at, opp);
      const stand = before < 0 ? -1 : neighbour(grid, before, opp);
      if (!canPullFrom(grid, reached, before, stand)) continue;
      reached[before] = true;
      queue.push(before);
    }
  }
  return reached;
}

function buildDeadlockGrid(board: DeadlockBoard): DeadlockGrid {
  const walkable = board.squares.map((square) => isStandableSquare(square));
  const goal = board.squares.map((square) => square === 'goal');
  const reachableGoals = walkable.map((): number[] => []);
  const shape = { width: board.width, height: board.height, walkable };
  goal.forEach((isGoal, goalIndex) => {
    if (!isGoal) return;
    const reached = pullReachableFrom(shape, goalIndex);
    reached.forEach((ok, squareIndex) => {
      if (ok) reachableGoals[squareIndex]?.push(goalIndex);
    });
  });
  const dead = walkable.map(
    (isWalkable, index) =>
      isWalkable && (reachableGoals[index]?.length ?? 0) === 0
  );
  return { ...shape, goal, dead, reachableGoals };
}

function isSolid(grid: DeadlockGrid, index: number): boolean {
  return index < 0 || grid.walkable[index] !== true;
}

function isCornerSquare(grid: DeadlockGrid, index: number): boolean {
  const vert =
    isSolid(grid, neighbour(grid, index, 'up')) ||
    isSolid(grid, neighbour(grid, index, 'down'));
  const horiz =
    isSolid(grid, neighbour(grid, index, 'left')) ||
    isSolid(grid, neighbour(grid, index, 'right'));
  return vert && horiz;
}

function isAxisBlocked(
  grid: DeadlockGrid,
  frozen: ReadonlySet<number>,
  at: number,
  axis: readonly [DeadlockDirection, DeadlockDirection]
): boolean {
  const n1 = neighbour(grid, at, axis[0]);
  const n2 = neighbour(grid, at, axis[1]);
  if (isSolid(grid, n1) || isSolid(grid, n2)) return true;
  if (grid.dead[n1] === true && grid.dead[n2] === true) return true;
  return frozen.has(n1) || frozen.has(n2);
}

function computeFrozenCrates(
  grid: DeadlockGrid,
  crateIndices: readonly number[]
): Set<number> {
  const frozen = new Set(crateIndices);
  for (let pass = 0; pass < crateIndices.length; pass += 1) {
    let changed = false;
    for (const at of [...frozen]) {
      const horiz = isAxisBlocked(grid, frozen, at, ['left', 'right']);
      const vert = isAxisBlocked(grid, frozen, at, ['up', 'down']);
      if (!horiz || !vert) {
        frozen.delete(at);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return frozen;
}

type MatchFrame = { readonly crate: number; nextGoalIndex: number };

type MatchingState = {
  readonly crateByGoal: Map<number, number>;
  readonly crates: readonly number[];
  readonly reachableGoals: readonly (readonly number[])[];
  readonly stepLimit: number;
};

function commitAugmentingPath(
  state: MatchingState,
  stack: readonly MatchFrame[],
  goal: number,
  crate: number
): void {
  state.crateByGoal.set(goal, crate);
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const frame = present(stack[i], 'stack[i]');
    const square = present(state.crates[frame.crate], 'crates[frame.crate]');
    const chosenGoal = present(
      state.reachableGoals[square]?.[frame.nextGoalIndex - 1],
      'chosenGoal'
    );
    state.crateByGoal.set(chosenGoal, frame.crate);
  }
}

function matchSingleCrate(state: MatchingState, startCrate: number): boolean {
  const seenGoals = new Set<number>();
  const stack: MatchFrame[] = [{ crate: startCrate, nextGoalIndex: 0 }];
  for (let steps = 0; steps < state.stepLimit && stack.length > 0; steps += 1) {
    const frame = present(stack.at(-1), 'stack.at(-1)');
    const square = present(state.crates[frame.crate], 'crates[frame.crate]');
    const goals = state.reachableGoals[square] ?? [];
    if (frame.nextGoalIndex >= goals.length) {
      stack.pop();
      continue;
    }
    const goal = present(goals[frame.nextGoalIndex], 'goals[nextGoalIndex]');
    frame.nextGoalIndex += 1;
    if (seenGoals.has(goal)) continue;
    seenGoals.add(goal);
    const owner = state.crateByGoal.get(goal);
    if (owner === undefined) {
      stack.pop();
      commitAugmentingPath(state, stack, goal, frame.crate);
      return true;
    }
    if (stack.length > state.crates.length) return false;
    stack.push({ crate: owner, nextGoalIndex: 0 });
  }
  return false;
}

function canMatchCrates(
  crates: readonly number[],
  reachableGoals: readonly (readonly number[])[]
): boolean {
  const edgeCount = crates.reduce(
    (sum, square) => sum + (reachableGoals[square]?.length ?? 0),
    0
  );
  const state: MatchingState = {
    crateByGoal: new Map(),
    crates,
    reachableGoals,
    stepLimit: edgeCount + crates.length + 1,
  };
  for (let i = 0; i < crates.length; i += 1) {
    if (!matchSingleCrate(state, i)) return false;
  }
  return true;
}

function classifyDirectDeadlocks(
  grid: DeadlockGrid,
  crates: readonly DeadlockCell[],
  crateIndices: readonly number[]
): SokobanDeadlockedCrate[] {
  const frozen = computeFrozenCrates(grid, crateIndices);
  const deadlocked: SokobanDeadlockedCrate[] = [];
  for (let i = 0; i < crateIndices.length; i += 1) {
    const at = present(crateIndices[i], 'crateIndices[i]');
    const cell = present(crates[i], 'crates[i]');
    if (grid.goal[at]) continue;
    if (grid.dead[at]) {
      deadlocked.push({
        crateIndex: i,
        cell,
        kind: isCornerSquare(grid, at) ? 'corner' : 'wall-trap',
      });
    } else if (frozen.has(at)) {
      deadlocked.push({ crateIndex: i, cell, kind: 'freeze' });
    }
  }
  return deadlocked;
}

export function computeDeadSquares(board: DeadlockBoard): readonly boolean[] {
  return buildDeadlockGrid(board).dead;
}

type DeadlockPosition = {
  readonly worker: DeadlockCell;
  readonly crates: readonly DeadlockCell[];
};

export function analyzeSokobanDeadlock(
  board: DeadlockBoard,
  position: DeadlockPosition
): SokobanDeadlockReport {
  return createDeadlockAnalyzer(board)(position);
}

export function createDeadlockAnalyzer(board: DeadlockBoard) {
  let grid: DeadlockGrid | undefined;
  return (position: DeadlockPosition): SokobanDeadlockReport => {
    if (
      position.crates.length === 0 ||
      position.crates.every(
        (crate) => board.squares[crate.y * board.width + crate.x] === 'goal'
      )
    )
      return { deadlocked: false, crates: [], kind: null };

    grid ??= buildDeadlockGrid(board);
    return classifyPosition(board, position, grid);
  };
}

function classifyPosition(
  board: DeadlockBoard,
  position: DeadlockPosition,
  grid: DeadlockGrid
): SokobanDeadlockReport {
  const crateIndices = position.crates.map(
    (crate) => crate.y * board.width + crate.x
  );
  const direct = classifyDirectDeadlocks(grid, position.crates, crateIndices);
  if (direct.length > 0) {
    return {
      deadlocked: true,
      crates: direct,
      kind: direct[0]?.kind ?? null,
    };
  }

  if (!canMatchCrates(crateIndices, grid.reachableGoals)) {
    const offGoal = position.crates
      .map((cell, crateIndex) => ({
        crateIndex,
        cell,
        kind: 'goal-conflict' as const,
      }))
      .filter((entry) => !grid.goal[entry.cell.y * board.width + entry.cell.x]);
    return { deadlocked: true, crates: offGoal, kind: 'goal-conflict' };
  }

  return { deadlocked: false, crates: [], kind: null };
}
