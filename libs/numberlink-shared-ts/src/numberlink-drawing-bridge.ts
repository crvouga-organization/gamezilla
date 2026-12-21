import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  BRIDGE_INF,
  cellFromIndex,
  cellIndex,
  createMinHeap,
  gridDistance,
  isHardBlockedCell,
  type MinHeap,
  matchingEndpoint,
  stepDirection,
} from './numberlink-drawing-grid';
import { allowsStep, portalExit, track } from './numberlink-terrain';
import {
  type Cell,
  type NumberlinkAction,
  type NumberlinkDefinition,
  type NumberlinkState,
  neighbors,
  sameCell,
} from './numberlink-types';

export { isHardBlockedCell, matchingEndpoint };

const MAX_BRIDGE_DISTANCE = 16;
const MAX_BOARD_CELLS = 1024;
const STEP_COST = 10;
const TURN_PENALTY = 2;
const CUT_PENALTY = 25;

const FLAG_BLOCKED = 1;
const FLAG_OCCUPIED = 2;

type NeighborStep = {
  readonly cell: Cell;
  readonly dir: number;
};

type SearchOptions = {
  readonly maxSteps: number;
  readonly allowCut: boolean;
  readonly flags: Uint8Array;
  readonly bridgeTracks: ReadonlySet<string> | null;
};

type BridgeGraph = {
  readonly definition: NumberlinkDefinition;
  readonly to: Cell;
  readonly width: number;
  readonly hasBridges: boolean;
  readonly hasPortals: boolean;
  readonly stride: number;
  readonly simpleSquare: boolean;
  readonly bestCost: Int32Array;
  readonly bestSteps: Int16Array;
  readonly parentState: Int32Array;
  readonly stepCell: Int16Array;
  readonly inDirOf: Int8Array;
  readonly heap: MinHeap;
  readonly options: SearchOptions;
  readonly initialPrev: Cell | undefined;
};

function markStaticBlocks(
  definition: NumberlinkDefinition,
  pairId: string,
  flags: Uint8Array
): void {
  const width = definition.width;
  for (const hole of definition.holes ?? [])
    flags[cellIndex(width, hole)] = FLAG_BLOCKED;
  for (const pair of definition.pairs) {
    if (pair.id === pairId) continue;
    flags[cellIndex(width, pair.endpoints[0])] = FLAG_BLOCKED;
    flags[cellIndex(width, pair.endpoints[1])] = FLAG_BLOCKED;
  }
  for (const lock of definition.locks ?? []) {
    if (lock.pairId !== pairId)
      flags[cellIndex(width, lock.cell)] = FLAG_BLOCKED;
  }
}

function markDrawingBlocks(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction,
  to: Cell,
  flags: Uint8Array
): void {
  const width = definition.width;
  const targetEnd = matchingEndpoint(definition, drawing);
  if (targetEnd && !sameCell(targetEnd, to))
    flags[cellIndex(width, targetEnd)] = FLAG_BLOCKED;
  for (const cell of drawing.cells)
    flags[cellIndex(width, cell)] = FLAG_BLOCKED;
}

function markOccupiedCells(
  width: number,
  pairId: string,
  state: NumberlinkState | undefined,
  flags: Uint8Array
): void {
  if (!state) return;
  for (const path of state.paths) {
    if (path.pairId === pairId) continue;
    for (const cell of path.cells) {
      const idx = cellIndex(width, cell);
      flags[idx] = (flags[idx] ?? 0) | FLAG_OCCUPIED;
    }
  }
}

function buildCellFlags(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction,
  to: Cell,
  state: NumberlinkState | undefined
): Uint8Array {
  const size = definition.width * definition.height;
  assert.inRange(size, 1, MAX_BOARD_CELLS, 'numberlink board cell count');
  const flags = new Uint8Array(size);
  markStaticBlocks(definition, drawing.pairId, flags);
  markDrawingBlocks(definition, drawing, to, flags);
  if (!definition.bridges?.length)
    markOccupiedCells(definition.width, drawing.pairId, state, flags);
  return flags;
}

function buildTrackOwners(
  definition: NumberlinkDefinition,
  pairId: string,
  state: NumberlinkState | undefined
): ReadonlySet<string> | null {
  if (!state || !definition.bridges?.length) return null;
  const tracks = new Set<string>();
  for (const path of state.paths) {
    if (path.pairId === pairId) continue;
    for (let i = 0; i < path.cells.length; i++) {
      const cell = path.cells[i];
      if (cell) tracks.add(track(definition, cell, path.cells[i - 1]));
    }
  }
  return tracks;
}

function candidateNeighbors(
  definition: NumberlinkDefinition,
  cur: Cell,
  prev: Cell | undefined,
  simpleSquare: boolean
): NeighborStep[] {
  if (simpleSquare) {
    const steps: NeighborStep[] = [];
    if (cur.x + 1 < definition.width)
      steps.push({ cell: { x: cur.x + 1, y: cur.y }, dir: 0 });
    if (cur.x > 0) steps.push({ cell: { x: cur.x - 1, y: cur.y }, dir: 1 });
    if (cur.y + 1 < definition.height)
      steps.push({ cell: { x: cur.x, y: cur.y + 1 }, dir: 2 });
    if (cur.y > 0) steps.push({ cell: { x: cur.x, y: cur.y - 1 }, dir: 3 });
    return steps;
  }
  const steps: NeighborStep[] = [];
  for (const next of neighbors(definition, cur)) {
    if (allowsStep(definition, prev, cur, next))
      steps.push({ cell: next, dir: stepDirection(definition, cur, next) });
  }
  return steps;
}

function resolveLanding(
  graph: BridgeGraph,
  cell: Cell,
  nextIdx: number
): { readonly cell: Cell; readonly idx: number } | null {
  if (((graph.options.flags[nextIdx] ?? 0) & FLAG_BLOCKED) !== 0) return null;
  if (!graph.hasPortals) return { cell, idx: nextIdx };
  const exit = portalExit(graph.definition, cell);
  if (!exit) return { cell, idx: nextIdx };
  const exitIdx = cellIndex(graph.width, exit);
  return ((graph.options.flags[exitIdx] ?? 0) & FLAG_BLOCKED) !== 0
    ? null
    : { cell: exit, idx: exitIdx };
}

function isStepOccupied(
  graph: BridgeGraph,
  curCell: Cell,
  step: Cell,
  landIdx: number
): boolean {
  if (graph.options.bridgeTracks)
    return graph.options.bridgeTracks.has(
      track(graph.definition, step, curCell)
    );
  const stepIdx = cellIndex(graph.width, step);
  return (
    ((graph.options.flags[landIdx] ?? 0) & FLAG_OCCUPIED) !== 0 ||
    ((graph.options.flags[stepIdx] ?? 0) & FLAG_OCCUPIED) !== 0
  );
}

function stateOf(graph: BridgeGraph, cellIdx: number, dir: number): number {
  return graph.hasBridges ? cellIdx * graph.stride + (dir + 1) : cellIdx;
}

function cellIndexOf(graph: BridgeGraph, stateId: number): number {
  if (!graph.hasBridges) return stateId;
  assert.positive(graph.stride, 'bridge graph stride');
  return Math.floor(stateId / graph.stride);
}

function exceedsStepBudget(
  graph: BridgeGraph,
  landedCell: Cell,
  nextSteps: number
): boolean {
  if (graph.hasPortals) return false;
  return (
    nextSteps + gridDistance(graph.definition, landedCell, graph.to) >
    graph.options.maxSteps
  );
}

function isBetterRoute(
  graph: BridgeGraph,
  nextState: number,
  nextCost: number,
  nextSteps: number
): boolean {
  const prevCost = graph.bestCost[nextState] ?? BRIDGE_INF;
  if (nextCost < prevCost) return true;
  return (
    nextCost === prevCost &&
    nextSteps < (graph.bestSteps[nextState] ?? BRIDGE_INF)
  );
}

function transitionCost(
  graph: BridgeGraph,
  stateId: number,
  dir: number,
  occupied: boolean
): number {
  const curDir = graph.inDirOf[stateId] ?? -1;
  const turn = curDir >= 0 && dir !== curDir ? TURN_PENALTY : 0;
  const cut = occupied ? CUT_PENALTY : 0;
  return (graph.bestCost[stateId] ?? BRIDGE_INF) + STEP_COST + turn + cut;
}

function recordTransition(
  graph: BridgeGraph,
  transition: {
    readonly fromState: number;
    readonly nextState: number;
    readonly nextIdx: number;
    readonly landedCell: Cell;
    readonly dir: number;
    readonly cost: number;
    readonly steps: number;
  }
): void {
  const { fromState, nextState, nextIdx, landedCell, dir, cost, steps } =
    transition;
  graph.bestCost[nextState] = cost;
  graph.bestSteps[nextState] = steps;
  graph.parentState[nextState] = fromState;
  graph.stepCell[nextState] = nextIdx;
  graph.inDirOf[nextState] = dir;
  const heuristic = graph.hasPortals
    ? 0
    : gridDistance(graph.definition, landedCell, graph.to) * STEP_COST;
  graph.heap.push(cost + heuristic, nextState);
}

function relaxCandidate(
  graph: BridgeGraph,
  stateId: number,
  curCell: Cell,
  candidate: NeighborStep
): void {
  const nextIdx = cellIndex(graph.width, candidate.cell);
  const landed = resolveLanding(graph, candidate.cell, nextIdx);
  if (!landed) return;
  const occupied = isStepOccupied(graph, curCell, candidate.cell, landed.idx);
  if (!graph.options.allowCut && occupied) return;
  const steps = (graph.bestSteps[stateId] ?? BRIDGE_INF) + 1;
  if (exceedsStepBudget(graph, landed.cell, steps)) return;

  const cost = transitionCost(graph, stateId, candidate.dir, occupied);
  const nextState = stateOf(graph, landed.idx, candidate.dir);
  if (!isBetterRoute(graph, nextState, cost, steps)) return;
  recordTransition(graph, {
    fromState: stateId,
    nextState,
    nextIdx,
    landedCell: landed.cell,
    dir: candidate.dir,
    cost,
    steps,
  });
}

function previousCellOf(graph: BridgeGraph, stateId: number): Cell | undefined {
  const pState = graph.parentState[stateId] ?? -1;
  if (pState < 0) return graph.initialPrev;
  return cellFromIndex(graph.width, cellIndexOf(graph, pState));
}

function reconstructPath(
  graph: BridgeGraph,
  startState: number,
  foundState: number
): readonly Cell[] {
  const reversed: Cell[] = [];
  let cursor = foundState;
  for (
    let step = 0;
    step <= graph.options.maxSteps && cursor !== startState;
    step++
  ) {
    reversed.push(cellFromIndex(graph.width, graph.stepCell[cursor] ?? 0));
    cursor = graph.parentState[cursor] ?? startState;
  }
  reversed.reverse();
  return reversed;
}

function createBridgeGraph(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction,
  to: Cell,
  options: SearchOptions
): BridgeGraph {
  const width = definition.width;
  const hasBridges = (definition.bridges?.length ?? 0) > 0;
  const hasPortals = (definition.portals?.length ?? 0) > 0;
  const stride = hasBridges ? 7 : 1;
  const totalStates = width * definition.height * stride;
  return {
    definition,
    to,
    width,
    hasBridges,
    hasPortals,
    stride,
    simpleSquare:
      !definition.hex &&
      !definition.wrap &&
      !definition.walls?.length &&
      !definition.gates?.length &&
      !hasBridges &&
      !hasPortals,
    bestCost: new Int32Array(totalStates).fill(BRIDGE_INF),
    bestSteps: new Int16Array(totalStates).fill(BRIDGE_INF),
    parentState: new Int32Array(totalStates).fill(-1),
    stepCell: new Int16Array(totalStates).fill(-1),
    inDirOf: new Int8Array(totalStates).fill(-1),
    heap: createMinHeap(totalStates * 2 + 16),
    options,
    initialPrev: drawing.cells.at(-2),
  };
}

function expandState(
  graph: BridgeGraph,
  stateId: number,
  curCellIdx: number
): void {
  if ((graph.bestSteps[stateId] ?? BRIDGE_INF) >= graph.options.maxSteps)
    return;
  const curCell = cellFromIndex(graph.width, curCellIdx);
  const prevCell = previousCellOf(graph, stateId);
  for (const candidate of candidateNeighbors(
    graph.definition,
    curCell,
    prevCell,
    graph.simpleSquare
  ))
    relaxCandidate(graph, stateId, curCell, candidate);
}

function searchBridge(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction,
  last: Cell,
  input: { readonly to: Cell; readonly options: SearchOptions }
): readonly Cell[] | null {
  const graph = createBridgeGraph(definition, drawing, input.to, input.options);
  const initialDir = graph.initialPrev
    ? stepDirection(definition, graph.initialPrev, last)
    : -1;
  const startState = stateOf(graph, cellIndex(graph.width, last), initialDir);
  const targetCellIdx = cellIndex(graph.width, input.to);

  graph.bestCost[startState] = 0;
  graph.bestSteps[startState] = 0;
  graph.inDirOf[startState] = initialDir;
  graph.heap.push(0, startState);

  const maxPops = graph.bestCost.length * 2 + 16;
  for (let pop = 0; pop < maxPops && graph.heap.size() > 0; pop++) {
    const stateId = graph.heap.pop();
    const curCellIdx = cellIndexOf(graph, stateId);
    if (curCellIdx === targetCellIdx)
      return reconstructPath(graph, startState, stateId);
    expandState(graph, stateId, curCellIdx);
  }
  return null;
}

export function bridgeNumberlinkCells(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction,
  to: Cell,
  state?: NumberlinkState
): readonly Cell[] | null {
  const last = drawing.cells.at(-1);
  if (!last || isHardBlockedCell(definition, drawing.pairId, to)) return null;
  const distance = gridDistance(definition, last, to);
  if (distance <= 1 || distance > MAX_BRIDGE_DISTANCE) return null;

  const flags = buildCellFlags(definition, drawing, to, state);
  const bridgeTracks = buildTrackOwners(definition, drawing.pairId, state);

  const monotone = searchBridge(definition, drawing, last, {
    to,
    options: { maxSteps: distance, allowCut: true, flags, bridgeTracks },
  });
  if (monotone !== null) return monotone;

  if (distance <= 2 && !definition.portals?.length) {
    return searchBridge(definition, drawing, last, {
      to,
      options: { maxSteps: distance + 2, allowCut: false, flags, bridgeTracks },
    });
  }
  return null;
}
