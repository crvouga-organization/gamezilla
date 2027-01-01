import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { type CrateGrid, crateGridOf, goalsWithinReach } from './sokoban-grid';

export type DeadlockCell = { readonly x: number; readonly y: number };
export type DeadlockSquare = 'wall' | 'floor' | 'goal' | 'outside';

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

type SokobanDeadlockedCrate = {
  readonly crateIndex: number;
  readonly cell: DeadlockCell;
  readonly kind: SokobanDeadlockKind;
};

export type SokobanDeadlockReport = {
  readonly deadlocked: boolean;
  readonly crates: readonly SokobanDeadlockedCrate[];
  readonly kind: SokobanDeadlockKind | null;
};

const VERTICAL = [0, 1] as const;
const HORIZONTAL = [2, 3] as const;

type DeadlockGrid = CrateGrid & {
  readonly width: number;
  readonly dead: readonly boolean[];
  readonly reachableGoals: readonly (readonly number[])[];
};

function buildDeadlockGrid(board: DeadlockBoard): DeadlockGrid {
  const grid = crateGridOf(board);
  const reachableGoals = goalsWithinReach(grid);
  return {
    ...grid,
    width: board.width,
    reachableGoals,
    dead: reachableGoals.map(
      (goals, square) => grid.walkable[square] === 1 && goals.length === 0
    ),
  };
}

function neighbour(
  grid: DeadlockGrid,
  square: number,
  direction: number
): number {
  assert.positiveInteger(
    grid.width,
    'sokoban deadlock grid width must be a positive integer'
  );
  return grid.neighbours[square * 4 + direction] ?? -1;
}

function isSolid(grid: DeadlockGrid, index: number): boolean {
  return index < 0 || grid.walkable[index] !== 1;
}

function isCornerSquare(grid: DeadlockGrid, index: number): boolean {
  return [VERTICAL, HORIZONTAL].every((axis) =>
    axis.some((direction) => isSolid(grid, neighbour(grid, index, direction)))
  );
}

function isAxisBlocked(
  grid: DeadlockGrid,
  frozen: ReadonlySet<number>,
  at: number,
  axis: readonly [number, number]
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
      const horiz = isAxisBlocked(grid, frozen, at, HORIZONTAL);
      const vert = isAxisBlocked(grid, frozen, at, VERTICAL);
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

function matchOrFindContestedGoals(
  state: MatchingState,
  startCrate: number
): ReadonlySet<number> | null {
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
      return null;
    }
    if (stack.length > state.crates.length) break;
    stack.push({ crate: owner, nextGoalIndex: 0 });
  }
  assert.equals(
    stack.length,
    0,
    'a goal conflict requires an exhaustive search'
  );
  return seenGoals;
}

function matchCrates(
  crates: readonly number[],
  reachableGoals: readonly (readonly number[])[],
  conflicts?: Set<number>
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
    const contestedGoals = matchOrFindContestedGoals(state, i);
    if (contestedGoals === null) continue;
    if (!conflicts) return false;
    conflicts.add(i);
    for (const goal of contestedGoals)
      conflicts.add(
        present(
          state.crateByGoal.get(goal),
          'a contested goal must already be matched'
        )
      );
  }
  return conflicts === undefined || conflicts.size === 0;
}

export function canMatchCrates(
  crates: readonly number[],
  reachableGoals: readonly (readonly number[])[]
): boolean {
  return matchCrates(crates, reachableGoals);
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

  const conflicts = new Set<number>();
  if (!matchCrates(crateIndices, grid.reachableGoals, conflicts)) {
    const offGoal = position.crates
      .map((cell, crateIndex) => ({
        crateIndex,
        cell,
        kind: 'goal-conflict' as const,
      }))
      .filter(
        ({ crateIndex, cell }) =>
          conflicts.has(crateIndex) && !grid.goal[cell.y * board.width + cell.x]
      );
    return { deadlocked: true, crates: offGoal, kind: 'goal-conflict' };
  }

  return { deadlocked: false, crates: [], kind: null };
}
