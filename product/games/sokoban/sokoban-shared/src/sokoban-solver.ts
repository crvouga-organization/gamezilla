import {
  addCrateState,
  type CrateMove,
  type CrateStates,
  crateAt,
  createCrateStates,
  factOf,
  findCrateState,
  markOf,
  placeCrates,
  setFact,
  sortMovedCrate,
} from '@product/sokoban-mechanics-shared/crate-states';
import { cellAt } from '@product/sokoban-mechanics-shared/packed-cells';
import {
  type CrateGrid,
  type CrateWalk,
  crateGridOf,
  createCrateWalk,
  DIRECTION_INDEXES,
  freezesCrate,
  nearestGoalDistances,
  OPPOSITE_INDEX,
  stepsTo,
  UNREACHABLE,
  walkFrom,
} from '@product/sokoban-mechanics-shared/sokoban-grid';
import parMovesData from './catalog/par-moves.json';
import {
  applySokobanMove,
  encodeSokobanAction,
  initialSokobanPosition,
  sokobanComplete,
} from './sokoban-position';
import {
  compareCells,
  SOKOBAN_DIRECTIONS,
  type SokobanBoard,
  type SokobanIssue,
  type SokobanPosition,
} from './sokoban-types';

export type SokobanSolution =
  | { readonly status: 'solved'; readonly actions: readonly string[] }
  | { readonly status: 'unsolvable' }
  | { readonly status: 'inconclusive' }
  | { readonly status: 'invalid'; readonly issues: readonly SokobanIssue[] };

export type SokobanSolverOptions = {
  readonly maxStates: number;
};

export type SokobanMoveSolverOptions = {
  readonly maxExpansions: number;
};

type Visit = { readonly parent: string | null; readonly action: string };

function positionKey(board: SokobanBoard, position: SokobanPosition): string {
  const crates = [...position.crates]
    .sort(compareCells)
    .map((crate) => crate.y * board.width + crate.x);
  return `${position.worker.y * board.width + position.worker.x}|${crates.join(',')}`;
}

function witness(visits: ReadonlyMap<string, Visit>, key: string): string[] {
  const actions: string[] = [];
  let at: string | null = key;
  for (let link = 0; at !== null && link < visits.size; link += 1) {
    const visit = visits.get(at);
    if (visit === undefined || visit.parent === null) break;
    actions.push(visit.action);
    at = visit.parent;
  }
  return actions.reverse();
}

type Entry = { readonly key: string; readonly position: SokobanPosition };

type Search = {
  readonly board: SokobanBoard;
  readonly visits: Map<string, Visit>;
  readonly queue: Entry[];
  readonly maxStates: number;
};

function expandEntry(
  search: Search,
  current: Entry
): SokobanSolution | undefined {
  const { board, visits, queue, maxStates } = search;
  for (const direction of SOKOBAN_DIRECTIONS) {
    const next = applySokobanMove(board, current.position, direction);
    if (!next.valid) continue;
    const key = positionKey(board, next.value);
    if (visits.has(key)) continue;
    visits.set(key, {
      parent: current.key,
      action: encodeSokobanAction(direction),
    });
    if (sokobanComplete(board, next.value))
      return { status: 'solved', actions: witness(visits, key) };
    if (visits.size > maxStates) return { status: 'inconclusive' };
    queue.push({ key, position: next.value });
  }
  return undefined;
}

export function solveSokoban(
  board: SokobanBoard,
  options: SokobanSolverOptions
): SokobanSolution {
  const start = initialSokobanPosition(board);
  if (!start.valid) return { status: 'invalid', issues: start.issues };
  if (sokobanComplete(board, start.value))
    return { status: 'solved', actions: [] };
  if (!(options.maxStates >= 1)) return { status: 'inconclusive' };
  const startKey = positionKey(board, start.value);
  const visits = new Map<string, Visit>([
    [startKey, { parent: null, action: '' }],
  ]);
  const queue: Entry[] = [{ key: startKey, position: start.value }];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (current === undefined) break;
    const outcome = expandEntry(
      { board, visits, queue, maxStates: options.maxStates },
      current
    );
    if (outcome !== undefined) return outcome;
  }
  return { status: 'unsolvable' };
}

const BEST = 0;
const REMAINING = 1;
const PUSHES = 2;
const MAX_EXACT_CRATES = 10;

const CRATES_PLACED = new Int32Array(1 << MAX_EXACT_CRATES).map((_, goals) =>
  Array.from({ length: MAX_EXACT_CRATES }, (_, goal) => goal).reduce(
    (count, goal) => count + ((goals >> goal) & 1),
    0
  )
);

type MoveSearch = {
  readonly grid: CrateGrid;
  readonly states: CrateStates;
  readonly walk: CrateWalk;
  readonly nearest: Int32Array;
  readonly pushesToGoals: Int32Array;
  readonly costs: Int32Array | null;
  readonly buckets: Map<number, number[]>;
  highest: number;
};

function pushesToGoalsBySquare(grid: CrateGrid): Int32Array {
  const goalCount = grid.goalDistances.length;
  const pushes = new Int32Array(grid.walkable.length * goalCount);
  for (const [goal, distances] of grid.goalDistances.entries())
    for (let square = 0; square < distances.length; square += 1)
      pushes[square * goalCount + goal] = cellAt(distances, square);
  return pushes;
}

function assignmentCost(
  search: Pick<MoveSearch, 'states' | 'pushesToGoals'>,
  row: number,
  costs: Int32Array
): number {
  const { states, pushesToGoals } = search;
  const goalCount = states.crateCount;
  const full = (1 << goalCount) - 1;
  costs.fill(UNREACHABLE);
  costs[0] = 0;
  for (let placed = 0; placed < full; placed += 1) {
    const cost = cellAt(costs, placed);
    const crate = crateAt(states, row, cellAt(CRATES_PLACED, placed));
    for (let goal = 0; goal < goalCount; goal += 1) {
      const next = placed | (1 << goal);
      const total = cost + cellAt(pushesToGoals, crate * goalCount + goal);
      if (total < cellAt(costs, next)) costs[next] = total;
    }
  }
  return cellAt(costs, full);
}

function remainingPushes(
  search: Pick<MoveSearch, 'states' | 'nearest' | 'pushesToGoals' | 'costs'>,
  row: number
): number {
  const { states, nearest, costs } = search;
  if (costs !== null) return assignmentCost(search, row, costs);
  let total = 0;
  for (let index = 0; index < states.crateCount; index += 1)
    total += cellAt(nearest, crateAt(states, row, index));
  return Math.min(total, UNREACHABLE);
}

function enqueue(search: MoveSearch, row: number, moves: number): void {
  const estimate = moves + factOf(search.states, row, REMAINING);
  const bucket = search.buckets.get(estimate);
  if (bucket === undefined) search.buckets.set(estimate, [moves, row]);
  else bucket.push(moves, row);
  if (estimate > search.highest) search.highest = estimate;
}

function dequeue(
  search: MoveSearch,
  cursor: { estimate: number }
): { readonly row: number; readonly moves: number } | null {
  for (
    let estimate = cursor.estimate;
    estimate <= search.highest;
    estimate += 1
  ) {
    cursor.estimate = estimate;
    const bucket = search.buckets.get(estimate);
    const row = bucket?.pop();
    const moves = bucket?.pop();
    if (row !== undefined && moves !== undefined) return { row, moves };
    search.buckets.delete(estimate);
  }
  return null;
}

function createMoveSearch(board: SokobanBoard): MoveSearch | null {
  if (board.worker === null) return null;
  const grid = crateGridOf(board);
  if (board.crates.length !== grid.goalDistances.length) return null;
  const crates = board.crates
    .map((crate) => crate.y * board.width + crate.x)
    .sort((a, b) => a - b);
  const states = createCrateStates({
    grid,
    crates,
    mark: board.worker.y * board.width + board.worker.x,
    facts: [0, 0, 0],
  });
  const search: MoveSearch = {
    grid,
    states,
    walk: createCrateWalk(grid),
    nearest: nearestGoalDistances(grid),
    pushesToGoals: pushesToGoalsBySquare(grid),
    costs:
      crates.length <= MAX_EXACT_CRATES
        ? new Int32Array(1 << crates.length)
        : null,
    buckets: new Map(),
    highest: 0,
  };
  const remaining = remainingPushes(search, 0);
  if (remaining >= UNREACHABLE) return null;
  setFact(states, 0, REMAINING, remaining);
  enqueue(search, 0, 0);
  return search;
}

function reachState(
  search: MoveSearch,
  move: CrateMove,
  moves: number,
  pushes: number
): void {
  const { states } = search;
  const known = findCrateState(states, move, move.from);
  if (known !== -1) {
    const best = factOf(states, known, BEST);
    if (best <= moves || factOf(states, known, REMAINING) >= UNREACHABLE)
      return;
    setFact(states, known, BEST, moves);
    setFact(states, known, PUSHES, pushes);
    enqueue(search, known, moves);
    return;
  }
  const row = addCrateState(states, move, move.from);
  sortMovedCrate(states, row, move.index);
  const remaining = remainingPushes(search, row);
  setFact(states, row, BEST, moves);
  setFact(states, row, REMAINING, remaining);
  setFact(states, row, PUSHES, pushes);
  if (remaining < UNREACHABLE) enqueue(search, row, moves);
}

function pushTarget(
  search: MoveSearch,
  crate: number,
  direction: number
): number {
  const { grid, states, nearest } = search;
  const target = cellAt(grid.openings, crate * 4 + direction);
  return target === grid.size ||
    states.occupied[target] === 1 ||
    nearest[target] === UNREACHABLE
    ? -1
    : target;
}

function expandMoves(search: MoveSearch, parent: number, moves: number): void {
  const { grid, states, walk } = search;
  const { occupied } = states;
  const pushes = factOf(states, parent, PUSHES) + 1;
  placeCrates(states, parent);
  walkFrom(walk, grid, occupied, markOf(states, parent));
  for (let index = 0; index < states.crateCount; index += 1) {
    const from = crateAt(states, parent, index);
    for (const direction of DIRECTION_INDEXES) {
      const behind = from * 4 + OPPOSITE_INDEX[direction];
      const steps = stepsTo(walk, cellAt(grid.neighbours, behind));
      const to = pushTarget(search, from, direction);
      if (steps < 0 || to < 0) continue;
      occupied[from] = 0;
      occupied[to] = 1;
      if (!freezesCrate(grid, occupied, to))
        reachState(
          search,
          { parent, index, from, to },
          moves + steps + 1,
          pushes
        );
      occupied[to] = 0;
      occupied[from] = 1;
    }
  }
}

function everyCrateHome(search: MoveSearch, row: number): boolean {
  const { states, grid } = search;
  for (let index = 0; index < states.crateCount; index += 1)
    if (grid.goal[crateAt(states, row, index)] !== 1) return false;
  return true;
}

export function solveSokobanOptimalMoveSummary(
  board: SokobanBoard,
  options: SokobanMoveSolverOptions
): { readonly moves: number; readonly pushes: number } | null {
  if (options.maxExpansions < 1) return null;
  const search = createMoveSearch(board);
  if (search === null) return null;
  const cursor = { estimate: search.highest };
  const maxSteps = options.maxExpansions * 8;
  let expanded = 0;
  for (let step = 0; step < maxSteps; step += 1) {
    if (expanded >= options.maxExpansions) return null;
    const next = dequeue(search, cursor);
    if (next === null) return null;
    if (factOf(search.states, next.row, BEST) < next.moves) continue;
    if (everyCrateHome(search, next.row))
      return {
        moves: next.moves,
        pushes: factOf(search.states, next.row, PUSHES),
      };
    expanded += 1;
    expandMoves(search, next.row, next.moves);
  }
  return null;
}

export function solveSokobanOptimalMoves(
  board: SokobanBoard,
  options: SokobanMoveSolverOptions
): number | null {
  return solveSokobanOptimalMoveSummary(board, options)?.moves ?? null;
}

function fnv1a(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export function sokobanDefinitionKey(definition: string): string {
  return `${fnv1a(definition, 0x811c9dc5).toString(36)}.${fnv1a(definition, 0x9e3779b9).toString(36)}`;
}

const SHIPPED_PAR_MOVES: ReadonlyMap<string, number> = new Map(
  Object.entries(parMovesData).flatMap(([moves, keys]) =>
    keys.split(' ').map((key): [string, number] => [key, Number(moves)])
  )
);

export function shippedSokobanParMoves(definition: string): number | null {
  return SHIPPED_PAR_MOVES.get(sokobanDefinitionKey(definition)) ?? null;
}
