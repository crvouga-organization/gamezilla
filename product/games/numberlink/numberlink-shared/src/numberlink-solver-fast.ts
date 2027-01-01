import { cellOf, createGrid, type Grid } from './numberlink-solver-grid';
import type {
  Cell,
  NumberlinkDefinition,
  NumberlinkState,
} from './numberlink-types';

const UNKNOWN = 0;
const ON = 1;
const OFF = -1;
const NONE = -1;
const SHARED = -2;
const STEPS_PER_NODE = 16;
const TRAIL_LINK = 1;
const TRAIL_EDGE = 2;
const TRAIL_TINT = 3;

type Search = {
  readonly solutions: NumberlinkState[];
  nodes: number;
  exhausted: boolean;
};

type Solver = {
  readonly grid: Grid;
  readonly edge: Int8Array;
  readonly on: Int8Array;
  readonly unknown: Int8Array;
  readonly parent: Int32Array;
  readonly size: Int32Array;
  readonly color: Int32Array;
  readonly trailKind: number[];
  readonly trailA: number[];
  readonly trailB: number[];
  readonly trailC: number[];
  readonly queue: number[];
  readonly seen: Int32Array;
  readonly owner: Int32Array;
  readonly pending: number[];
  readonly maxNodes: number;
  readonly tidy: boolean;
  readonly search: Search;
  stamp: number;
};

type Frame = {
  readonly options: readonly number[];
  readonly depth: number;
  next: number;
};

function fastSolverFits(definition: NumberlinkDefinition): boolean {
  return (
    definition.coverage === 'all' &&
    !definition.bridges?.length &&
    !definition.portals?.length &&
    !definition.gates?.length &&
    !definition.locks?.length
  );
}

function createSolver(grid: Grid, maxNodes: number, tidy: boolean): Solver {
  const size = grid.target.length;
  const color = new Int32Array(size).fill(NONE);
  grid.endpoints.forEach(([a, b], pair) => {
    color[a] = pair;
    color[b] = pair;
  });
  return {
    grid,
    edge: new Int8Array(grid.from.length),
    on: new Int8Array(size),
    unknown: Int8Array.from(grid.incident, (list) => list.length),
    parent: Int32Array.from({ length: size }, (_, index) => index),
    size: new Int32Array(size).fill(1),
    color,
    trailKind: [],
    trailA: [],
    trailB: [],
    trailC: [],
    queue: [],
    seen: new Int32Array(size),
    owner: new Int32Array(size),
    pending: [],
    maxNodes,
    tidy,
    search: { solutions: [], nodes: 0, exhausted: false },
    stamp: 0,
  };
}

function find(solver: Solver, cell: number): number {
  let root = cell;
  for (
    let step = 0;
    step < solver.parent.length && solver.parent[root] !== root;
    step++
  )
    root = solver.parent[root] ?? root;
  return root;
}

function tintOf(solver: Solver, cell: number): number {
  return solver.color[find(solver, cell)] ?? NONE;
}

function other(solver: Solver, edge: number, cell: number): number {
  const a = solver.grid.from[edge] ?? 0;
  return a === cell ? (solver.grid.to[edge] ?? 0) : a;
}

function clash(solver: Solver, a: number, b: number): boolean {
  const tintA = tintOf(solver, a);
  const tintB = tintOf(solver, b);
  return tintA !== NONE && tintB !== NONE && tintA !== tintB;
}

function blockedEdge(solver: Solver, a: number, b: number): boolean {
  return find(solver, a) === find(solver, b) || clash(solver, a, b);
}

function pushTrail(solver: Solver, kind: number, a: number, b: number): void {
  solver.trailKind.push(kind);
  solver.trailA.push(a);
  solver.trailB.push(b);
  solver.trailC.push(0);
}

function link(solver: Solver, keep: number, child: number): void {
  const before = solver.color[keep] ?? NONE;
  solver.parent[child] = keep;
  solver.size[keep] = (solver.size[keep] ?? 0) + (solver.size[child] ?? 0);
  if (before === NONE) solver.color[keep] = solver.color[child] ?? NONE;
  pushTrail(solver, TRAIL_LINK, keep, child);
  solver.trailC[solver.trailC.length - 1] = before;
}

function merge(solver: Solver, a: number, b: number): boolean {
  if (blockedEdge(solver, a, b)) return false;
  const rootA = find(solver, a);
  const rootB = find(solver, b);
  const larger = (solver.size[rootA] ?? 0) >= (solver.size[rootB] ?? 0);
  link(solver, larger ? rootA : rootB, larger ? rootB : rootA);
  return true;
}

function countCell(solver: Solver, cell: number, value: number, step: number) {
  solver.unknown[cell] = (solver.unknown[cell] ?? 0) - step;
  if (value === ON) solver.on[cell] = (solver.on[cell] ?? 0) + step;
  if (step > 0) solver.queue.push(cell);
}

function count(solver: Solver, edge: number, value: number, step: number) {
  countCell(solver, solver.grid.from[edge] ?? 0, value, step);
  countCell(solver, solver.grid.to[edge] ?? 0, value, step);
}

function assign(solver: Solver, edge: number, value: number): boolean {
  const current = solver.edge[edge] ?? UNKNOWN;
  if (current !== UNKNOWN) return current === value;
  const a = solver.grid.from[edge] ?? 0;
  if (value === ON && !merge(solver, a, solver.grid.to[edge] ?? 0))
    return false;
  solver.edge[edge] = value;
  count(solver, edge, value, 1);
  pushTrail(solver, TRAIL_EDGE, edge, value);
  return value === OFF || queueEnds(solver, a);
}

function touchesItself(solver: Solver, at: number, root: number): boolean {
  if (!solver.tidy) return false;
  for (const edge of solver.grid.incident[at] ?? [])
    if (
      solver.edge[edge] !== ON &&
      find(solver, other(solver, edge, at)) === root
    )
      return true;
  return false;
}

function fragmentSteps(
  solver: Solver,
  at: number,
  mark: number,
  steps: number[]
): void {
  for (const edge of solver.grid.incident[at] ?? []) {
    const next = other(solver, edge, at);
    if (solver.edge[edge] !== ON || solver.seen[next] === mark) continue;
    solver.seen[next] = mark;
    steps.push(next);
  }
}

function queueEnds(solver: Solver, cell: number): boolean {
  const root = find(solver, cell);
  const mark = ++solver.stamp;
  const pending = solver.pending;
  pending.length = 0;
  pending.push(cell);
  solver.seen[cell] = mark;
  for (let visit = 0; visit < solver.grid.target.length; visit++) {
    const at = pending.pop();
    if (at === undefined) return true;
    if ((solver.on[at] ?? 0) < (solver.grid.target[at] ?? 0))
      solver.queue.push(at);
    if (touchesItself(solver, at, root)) return false;
    fragmentSteps(solver, at, mark, pending);
  }
  return pending.length === 0;
}

function dropBlocked(solver: Solver, cell: number): boolean {
  for (const edge of solver.grid.incident[cell] ?? []) {
    const blocked =
      solver.edge[edge] === UNKNOWN &&
      blockedEdge(solver, cell, other(solver, edge, cell));
    if (blocked && !assign(solver, edge, OFF)) return false;
  }
  return true;
}

function forced(solver: Solver, cell: number): number | null {
  const target = solver.grid.target[cell] ?? 0;
  const on = solver.on[cell] ?? 0;
  const unknown = solver.unknown[cell] ?? 0;
  if (on > target || on + unknown < target) return null;
  if (unknown === 0) return UNKNOWN;
  if (on === target) return OFF;
  return on + unknown === target ? ON : UNKNOWN;
}

function settleCell(solver: Solver, cell: number): boolean {
  if (!dropBlocked(solver, cell)) return false;
  const value = forced(solver, cell);
  if (value === null) return false;
  if (value === UNKNOWN) return true;
  return (solver.grid.incident[cell] ?? []).every(
    (edge) => solver.edge[edge] !== UNKNOWN || assign(solver, edge, value)
  );
}

function propagate(solver: Solver): boolean {
  const limit =
    (solver.grid.from.length + 1) * (solver.grid.target.length + 2) * 2;
  for (let step = 0; step < limit; step++) {
    const cell = solver.queue.pop();
    if (cell === undefined) return true;
    if (!settleCell(solver, cell)) {
      solver.queue.length = 0;
      return false;
    }
  }
  throw new Error('Numberlink propagation exceeded its bound');
}

type Walk = {
  readonly pair: number;
  readonly mark: number;
  readonly pending: number[];
};

function openSteps(solver: Solver, at: number, walk: Walk): void {
  for (const edge of solver.grid.incident[at] ?? []) {
    const next = other(solver, edge, at);
    if (solver.edge[edge] === OFF || solver.seen[next] === walk.mark) continue;
    const tint = tintOf(solver, next);
    if (tint !== NONE && tint !== walk.pair) continue;
    solver.seen[next] = walk.mark;
    walk.pending.push(next);
  }
}

function reachable(solver: Solver, pair: number, mark: number): boolean {
  const [start, goal] = solver.grid.endpoints[pair] ?? [0, 0];
  const pending = solver.pending;
  pending.length = 0;
  pending.push(start);
  const walk: Walk = { pair, mark, pending };
  solver.seen[start] = mark;
  for (let visit = 0; visit <= solver.grid.target.length; visit++) {
    const at = pending.pop();
    if (at === undefined) break;
    openSteps(solver, at, walk);
  }
  return solver.seen[goal] === mark;
}

function reach(solver: Solver): Int32Array | null {
  const size = solver.grid.target.length;
  const owner = solver.owner;
  owner.fill(NONE);
  for (let pair = 0; pair < solver.grid.endpoints.length; pair++) {
    const mark = ++solver.stamp;
    if (!reachable(solver, pair, mark)) return null;
    for (let cell = 0; cell < size; cell++)
      if (solver.seen[cell] === mark)
        owner[cell] = owner[cell] === NONE ? pair : SHARED;
  }
  return owner;
}

function tint(solver: Solver, cell: number, pair: number): void {
  const root = find(solver, cell);
  solver.color[root] = pair;
  pushTrail(solver, TRAIL_TINT, root, 0);
  solver.queue.push(cell);
  for (const edge of solver.grid.incident[cell] ?? [])
    solver.queue.push(other(solver, edge, cell));
}

function tintLoners(solver: Solver, owner: Int32Array): boolean | null {
  let tinted = false;
  for (let cell = 0; cell < owner.length; cell++) {
    if ((solver.grid.target[cell] ?? 0) === 0) continue;
    const pair = owner[cell] ?? NONE;
    if (pair === NONE) return null;
    if (pair < 0 || tintOf(solver, cell) !== NONE) continue;
    tint(solver, cell, pair);
    tinted = true;
  }
  return tinted;
}

function connected(solver: Solver): boolean {
  for (let round = 0; round <= solver.grid.target.length; round++) {
    const owner = reach(solver);
    const tinted = owner === null ? null : tintLoners(solver, owner);
    if (tinted === null) return false;
    if (!tinted) return true;
    if (!propagate(solver)) return false;
  }
  return true;
}

function undoTrailStep(solver: Solver, index: number): void {
  const kind = solver.trailKind[index] ?? 0;
  const a = solver.trailA[index] ?? 0;
  const b = solver.trailB[index] ?? 0;
  if (kind === TRAIL_LINK) {
    solver.parent[b] = b;
    solver.size[a] = (solver.size[a] ?? 0) - (solver.size[b] ?? 0);
    solver.color[a] = solver.trailC[index] ?? NONE;
  } else if (kind === TRAIL_EDGE) {
    solver.edge[a] = UNKNOWN;
    count(solver, a, b, -1);
  } else {
    solver.color[a] = NONE;
  }
}

function rewind(solver: Solver, depth: number): void {
  for (let index = solver.trailKind.length - 1; index >= depth; index--)
    undoTrailStep(solver, index);
  solver.trailKind.length = depth;
  solver.trailA.length = depth;
  solver.trailB.length = depth;
  solver.trailC.length = depth;
  solver.queue.length = 0;
}

function fails(solver: Solver, edge: number): boolean {
  const depth = solver.trailKind.length;
  const fine =
    assign(solver, edge, ON) && propagate(solver) && connected(solver);
  rewind(solver, depth);
  return !fine;
}

function probeCell(solver: Solver, cell: number): boolean | null {
  let changed = false;
  for (const edge of solver.grid.incident[cell] ?? []) {
    if (solver.edge[edge] !== UNKNOWN || !fails(solver, edge)) continue;
    if (!assign(solver, edge, OFF) || !propagate(solver)) return null;
    changed = true;
  }
  return changed;
}

function isOpenEnd(solver: Solver, cell: number): boolean {
  return (solver.on[cell] ?? 0) > 0 && (solver.unknown[cell] ?? 0) > 0;
}

function probeOnce(solver: Solver): boolean | null {
  let changed = false;
  for (let cell = 0; cell < solver.grid.target.length; cell++) {
    if (!isOpenEnd(solver, cell)) continue;
    const result = probeCell(solver, cell);
    if (result === null) return null;
    changed ||= result;
  }
  return changed;
}

function probe(solver: Solver): boolean {
  for (let round = 0; round <= solver.grid.from.length; round++) {
    const changed = probeOnce(solver);
    if (changed === null) return false;
    if (!changed) return true;
    if (!connected(solver)) return false;
  }
  return true;
}

function choose(solver: Solver): number {
  let best = NONE;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let cell = 0; cell < solver.grid.target.length; cell++) {
    const unknown = solver.unknown[cell] ?? 0;
    const score = unknown + (tintOf(solver, cell) === NONE ? 100 : 0);
    if (unknown > 0 && score < bestScore) {
      best = cell;
      bestScore = score;
    }
  }
  return best;
}

function nextOnPath(solver: Solver, at: number, previous: number): number {
  const edge = (solver.grid.incident[at] ?? []).find(
    (candidate) =>
      solver.edge[candidate] === ON && other(solver, candidate, at) !== previous
  );
  return edge === undefined ? NONE : other(solver, edge, at);
}

function pathCells(solver: Solver, pair: number): Cell[] {
  const { grid } = solver;
  const [start, goal] = grid.endpoints[pair] ?? [0, 0];
  const cells = [start];
  let previous = NONE;
  let at = start;
  for (let step = 0; step < grid.target.length && at !== goal; step++) {
    const next = nextOnPath(solver, at, previous);
    if (next === NONE) break;
    previous = at;
    at = next;
    cells.push(at);
  }
  return cells.map((cell) => cellOf(grid.definition, cell));
}

function record(solver: Solver): void {
  solver.search.solutions.push({
    paths: solver.grid.definition.pairs.map((pair, index) => ({
      pairId: pair.id,
      cells: pathCells(solver, index),
    })),
  });
}

function finished(solver: Solver): boolean {
  return solver.search.exhausted || solver.search.solutions.length > 0;
}

function enter(solver: Solver): Frame | null {
  if (finished(solver)) return null;
  if (solver.search.nodes >= solver.maxNodes) {
    solver.search.exhausted = true;
    return null;
  }
  solver.search.nodes++;
  if (!connected(solver) || !probe(solver)) return null;
  const cell = choose(solver);
  if (cell === NONE) {
    record(solver);
    return null;
  }
  return {
    options: (solver.grid.incident[cell] ?? []).filter(
      (edge) => solver.edge[edge] === UNKNOWN
    ),
    depth: solver.trailKind.length,
    next: 0,
  };
}

function tryOption(solver: Solver, frame: Frame, index: number): boolean {
  for (let earlier = 0; earlier < index; earlier++)
    if (!assign(solver, frame.options[earlier] ?? 0, OFF)) return false;
  return assign(solver, frame.options[index] ?? 0, ON) && propagate(solver);
}

function explore(solver: Solver): void {
  const root = enter(solver);
  const stack = root === null ? [] : [root];
  const limit = STEPS_PER_NODE * (solver.maxNodes + 1);
  for (let step = 0; step < limit; step++) {
    const frame = stack.at(-1);
    if (frame === undefined) return;
    rewind(solver, frame.depth);
    if (finished(solver) || frame.next >= frame.options.length) {
      stack.pop();
      continue;
    }
    const child = tryOption(solver, frame, frame.next++) ? enter(solver) : null;
    if (child !== null) stack.push(child);
  }
  throw new Error('Numberlink search exceeded its step bound');
}

function keepStroke(solver: Solver, cells: readonly Cell[]): boolean {
  const { grid } = solver;
  let previous: number | undefined;
  for (const cell of cells) {
    const at = cell.y * grid.definition.width + cell.x;
    if (previous !== undefined) {
      const edge = grid.incident[at]?.find(
        (candidate) => other(solver, candidate, at) === previous
      );
      if (edge === undefined || !assign(solver, edge, ON)) return false;
    }
    previous = at;
  }
  return true;
}

function run(
  grid: Grid,
  maxNodes: number,
  tidy: boolean,
  drawing?: NumberlinkState
): Search {
  const solver = createSolver(grid, maxNodes, tidy);
  if (drawing?.paths.some((path) => !keepStroke(solver, path.cells)))
    return solver.search;
  for (let cell = 0; cell < grid.target.length; cell++) solver.queue.push(cell);
  if (propagate(solver)) explore(solver);
  return solver.search;
}

export function findNumberlinkSolution(
  definition: NumberlinkDefinition,
  maxNodes: number,
  drawing?: NumberlinkState
): NumberlinkState | null {
  if (!fastSolverFits(definition)) return null;
  const grid = createGrid(definition);
  const tidy = run(grid, maxNodes, true, drawing).solutions[0];
  return tidy ?? run(grid, maxNodes, false, drawing).solutions[0] ?? null;
}
