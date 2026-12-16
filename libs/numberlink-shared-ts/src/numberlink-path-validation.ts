import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  allowsStep,
  forcedExit,
  hasCell,
  openEdge,
  track,
} from './numberlink-terrain';
import {
  type Cell,
  cellKey,
  type EndpointPair,
  inBounds,
  type NumberlinkDefinition,
  type NumberlinkIssue,
  type NumberlinkPath,
  type NumberlinkState,
  neighbors,
  sameCell,
} from './numberlink-types';

type PathContext = {
  readonly definition: NumberlinkDefinition;
  readonly pair: EndpointPair;
  readonly endpoints: ReadonlyMap<string, string>;
  readonly occupied: Set<string>;
};

export function pathIssues(
  path: NumberlinkPath,
  ctx: PathContext
): NumberlinkIssue[] {
  const first = path.cells[0];
  const issues: NumberlinkIssue[] = [];
  if (
    first === undefined ||
    !ctx.pair.endpoints.some((cell) => sameCell(cell, first))
  )
    issues.push({
      code: 'start_at_endpoint',
      message: 'Start a path at one of its matching endpoints.',
      pairId: path.pairId,
    });
  const visited = new Set<string>();
  for (const [index, cell] of path.cells.entries()) {
    const code = invalidCell(path, index, ctx);
    if (code !== null) issues.push({ ...code, cell, pairId: path.pairId });
    if (hasCell(ctx.definition.bridges, cell) && visited.has(cellKey(cell)))
      issues.push({
        code: 'path_collision',
        message: 'Use each bridge once per pair.',
        cell,
      });
    visited.add(cellKey(cell));
    ctx.occupied.add(track(ctx.definition, cell, path.cells[index - 1]));
    if (
      index === path.cells.length - 1 &&
      forcedExit(ctx.definition, path.cells[index - 1], cell)
    )
      issues.push({
        code: 'missing_exit',
        message: 'Continue at the paired portal.',
        cell,
      });
  }
  return issues;
}

function invalidCell(
  path: NumberlinkPath,
  index: number,
  ctx: PathContext
): NumberlinkIssue | null {
  const cell = present(path.cells[index], 'path.cells[index]');
  if (!inBounds(ctx.definition, cell) || hasCell(ctx.definition.holes, cell))
    return { code: 'path_outside', message: 'Keep the path inside the board.' };
  if (ctx.occupied.has(track(ctx.definition, cell, path.cells[index - 1])))
    return {
      code: 'path_collision',
      message: 'A path cannot revisit a cell or share one with another path.',
    };
  const previous = path.cells[index - 1];
  if (
    previous !== undefined &&
    !allowsStep(ctx.definition, path.cells[index - 2], previous, cell)
  )
    return {
      code: 'path_gap',
      message:
        'Follow open edges, cross bridges straight and use paired portals.',
    };
  return endpointIssue(ctx.endpoints.get(cellKey(cell)), path, index);
}
function endpointIssue(
  endpoint: string | undefined,
  path: NumberlinkPath,
  index: number
): NumberlinkIssue | null {
  if (endpoint !== undefined && endpoint !== path.pairId)
    return {
      code: 'other_endpoint',
      message: 'This endpoint belongs to another pair.',
    };
  if (endpoint !== undefined && index > 0 && index !== path.cells.length - 1)
    return {
      code: 'past_endpoint',
      message: 'A path stops when it reaches its matching endpoint.',
    };
  return null;
}

export function endpointOwners(
  definition: NumberlinkDefinition
): Map<string, string> {
  return new Map(
    definition.pairs.flatMap((pair) =>
      pair.endpoints.map((cell) => [cellKey(cell), pair.id] as const)
    )
  );
}

export type NumberlinkTopologyReport = {
  readonly deadEndCells: readonly number[];
  readonly unreachableCells: readonly number[];
  readonly blockedPairIds: readonly string[];
};

type TopologyContext = {
  readonly definition: NumberlinkDefinition;
  readonly width: number;
  readonly size: number;
  readonly solid: Uint8Array;
  readonly hole: Uint8Array;
  readonly bridge: Uint8Array;
  readonly bridgeLanes: Uint8Array;
  readonly portal: ReadonlyMap<number, number>;
  readonly endpointPair: Int16Array;
  readonly looseTip: Int16Array;
  readonly openEndpoint: Int16Array;
};

type TraversalSeed = {
  readonly idx: number;
  readonly prevIdx: number;
};

function cellAt(width: number, idx: number): Cell {
  return { x: idx % width, y: Math.floor(idx / width) };
}

function cellIndex(width: number, cell: Cell): number {
  return cell.y * width + cell.x;
}

function crossingLane(board: NumberlinkDefinition, a: Cell, b: Cell): number {
  if (a.y === b.y) return 0;
  const ax = a.x + (board.hex ? (a.y % 2) / 2 : 0);
  const bx = b.x + (board.hex ? (b.y % 2) / 2 : 0);
  return (bx - ax) * (b.y - a.y) < 0 ? 2 : 1;
}

function pairPathComplete(pair: EndpointPair, path?: NumberlinkPath): boolean {
  if (path === undefined || path.cells.length < 2) return false;
  const first = present(path.cells[0], 'path.cells[0]');
  const last = present(path.cells[path.cells.length - 1], 'path.cells[last]');
  return (
    pair.endpoints.some((cell) => sameCell(cell, first)) &&
    pair.endpoints.some((cell) => sameCell(cell, last)) &&
    !sameCell(first, last)
  );
}

function pairEndpointsOfPartial(
  ctx: TopologyContext,
  pair: EndpointPair,
  drawn: NumberlinkPath
): { readonly seed: TraversalSeed; readonly targetIdx: number } {
  const last = drawn.cells.length - 1;
  const tip = present(drawn.cells[last], 'tip');
  const prev = present(drawn.cells[last - 1], 'prev');
  const start = present(drawn.cells[0], 'start');
  const target =
    pair.endpoints.find((cell) => !sameCell(cell, start)) ?? pair.endpoints[1];
  return {
    seed: {
      idx: cellIndex(ctx.width, tip),
      prevIdx: cellIndex(ctx.width, prev),
    },
    targetIdx: cellIndex(ctx.width, target),
  };
}

function populatePathOccupancy(
  ctx: TopologyContext,
  state: NumberlinkState,
  drawnByPair: ReadonlyMap<string, NumberlinkPath>
): void {
  for (const path of state.paths) {
    for (const [k, cell] of path.cells.entries()) {
      const idx = cellIndex(ctx.width, cell);
      const prev = path.cells[k - 1];
      if (ctx.bridge[idx] === 1 && prev !== undefined)
        ctx.bridgeLanes[idx] =
          (ctx.bridgeLanes[idx] ?? 0) |
          (1 << crossingLane(ctx.definition, prev, cell));
    }
  }
  for (const [pairIdx, pair] of ctx.definition.pairs.entries())
    markPairOccupancy(ctx, pairIdx, pair, drawnByPair.get(pair.id));
}

function markPairOccupancy(
  ctx: TopologyContext,
  pairIdx: number,
  pair: EndpointPair,
  drawn: NumberlinkPath | undefined
): void {
  if (pairPathComplete(pair, drawn) && drawn !== undefined) {
    for (const cell of drawn.cells) {
      const idx = cellIndex(ctx.width, cell);
      if (ctx.bridge[idx] === 0) ctx.solid[idx] = 1;
    }
    return;
  }
  if (drawn === undefined || drawn.cells.length < 2) {
    ctx.openEndpoint[cellIndex(ctx.width, pair.endpoints[0])] = pairIdx;
    ctx.openEndpoint[cellIndex(ctx.width, pair.endpoints[1])] = pairIdx;
    return;
  }
  for (const cell of drawn.cells.slice(0, drawn.cells.length - 1)) {
    const idx = cellIndex(ctx.width, cell);
    if (ctx.bridge[idx] === 0) ctx.solid[idx] = 1;
  }
  const { seed, targetIdx } = pairEndpointsOfPartial(ctx, pair, drawn);
  ctx.looseTip[seed.idx] = pairIdx;
  ctx.openEndpoint[targetIdx] = pairIdx;
}

function buildTopologyContext(
  definition: NumberlinkDefinition,
  state: NumberlinkState
) {
  const width = definition.width;
  const size = width * definition.height;
  const portal = new Map<number, number>();
  for (const [a, b] of definition.portals ?? []) {
    portal.set(cellIndex(width, a), cellIndex(width, b));
    portal.set(cellIndex(width, b), cellIndex(width, a));
  }
  const ctx: TopologyContext = {
    definition,
    width,
    size,
    solid: new Uint8Array(size),
    hole: new Uint8Array(size),
    bridge: new Uint8Array(size),
    bridgeLanes: new Uint8Array(size),
    portal,
    endpointPair: new Int16Array(size).fill(-1),
    looseTip: new Int16Array(size).fill(-1),
    openEndpoint: new Int16Array(size).fill(-1),
  };
  for (const c of definition.holes ?? []) ctx.hole[cellIndex(width, c)] = 1;
  for (const c of definition.bridges ?? []) ctx.bridge[cellIndex(width, c)] = 1;
  for (const [pairIdx, pair] of definition.pairs.entries()) {
    ctx.endpointPair[cellIndex(width, pair.endpoints[0])] = pairIdx;
    ctx.endpointPair[cellIndex(width, pair.endpoints[1])] = pairIdx;
  }
  const drawnByPair = new Map(state.paths.map((path) => [path.pairId, path]));
  populatePathOccupancy(ctx, state, drawnByPair);
  return { ctx, drawnByPair };
}

function stepVisitBit(
  ctx: TopologyContext,
  atIdx: number,
  prevIdx: number,
  at: Cell
): number {
  if (ctx.bridge[atIdx] === 1 && prevIdx >= 0)
    return (
      1 << (2 + crossingLane(ctx.definition, cellAt(ctx.width, prevIdx), at))
    );
  if (prevIdx >= 0 && ctx.portal.get(atIdx) === prevIdx) return 2;
  return 1;
}

function canTraverseCell(
  ctx: TopologyContext,
  nextIdx: number,
  fromCell: Cell,
  nextCell: Cell
): boolean {
  if (ctx.hole[nextIdx] === 1) return false;
  if (ctx.bridge[nextIdx] === 1) {
    const lane = crossingLane(ctx.definition, fromCell, nextCell);
    return ((ctx.bridgeLanes[nextIdx] ?? 0) & (1 << lane)) === 0;
  }
  return (
    ctx.solid[nextIdx] === 0 &&
    ctx.endpointPair[nextIdx] === -1 &&
    ctx.looseTip[nextIdx] === -1
  );
}

type BfsState = {
  readonly ctx: TopologyContext;
  readonly queueIdx: number[];
  readonly queuePrev: number[];
  readonly visitedMask: Uint8Array;
  readonly reached: Uint8Array;
};

function enqueueReachable(state: BfsState, seed: TraversalSeed): void {
  state.queueIdx.push(seed.idx);
  state.queuePrev.push(seed.prevIdx);
  const bit = stepVisitBit(
    state.ctx,
    seed.idx,
    seed.prevIdx,
    cellAt(state.ctx.width, seed.idx)
  );
  state.visitedMask[seed.idx] = (state.visitedMask[seed.idx] ?? 0) | bit;
  state.reached[seed.idx] = 1;
}

function expandBfsNeighbors(
  state: BfsState,
  atIdx: number,
  prevIdx: number,
  targetIdx: number
): boolean {
  const { ctx } = state;
  const at = cellAt(ctx.width, atIdx);
  const prev = prevIdx >= 0 ? cellAt(ctx.width, prevIdx) : undefined;
  const forced = forcedExit(ctx.definition, prev, at);
  for (const next of forced === undefined
    ? neighbors(ctx.definition, at)
    : [forced]) {
    if (!allowsStep(ctx.definition, prev, at, next)) continue;
    const nextIdx = cellIndex(ctx.width, next);
    if (nextIdx === targetIdx) {
      state.reached[targetIdx] = 1;
      return true;
    }
    if (!canTraverseCell(ctx, nextIdx, at, next)) continue;
    const bit = stepVisitBit(ctx, nextIdx, atIdx, next);
    if (((state.visitedMask[nextIdx] ?? 0) & bit) !== 0) continue;
    state.visitedMask[nextIdx] = (state.visitedMask[nextIdx] ?? 0) | bit;
    state.reached[nextIdx] = 1;
    state.queueIdx.push(nextIdx);
    state.queuePrev.push(atIdx);
  }
  return false;
}

function bfsReachable(
  ctx: TopologyContext,
  seeds: readonly TraversalSeed[],
  targetIdx: number
): { readonly reached: Uint8Array; readonly foundTarget: boolean } {
  const state: BfsState = {
    ctx,
    queueIdx: [],
    queuePrev: [],
    visitedMask: new Uint8Array(ctx.size),
    reached: new Uint8Array(ctx.size),
  };
  for (const seed of seeds) enqueueReachable(state, seed);
  const maxStates = ctx.size * 5 + 8;
  for (let head = 0; head < state.queueIdx.length && head < maxStates; head++) {
    const atIdx = present(state.queueIdx[head], 'queueIdx');
    const prevIdx = present(state.queuePrev[head], 'queuePrev');
    if (expandBfsNeighbors(state, atIdx, prevIdx, targetIdx))
      return { reached: state.reached, foundTarget: true };
  }
  return { reached: state.reached, foundTarget: false };
}

function pairBlocked(
  ctx: TopologyContext,
  pair: EndpointPair,
  drawn: NumberlinkPath | undefined
): boolean {
  if (pairPathComplete(pair, drawn)) return false;
  if (drawn !== undefined && drawn.cells.length >= 2) {
    const { seed, targetIdx } = pairEndpointsOfPartial(ctx, pair, drawn);
    if (seed.idx === targetIdx) return false;
    return !bfsReachable(ctx, [seed], targetIdx).foundTarget;
  }
  const startIdx = cellIndex(ctx.width, pair.endpoints[0]);
  const targetIdx = cellIndex(ctx.width, pair.endpoints[1]);
  return !bfsReachable(ctx, [{ idx: startIdx, prevIdx: -1 }], targetIdx)
    .foundTarget;
}

function portalNeighborReady(ctx: TopologyContext, idx: number): boolean {
  const target = ctx.portal.get(idx);
  if (
    target === undefined ||
    ctx.solid[target] !== 0 ||
    ctx.looseTip[target] !== -1
  )
    return false;
  const exitCell = cellAt(ctx.width, target);
  return neighbors(ctx.definition, exitCell).some((next) =>
    canNeighborDegree(ctx, exitCell, next)
  );
}

function canNeighborDegree(
  ctx: TopologyContext,
  at: Cell,
  next: Cell
): boolean {
  if (!openEdge(ctx.definition, at, next)) return false;
  const nextIdx = cellIndex(ctx.width, next);
  if (ctx.hole[nextIdx] === 1) return false;
  if (ctx.bridge[nextIdx] === 1) {
    const lane = crossingLane(ctx.definition, at, next);
    return ((ctx.bridgeLanes[nextIdx] ?? 0) & (1 << lane)) === 0;
  }
  return ctx.solid[nextIdx] === 0;
}

function emptyCellDegree(ctx: TopologyContext, idx: number): number {
  const at = cellAt(ctx.width, idx);
  let count = portalNeighborReady(ctx, idx) ? 1 : 0;
  for (const next of neighbors(ctx.definition, at)) {
    if (canNeighborDegree(ctx, at, next)) count += 1;
  }
  return count;
}

function collectOpenSeeds(
  ctx: TopologyContext,
  drawnByPair: ReadonlyMap<string, NumberlinkPath>
): TraversalSeed[] {
  const seeds: TraversalSeed[] = [];
  for (let idx = 0; idx < ctx.size; idx += 1) {
    if ((ctx.openEndpoint[idx] ?? -1) >= 0) seeds.push({ idx, prevIdx: -1 });
  }
  for (const pair of ctx.definition.pairs) {
    const drawn = drawnByPair.get(pair.id);
    if (
      !pairPathComplete(pair, drawn) &&
      drawn !== undefined &&
      drawn.cells.length >= 2
    )
      seeds.push(pairEndpointsOfPartial(ctx, pair, drawn).seed);
  }
  return seeds;
}

function openEmptyCell(ctx: TopologyContext, idx: number): boolean {
  return (
    ctx.hole[idx] === 0 &&
    ctx.bridge[idx] === 0 &&
    ctx.endpointPair[idx] === -1 &&
    ctx.solid[idx] === 0 &&
    ctx.looseTip[idx] === -1
  );
}

function collectEmptyCellWarnings(
  ctx: TopologyContext,
  reached: Uint8Array
): { readonly deadEndCells: number[]; readonly unreachableCells: number[] } {
  const deadEndCells: number[] = [];
  const unreachableCells: number[] = [];
  for (let idx = 0; idx < ctx.size; idx += 1) {
    if (!openEmptyCell(ctx, idx)) continue;
    if (reached[idx] === 0) unreachableCells.push(idx);
    else if (emptyCellDegree(ctx, idx) < 2) deadEndCells.push(idx);
  }
  return { deadEndCells, unreachableCells };
}

export function analyzeNumberlinkTopology(
  definition: NumberlinkDefinition,
  state: NumberlinkState
): NumberlinkTopologyReport {
  const { ctx, drawnByPair } = buildTopologyContext(definition, state);
  const blockedPairIds: string[] = [];
  for (const pair of definition.pairs) {
    if (pairBlocked(ctx, pair, drawnByPair.get(pair.id)))
      blockedPairIds.push(pair.id);
  }
  if (definition.coverage !== 'all')
    return { deadEndCells: [], unreachableCells: [], blockedPairIds };
  const seeds = collectOpenSeeds(ctx, drawnByPair);
  const { reached } = bfsReachable(ctx, seeds, -1);
  return { ...collectEmptyCellWarnings(ctx, reached), blockedPairIds };
}
