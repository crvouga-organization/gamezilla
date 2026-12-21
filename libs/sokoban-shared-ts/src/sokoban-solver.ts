import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import parMovesData from './catalog/par-moves.json';
import {
  applySokobanMove,
  encodeSokobanAction,
  initialSokobanPosition,
  sokobanComplete,
} from './sokoban-position';
import {
  compareCells,
  isStandable,
  SOKOBAN_DIRECTIONS,
  type SokobanBoard,
  type SokobanDirection,
  type SokobanIssue,
  type SokobanPosition,
  squareAt,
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

const INF = 1_000_000_000;
const MAX_BITMASK_CRATES = 10;

const DELTAS: Readonly<Record<SokobanDirection, readonly [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

const OPPOSITE: Readonly<Record<SokobanDirection, SokobanDirection>> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

type MoveGrid = {
  readonly width: number;
  readonly height: number;
  readonly walkable: readonly boolean[];
  readonly goal: readonly boolean[];
  readonly goalDists: readonly Int32Array[];
  readonly dead: readonly boolean[];
};

type MoveNode = {
  readonly worker: number;
  readonly crates: readonly number[];
  readonly g: number;
};

type MoveSearch = {
  readonly grid: MoveGrid;
  readonly dp: Int32Array | null;
  readonly walkDist: Int32Array;
  readonly bestG: Map<string, number>;
  readonly buckets: Map<number, MoveNode[]>;
  maxF: number;
};

function neighbour(
  grid: Pick<MoveGrid, 'width' | 'height'>,
  index: number,
  direction: SokobanDirection
): number {
  assert.positiveInteger(grid.width, 'sokoban grid width must be positive');
  const [dx, dy] = DELTAS[direction];
  const x = (index % grid.width) + dx;
  const y = Math.floor(index / grid.width) + dy;
  return x < 0 || y < 0 || x >= grid.width || y >= grid.height
    ? -1
    : y * grid.width + x;
}

function pushDistancesTo(
  grid: Pick<MoveGrid, 'width' | 'height' | 'walkable'>,
  goalIndex: number
): Int32Array {
  const dist = new Int32Array(grid.width * grid.height).fill(INF);
  dist[goalIndex] = 0;
  const queue = [goalIndex];
  for (let head = 0; head < queue.length; head += 1) {
    const at = present(queue[head], 'queue[head]');
    const nextDist = present(dist[at], 'dist[at]') + 1;
    for (const direction of SOKOBAN_DIRECTIONS) {
      const opp = OPPOSITE[direction];
      const before = neighbour(grid, at, opp);
      const stand = before < 0 ? -1 : neighbour(grid, before, opp);
      if (
        before < 0 ||
        stand < 0 ||
        !grid.walkable[before] ||
        !grid.walkable[stand] ||
        dist[before] !== INF
      )
        continue;
      dist[before] = nextDist;
      queue.push(before);
    }
  }
  return dist;
}

function buildMoveGrid(board: SokobanBoard): MoveGrid {
  assert.positiveInteger(board.width, 'sokoban board width must be positive');
  const walkable: boolean[] = [];
  for (let index = 0; index < board.squares.length; index += 1) {
    walkable.push(
      isStandable(
        squareAt(board, {
          x: index % board.width,
          y: Math.floor(index / board.width),
        })
      )
    );
  }
  const goal = board.squares.map((square) => square === 'goal');
  const goals = goal.flatMap((isGoal, index) => (isGoal ? [index] : []));
  const shape = { width: board.width, height: board.height, walkable };
  const goalDists = goals.map((goalIndex) => pushDistancesTo(shape, goalIndex));
  const dead = walkable.map((_, index) =>
    goalDists.every((dist) => (dist[index] ?? INF) >= INF)
  );
  return { ...shape, goal, goalDists, dead };
}

function frozenSquare(
  grid: MoveGrid,
  crates: ReadonlySet<number>,
  at: number
): boolean {
  const solid = (index: number): boolean =>
    index < 0 || !grid.walkable[index] || crates.has(index);
  for (const vertical of ['up', 'down'] as const) {
    for (const horizontal of ['left', 'right'] as const) {
      const side = neighbour(grid, at, horizontal);
      const above = neighbour(grid, at, vertical);
      const corner =
        side < 0 || above < 0 ? -1 : neighbour(grid, side, vertical);
      if (!solid(side) || !solid(above) || !solid(corner)) continue;
      const block = [at, side, above, corner].filter((index) => index >= 0);
      if (block.some((index) => crates.has(index) && !grid.goal[index]))
        return true;
    }
  }
  return false;
}

function bitCount(value: number): number {
  let count = 0;
  for (let bit = 0; bit < MAX_BITMASK_CRATES; bit += 1) {
    if ((value & (1 << bit)) !== 0) count += 1;
  }
  return count;
}

function bitmaskMatching(
  crates: readonly number[],
  goalDists: readonly Int32Array[],
  dp: Int32Array
): number {
  const count = goalDists.length;
  const full = (1 << count) - 1;
  dp.fill(INF);
  dp[0] = 0;
  for (let mask = 0; mask < full; mask += 1) {
    const current = present(dp[mask], 'dp[mask]');
    if (current >= INF) continue;
    const crate = present(crates[bitCount(mask)], 'crates[index]');
    for (let goalIndex = 0; goalIndex < count; goalIndex += 1) {
      if ((mask & (1 << goalIndex)) !== 0) continue;
      const d = present(goalDists[goalIndex], 'goalDists[goalIndex]')[crate];
      if (d === undefined || d >= INF) continue;
      const nextMask = mask | (1 << goalIndex);
      const candidate = current + d;
      if (candidate < present(dp[nextMask], 'dp[nextMask]'))
        dp[nextMask] = candidate;
    }
  }
  return present(dp[full], 'dp[full]');
}

function lowerBound(
  crates: readonly number[],
  goalDists: readonly Int32Array[],
  dp: Int32Array | null
): number {
  if (dp !== null) return bitmaskMatching(crates, goalDists, dp);
  let total = 0;
  for (const crate of crates) {
    let best = INF;
    for (const dist of goalDists) {
      const value = dist[crate] ?? INF;
      if (value < best) best = value;
    }
    if (best >= INF) return INF;
    total += best;
  }
  return total;
}

function computeWalkDistances(
  grid: MoveGrid,
  crates: ReadonlySet<number>,
  worker: number,
  walkDist: Int32Array
): void {
  walkDist.fill(-1);
  walkDist[worker] = 0;
  const queue = [worker];
  for (let head = 0; head < queue.length; head += 1) {
    const at = present(queue[head], 'queue[head]');
    const nextDist = present(walkDist[at], 'walkDist[at]') + 1;
    for (const direction of SOKOBAN_DIRECTIONS) {
      const next = neighbour(grid, at, direction);
      if (
        next >= 0 &&
        grid.walkable[next] &&
        !crates.has(next) &&
        walkDist[next] === -1
      ) {
        walkDist[next] = nextDist;
        queue.push(next);
      }
    }
  }
}

function moveKey(worker: number, crates: readonly number[]): string {
  return `${worker}|${crates.join(',')}`;
}

function enqueue(search: MoveSearch, f: number, node: MoveNode): void {
  const bucket = search.buckets.get(f);
  if (bucket !== undefined) bucket.push(node);
  else search.buckets.set(f, [node]);
  if (f > search.maxF) search.maxF = f;
}

function pushTarget(
  search: MoveSearch,
  crateSet: ReadonlySet<number>,
  crate: number,
  direction: SokobanDirection
): { readonly walk: number; readonly target: number } | null {
  const stand = neighbour(search.grid, crate, OPPOSITE[direction]);
  const target = neighbour(search.grid, crate, direction);
  const walk = stand < 0 ? -1 : (search.walkDist[stand] ?? -1);
  if (
    walk < 0 ||
    target < 0 ||
    !search.grid.walkable[target] ||
    crateSet.has(target) ||
    search.grid.dead[target]
  )
    return null;
  return { walk, target };
}

type PushStep = {
  readonly node: MoveNode;
  readonly crateSet: ReadonlySet<number>;
  readonly crateIndex: number;
  readonly direction: SokobanDirection;
};

function tryPush(search: MoveSearch, step: PushStep): void {
  const { node, crateSet, crateIndex, direction } = step;
  const crate = present(node.crates[crateIndex], 'node.crates[crateIndex]');
  const move = pushTarget(search, crateSet, crate, direction);
  if (move === null) return;
  const nextCrates = node.crates.slice();
  nextCrates[crateIndex] = move.target;
  nextCrates.sort((a, b) => a - b);
  if (frozenSquare(search.grid, new Set(nextCrates), move.target)) return;
  const h = lowerBound(nextCrates, search.grid.goalDists, search.dp);
  if (h >= INF) return;
  const nextG = node.g + move.walk + 1;
  const key = moveKey(crate, nextCrates);
  const previous = search.bestG.get(key);
  if (previous !== undefined && previous <= nextG) return;
  search.bestG.set(key, nextG);
  enqueue(search, nextG + h, { worker: crate, crates: nextCrates, g: nextG });
}

function popNext(
  search: MoveSearch,
  cursor: { f: number }
): MoveNode | undefined {
  for (let f = cursor.f; f <= search.maxF; f += 1) {
    cursor.f = f;
    const bucket = search.buckets.get(f);
    if (bucket !== undefined && bucket.length > 0) return bucket.pop();
    if (bucket !== undefined) search.buckets.delete(f);
  }
  return undefined;
}

function createMoveSearch(
  board: SokobanBoard
): { readonly search: MoveSearch; readonly h0: number } | null {
  if (board.worker === null) return null;
  const grid = buildMoveGrid(board);
  if (board.crates.length !== grid.goalDists.length) return null;
  const crates = board.crates
    .map((crate) => crate.y * grid.width + crate.x)
    .sort((a, b) => a - b);
  const dp =
    grid.goalDists.length <= MAX_BITMASK_CRATES
      ? new Int32Array(1 << grid.goalDists.length)
      : null;
  const h0 = lowerBound(crates, grid.goalDists, dp);
  if (h0 >= INF) return null;
  const worker = board.worker.y * grid.width + board.worker.x;
  const search: MoveSearch = {
    grid,
    dp,
    walkDist: new Int32Array(grid.width * grid.height),
    bestG: new Map([[moveKey(worker, crates), 0]]),
    buckets: new Map(),
    maxF: h0,
  };
  enqueue(search, h0, { worker, crates, g: 0 });
  return { search, h0 };
}

function expandMoveNode(search: MoveSearch, node: MoveNode): void {
  const crateSet = new Set(node.crates);
  computeWalkDistances(search.grid, crateSet, node.worker, search.walkDist);
  for (let index = 0; index < node.crates.length; index += 1) {
    for (const direction of SOKOBAN_DIRECTIONS)
      tryPush(search, { node, crateSet, crateIndex: index, direction });
  }
}

export function solveSokobanOptimalMoves(
  board: SokobanBoard,
  options: SokobanMoveSolverOptions
): number | null {
  if (options.maxExpansions < 1) return null;
  const initial = createMoveSearch(board);
  if (initial === null) return null;
  const { search, h0 } = initial;
  const cursor = { f: h0 };
  const maxSteps = options.maxExpansions * 8;
  let expanded = 0;
  for (let step = 0; step < maxSteps; step += 1) {
    if (expanded >= options.maxExpansions) return null;
    const node = popNext(search, cursor);
    if (node === undefined) return null;
    const best = search.bestG.get(moveKey(node.worker, node.crates));
    if (best !== undefined && best < node.g) continue;
    if (node.crates.every((at) => search.grid.goal[at])) return node.g;
    expanded += 1;
    expandMoveNode(search, node);
  }
  return null;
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

const SHIPPED_PAR_MOVES: Readonly<Record<string, number>> = parMovesData;

export function shippedSokobanParMoves(definition: string): number | null {
  return SHIPPED_PAR_MOVES[sokobanDefinitionKey(definition)] ?? null;
}
