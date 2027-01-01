import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  addCrateState,
  type CrateMove,
  type CrateStates,
  crateAt,
  cratesOf,
  createCrateStates,
  factOf,
  findCrateState,
  placeCrates,
  setFact,
} from '@product/sokoban-mechanics-shared/crate-states';
import { cellAt } from '@product/sokoban-mechanics-shared/packed-cells';
import { canMatchCrates } from '@product/sokoban-mechanics-shared/sokoban-deadlock';
import {
  type CrateGrid,
  type CrateWalk,
  crateGridOf,
  createCrateWalk,
  DIRECTION_INDEXES,
  freezesCrate,
  goalsWithinReach,
  nearestGoalDistances,
  OPPOSITE_INDEX,
  stepsTo,
  UNREACHABLE,
  walkFrom,
} from '@product/sokoban-mechanics-shared/sokoban-grid';
import { encodeSokobanAction } from './sokoban-position';
import { SOKOBAN_DIRECTIONS, type SokobanBoard } from './sokoban-types';

export type SokobanPushSolverOptions = {
  readonly maxExpansions: number;
  readonly weight?: number;
};

export type SokobanPushSolution =
  | {
      readonly status: 'solved';

      readonly moves: string;
      readonly pushes: number;
    }
  | { readonly status: 'unsolved' };

const WORKER = 0;
const PARENT = 1;
const PUSH = 2;
const PUSHES = 3;
const REMAINING = 4;

const HEAP_LEVELS = 32;

type Frontier = {
  costs: Float64Array;
  rows: Int32Array;
  size: number;
};

type PushSearch = {
  readonly grid: CrateGrid;
  readonly states: CrateStates;
  readonly before: CrateWalk;
  readonly after: CrateWalk;
  readonly distance: Int32Array;
  readonly reachableGoals: readonly (readonly number[])[];
  readonly frontier: Frontier;
  readonly weight: number;
  readonly revisit: 'first-path' | 'fewer-pushes';
};

function costAt(frontier: Frontier, at: number): number {
  return present(frontier.costs[at], 'cost of a waiting position');
}

function goesFirst(
  frontier: Frontier,
  at: number,
  cost: number,
  row: number
): boolean {
  const other = costAt(frontier, at);
  return other !== cost ? other < cost : cellAt(frontier.rows, at) < row;
}

function moveEntry(frontier: Frontier, from: number, to: number): void {
  frontier.costs[to] = costAt(frontier, from);
  frontier.rows[to] = cellAt(frontier.rows, from);
}

function growFrontier(frontier: Frontier): void {
  if (frontier.size < frontier.rows.length) return;
  const costs = new Float64Array(frontier.size * 2);
  const rows = new Int32Array(frontier.size * 2);
  costs.set(frontier.costs);
  rows.set(frontier.rows);
  frontier.costs = costs;
  frontier.rows = rows;
}

function pushFrontier(frontier: Frontier, row: number, cost: number): void {
  growFrontier(frontier);
  let at = frontier.size;
  frontier.size += 1;
  for (let level = 0; level < HEAP_LEVELS && at > 0; level += 1) {
    const up = (at - 1) >> 1;
    if (goesFirst(frontier, up, cost, row)) break;
    moveEntry(frontier, up, at);
    at = up;
  }
  frontier.costs[at] = cost;
  frontier.rows[at] = row;
}

function firstChild(frontier: Frontier, at: number): number {
  const left = at * 2 + 1;
  const right = left + 1;
  return right < frontier.size &&
    !goesFirst(
      frontier,
      left,
      costAt(frontier, right),
      cellAt(frontier.rows, right)
    )
    ? right
    : left;
}

function popFrontier(frontier: Frontier): number | undefined {
  assert.ok(frontier.size > 0, 'an empty frontier has nothing to expand');
  const top = frontier.rows[0];
  frontier.size -= 1;
  const cost = costAt(frontier, frontier.size);
  const row = cellAt(frontier.rows, frontier.size);
  let at = 0;
  for (let level = 0; level < HEAP_LEVELS; level += 1) {
    const child = firstChild(frontier, at);
    if (child >= frontier.size || !goesFirst(frontier, child, cost, row)) break;
    moveEntry(frontier, child, at);
    at = child;
  }
  frontier.costs[at] = cost;
  frontier.rows[at] = row;
  return top;
}

function startSearch(
  board: SokobanBoard,
  weight: number,
  revisit: PushSearch['revisit']
): PushSearch | null {
  if (board.worker === null) return null;
  const grid = crateGridOf(board);
  const distance = nearestGoalDistances(grid);
  const reachableGoals = goalsWithinReach(grid);
  const crates = board.crates.map((crate) => crate.y * board.width + crate.x);
  if (!canMatchCrates(crates, reachableGoals)) return null;
  const worker = board.worker.y * board.width + board.worker.x;
  const after = createCrateWalk(grid);
  const crated = grid.walkable.map((_, square) =>
    crates.includes(square) ? 1 : 0
  );
  const remaining = crates.reduce(
    (total, crate) => total + cellAt(distance, crate),
    0
  );
  const frontier: Frontier = {
    costs: new Float64Array(1024),
    rows: new Int32Array(1024),
    size: 0,
  };
  pushFrontier(frontier, 0, remaining);
  return {
    grid,
    states: createCrateStates({
      grid,
      crates,
      mark: walkFrom(after, grid, crated, worker),
      facts: [worker, -1, -1, 0, remaining],
    }),
    before: createCrateWalk(grid),
    after,
    distance,
    reachableGoals,
    frontier,
    weight,
    revisit,
  };
}

function sameGoals(search: PushSearch, move: CrateMove): boolean {
  const { grid } = search;
  return grid.goalDistances.every(
    (distances) =>
      (distances[move.from] === UNREACHABLE) ===
      (distances[move.to] === UNREACHABLE)
  );
}

function everyCrateHome(search: PushSearch, row: number): boolean {
  const { states, grid } = search;
  for (let index = 0; index < states.crateCount; index += 1)
    if (grid.goal[crateAt(states, row, index)] !== 1) return false;
  return true;
}

function keepPush(
  search: PushSearch,
  move: CrateMove,
  direction: number
): void {
  const { grid, states, distance } = search;
  const mark = walkFrom(search.after, grid, states.occupied, move.from);
  const pushes = factOf(states, move.parent, PUSHES) + 1;
  const known = findCrateState(states, move, mark);
  if (
    known !== -1 &&
    (search.revisit === 'first-path' || factOf(states, known, PUSHES) <= pushes)
  )
    return;
  const row = known === -1 ? addCrateState(states, move, mark) : known;
  const remaining =
    factOf(states, move.parent, REMAINING) -
    cellAt(distance, move.from) +
    cellAt(distance, move.to);
  setFact(states, row, WORKER, move.from);
  setFact(states, row, PARENT, move.parent);
  setFact(states, row, PUSH, move.from * 4 + direction);
  setFact(states, row, PUSHES, pushes);
  setFact(states, row, REMAINING, remaining);
  if (
    sameGoals(search, move) ||
    canMatchCrates(cratesOf(states, row), search.reachableGoals)
  )
    pushFrontier(search.frontier, row, pushes + search.weight * remaining);
}

function pushTarget(
  search: PushSearch,
  crate: number,
  direction: 0 | 1 | 2 | 3
): number {
  const { grid, states, distance } = search;
  const target = cellAt(grid.openings, crate * 4 + direction);
  if (target === grid.size || states.occupied[target] === 1) return -1;
  if (distance[target] === UNREACHABLE) return -1;
  const standing = cellAt(
    grid.neighbours,
    crate * 4 + OPPOSITE_INDEX[direction]
  );
  return stepsTo(search.before, standing) < 0 ? -1 : target;
}

function expandPushes(search: PushSearch, parent: number): void {
  const { grid, states } = search;
  const { occupied } = states;
  placeCrates(states, parent);
  walkFrom(search.before, grid, occupied, factOf(states, parent, WORKER));
  for (let index = 0; index < states.crateCount; index += 1) {
    const from = crateAt(states, parent, index);
    for (const direction of DIRECTION_INDEXES) {
      const to = pushTarget(search, from, direction);
      if (to < 0) continue;
      occupied[from] = 0;
      occupied[to] = 1;
      if (!freezesCrate(grid, occupied, to))
        keepPush(search, { parent, index, from, to }, direction);
      occupied[to] = 0;
      occupied[from] = 1;
    }
  }
}

function letterOf(direction: number): string {
  return encodeSokobanAction(
    present(SOKOBAN_DIRECTIONS[direction], 'SOKOBAN_DIRECTIONS[direction]')
  );
}

function stepsWalked(search: PushSearch, from: number, to: number): Int32Array {
  const { grid, states } = search;
  const arrivedBy = new Int32Array(grid.walkable.length + 1).fill(-1);
  arrivedBy[from] = from * 4;
  arrivedBy[grid.size] = grid.size * 4;
  const queue = [from];
  for (let head = 0; head < queue.length && arrivedBy[to] === -1; head += 1)
    for (const direction of DIRECTION_INDEXES) {
      const step = present(queue[head], 'queue[head]') * 4 + direction;
      const next = cellAt(grid.openings, step);
      if (states.occupied[next] === 1 || arrivedBy[next] !== -1) continue;
      arrivedBy[next] = step;
      queue.push(next);
    }
  return arrivedBy;
}

function walkLetters(search: PushSearch, from: number, to: number): string {
  const arrivedBy = stepsWalked(search, from, to);
  const letters: string[] = [];
  let at = to;
  for (let link = 0; link < arrivedBy.length && at !== from; link += 1) {
    const step = present(arrivedBy[at], 'the step that arrived here');
    letters.push(letterOf(step & 3));
    at = step >> 2;
  }
  return letters.reverse().join('');
}

function pushesTo(search: PushSearch, solved: number): readonly number[] {
  const { states } = search;
  const pushes: number[] = [];
  let row = solved;
  for (let left = states.count; left > 0 && row > 0; left -= 1) {
    pushes.push(factOf(states, row, PUSH));
    row = factOf(states, row, PARENT);
  }
  return pushes.reverse();
}

function movesTo(search: PushSearch, pushed: readonly number[]): string {
  const { grid, states } = search;
  placeCrates(states, 0);
  let worker = factOf(states, 0, WORKER);
  const moves = pushed.map((push) => {
    const crate = push >> 2;
    const direction = present(DIRECTION_INDEXES[push & 3], 'push direction');
    const standing = cellAt(
      grid.neighbours,
      crate * 4 + OPPOSITE_INDEX[direction]
    );
    const letters = walkLetters(search, worker, standing);
    states.occupied[crate] = 0;
    states.occupied[cellAt(grid.neighbours, push)] = 1;
    worker = crate;
    return `${letters}${letterOf(direction)}`;
  });
  return moves.join('');
}

export function solveSokobanByPushes(
  board: SokobanBoard,
  options: SokobanPushSolverOptions
): SokobanPushSolution {
  return solve(
    startSearch(board, options.weight ?? 1, 'fewer-pushes'),
    options.maxExpansions
  );
}

export function solveBoxobanCatalogV1(
  board: SokobanBoard,
  maxExpansions: number
): SokobanPushSolution {
  return solve(startSearch(board, 1, 'first-path'), maxExpansions);
}

function solve(
  search: PushSearch | null,
  maxExpansions: number
): SokobanPushSolution {
  if (search === null) return { status: 'unsolved' };
  const { frontier } = search;
  for (
    let expanded = 0;
    frontier.size > 0 && expanded < maxExpansions;
    expanded += 1
  ) {
    const row = present(popFrontier(frontier), 'popFrontier(frontier)');
    if (everyCrateHome(search, row)) {
      const pushed = pushesTo(search, row);
      return {
        status: 'solved',
        moves: movesTo(search, pushed),
        pushes: pushed.length,
      };
    }
    expandPushes(search, row);
  }
  return { status: 'unsolved' };
}
