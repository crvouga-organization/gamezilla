import { present } from '@pkgs/assert-root-shared-ts/present';
import { courseLayout, gateExit } from './light-cycles-course';
import {
  LIGHT_CYCLES_HEADINGS,
  type LightCyclesCell,
  legalHeadings,
  stepCell,
} from './light-cycles-heading';
import {
  EMPTY_CELL,
  type LightCyclesRider,
  type LightCyclesState,
} from './light-cycles-state';

type Arena = Pick<
  LightCyclesState,
  'trails' | 'width' | 'height' | 'circuit' | 'gates' | 'round'
>;

type SearchBuffers = {
  readonly owners: Uint8Array;
  readonly frontier: Uint16Array;
  readonly edges: Uint16Array;
};

export type SpaceRules = {
  readonly reach: number;
  readonly contest: boolean;
};

export function openCellIndex(arena: Arena, cell: LightCyclesCell) {
  if (cell.x < 0 || cell.y < 0) return null;
  if (cell.x >= arena.width || cell.y >= arena.height) return null;
  const index = cell.y * arena.width + cell.x;
  if (courseLayout(arena)?.solid.has(index)) return null;
  return arena.trails[index] === EMPTY_CELL ? index : null;
}

function neighbours(arena: Arena) {
  const size = arena.width * arena.height;
  const clear = { ...arena, trails: EMPTY_CELL.repeat(size) };
  const edges = new Uint16Array(size * LIGHT_CYCLES_HEADINGS.length);
  let edge = 0;
  for (let index = 0; index < size; index++) {
    const cell = { x: index % arena.width, y: Math.floor(index / arena.width) };
    for (const heading of LIGHT_CYCLES_HEADINGS) {
      const target = gateExit(clear, stepCell(cell, heading));
      edges[edge++] = openCellIndex(clear, target) ?? index;
    }
  }
  return edges;
}

const RIVAL = 1;
const MINE = 2;

function seedRivals(
  state: LightCyclesState,
  rider: LightCyclesRider,
  owners: Uint8Array,
  frontier: Uint16Array
) {
  let count = 0;
  for (const other of state.riders) {
    if (!other.alive || other.seat === rider.seat) continue;
    for (const heading of legalHeadings(other.heading)) {
      const target = gateExit(state, stepCell(other, heading));
      const index = openCellIndex(state, target);
      if (index === null || owners[index] === RIVAL) continue;
      owners[index] = RIVAL;
      frontier[count++] = index;
    }
  }
  return count;
}

function ownedSpace(
  trails: string,
  buffers: SearchBuffers,
  count: number,
  limit: number
) {
  const { edges, owners, frontier } = buffers;
  let owned = 1;
  let lastMine = count - 1;
  const degree = LIGHT_CYCLES_HEADINGS.length;
  for (let next = 0; next <= lastMine && owned < limit; next++) {
    const cell = present(frontier[next], 'queued cell');
    const owner = present(owners[cell], 'cell owner');
    for (let edge = cell * degree; edge < (cell + 1) * degree; edge++) {
      const index = present(edges[edge], 'neighbour');
      if (owners[index] !== 0 || trails[index] !== EMPTY_CELL) continue;
      owners[index] = owner;
      frontier[count++] = index;
      if (owner === MINE) {
        owned++;
        lastMine = count - 1;
      }
    }
  }
  return Math.min(owned, limit);
}

function createSearch(arena: Arena) {
  const owners = new Uint8Array(arena.width * arena.height);
  const frontier = new Uint16Array(owners.length);
  const buffers = { edges: neighbours(arena), owners, frontier };
  return (
    state: LightCyclesState,
    rider: LightCyclesRider,
    target: LightCyclesCell,
    rules: SpaceRules
  ) => {
    const first = openCellIndex(state, target);
    if (first === null) return -1;
    owners.fill(0);
    const rivals = rules.contest
      ? seedRivals(state, rider, owners, frontier)
      : 0;
    if (owners[first] === RIVAL) return 0;
    owners[first] = MINE;
    frontier[rivals] = first;
    return ownedSpace(state.trails, buffers, rivals + 1, rules.reach);
  };
}

export type SpaceSearch = ReturnType<typeof createSearch>;

export function createSpaceSearch(): SpaceSearch {
  const searches = new Map<string, SpaceSearch>();
  return (state, rider, target, rules) => {
    const layout = courseLayout(state)?.name;
    const key = `${state.width}/${state.height}/${state.gates}/${layout}`;
    let search = searches.get(key);
    if (search === undefined) {
      search = createSearch(state);
      searches.set(key, search);
    }
    return search(state, rider, target, rules);
  };
}

export type VoronoiReport = {
  readonly open: boolean;
  readonly myTerritory: number;
  readonly rivalMax: number;
  readonly rivalSum: number;
  readonly rivalCount: number;
  readonly chamberCapacity: number;
  readonly isolated: boolean;
  readonly adjacentWalls: number;
  readonly exits: number;
  readonly pinchThreat: number;
  readonly contested: number;
};

type VoronoiBuffers = {
  readonly size: number;
  readonly width: number;
  readonly edges: Uint16Array;
  readonly dist: Int16Array;
  readonly owner: Int8Array;
  readonly queue: Uint16Array;
  readonly seen: Uint8Array;
  readonly rivals: Int32Array;
};

function createVoronoiBuffers(arena: Arena): VoronoiBuffers {
  const size = arena.width * arena.height;
  return {
    size,
    width: arena.width,
    edges: neighbours(arena),
    dist: new Int16Array(size),
    owner: new Int8Array(size),
    queue: new Uint16Array(size),
    seen: new Uint8Array(size),
    rivals: new Int32Array(4),
  };
}

function isAdjacentEdge(edges: Uint16Array, from: number, to: number): boolean {
  const degree = LIGHT_CYCLES_HEADINGS.length;
  for (let d = 0; d < degree; d += 1) {
    if (edges[from * degree + d] === to) return true;
  }
  return false;
}

function countOpenExits(
  state: LightCyclesState,
  edges: Uint16Array,
  size: number,
  cell: number
): number {
  const degree = LIGHT_CYCLES_HEADINGS.length;
  let exits = 0;
  for (let d = 0; d < degree; d += 1) {
    const next = edges[cell * degree + d] ?? size;
    if (next < size && state.trails[next] === EMPTY_CELL) exits += 1;
  }
  return exits;
}

function rivalThreatAtTarget(
  state: LightCyclesState,
  rival: LightCyclesRider,
  startIndex: number,
  buf: VoronoiBuffers
): number {
  let threat = 0;
  for (const heading of legalHeadings(rival.heading)) {
    const exitIdx = openCellIndex(
      state,
      gateExit(state, stepCell(rival, heading))
    );
    if (exitIdx === null) continue;
    if (exitIdx === startIndex) return 20;
    if (isAdjacentEdge(buf.edges, startIndex, exitIdx)) threat = 4;
  }
  return threat;
}

function computePinchThreat(
  state: LightCyclesState,
  myIndex: number,
  startIndex: number,
  buf: VoronoiBuffers
): number {
  let threat = 0;
  for (let i = 0; i < state.riders.length; i += 1) {
    const rival = state.riders[i];
    if (rival === undefined || !rival.alive || i === myIndex) continue;
    threat += rivalThreatAtTarget(state, rival, startIndex, buf);
  }
  return threat;
}

function seedVoronoiQueue(
  state: LightCyclesState,
  myIndex: number,
  startIndex: number,
  buf: VoronoiBuffers
): number {
  buf.dist.fill(-1);
  buf.owner.fill(-1);
  buf.dist[startIndex] = 1;
  buf.owner[startIndex] = myIndex;
  buf.queue[0] = startIndex;
  let tail = 1;
  for (let rIdx = 0; rIdx < state.riders.length; rIdx += 1) {
    const rival = state.riders[rIdx];
    if (rival === undefined || !rival.alive || rIdx === myIndex) continue;
    for (const heading of legalHeadings(rival.heading)) {
      const eIdx = openCellIndex(
        state,
        gateExit(state, stepCell(rival, heading))
      );
      if (eIdx === null) continue;
      if (buf.dist[eIdx] === -1) {
        buf.dist[eIdx] = 1;
        buf.owner[eIdx] = rIdx;
        buf.queue[tail] = eIdx;
        tail += 1;
      } else if (buf.dist[eIdx] === 1 && buf.owner[eIdx] !== rIdx) {
        buf.owner[eIdx] = -2;
      }
    }
  }
  return tail;
}

function visitVoronoiNeighbor(
  next: number,
  info: {
    readonly dist: number;
    readonly owner: number;
    readonly tail: number;
  },
  buf: VoronoiBuffers
): number {
  const seenDist = buf.dist[next] ?? -1;
  if (seenDist === -1) {
    buf.dist[next] = info.dist;
    buf.owner[next] = info.owner;
    buf.queue[info.tail] = next;
    return info.tail + 1;
  }
  if (seenDist === info.dist && buf.owner[next] !== info.owner)
    buf.owner[next] = -2;
  return info.tail;
}

function expandVoronoiQueue(
  state: LightCyclesState,
  initialTail: number,
  buf: VoronoiBuffers
): void {
  const degree = LIGHT_CYCLES_HEADINGS.length;
  let tail = initialTail;
  for (let head = 0; head < tail; head += 1) {
    const cell = buf.queue[head] ?? 0;
    const dist = (buf.dist[cell] ?? 0) + 1;
    const owner = buf.owner[cell] ?? -1;
    for (let d = 0; d < degree; d += 1) {
      const next = buf.edges[cell * degree + d] ?? buf.size;
      if (next >= buf.size || state.trails[next] !== EMPTY_CELL) continue;
      tail = visitVoronoiNeighbor(next, { dist, owner, tail }, buf);
    }
  }
}

function visitBranchNeighbors(
  state: LightCyclesState,
  info: {
    readonly cell: number;
    readonly myIndex: number;
    readonly tail: number;
  },
  buf: VoronoiBuffers
): { readonly tail: number; readonly isolated: boolean } {
  const degree = LIGHT_CYCLES_HEADINGS.length;
  let tail = info.tail;
  let isolated = true;
  for (let d = 0; d < degree; d += 1) {
    const next = buf.edges[info.cell * degree + d] ?? buf.size;
    if (next >= buf.size || state.trails[next] !== EMPTY_CELL) continue;
    const nextOwner = buf.owner[next] ?? -1;
    if (nextOwner !== -1 && nextOwner !== info.myIndex) isolated = false;
    if (buf.seen[next] === 0) {
      buf.seen[next] = 1;
      buf.queue[tail] = next;
      tail += 1;
    }
  }
  return { tail, isolated };
}

function exploreBranch(
  state: LightCyclesState,
  myIndex: number,
  neighbor: number,
  buf: VoronoiBuffers
): { readonly capacity: number; readonly isolated: boolean } {
  buf.seen[neighbor] = 1;
  buf.queue[0] = neighbor;
  let tail = 1;
  let even = 0;
  let odd = 0;
  let isolated = buf.owner[neighbor] === myIndex;
  for (let head = 0; head < tail; head += 1) {
    const cell = buf.queue[head] ?? 0;
    const x = cell % buf.width;
    if (((x + (cell - x) / buf.width) & 1) === 0) even += 1;
    else odd += 1;
    const step = visitBranchNeighbors(state, { cell, myIndex, tail }, buf);
    tail = step.tail;
    if (!step.isolated) isolated = false;
  }
  const nx = neighbor % buf.width;
  const isEven = ((nx + (neighbor - nx) / buf.width) & 1) === 0;
  const same = isEven ? even : odd;
  const other = isEven ? odd : even;
  return {
    capacity: 1 + 2 * Math.min(same, other) + (same > other ? 1 : 0),
    isolated,
  };
}

function measureChamber(
  state: LightCyclesState,
  myIndex: number,
  startIndex: number,
  buf: VoronoiBuffers
): { readonly chamberCapacity: number; readonly isolated: boolean } {
  const degree = LIGHT_CYCLES_HEADINGS.length;
  buf.seen.fill(0);
  buf.seen[startIndex] = 1;
  let bestCapacity = 1;
  let isolated = buf.owner[startIndex] === myIndex;
  for (let d = 0; d < degree; d += 1) {
    const next = buf.edges[startIndex * degree + d] ?? buf.size;
    if (
      next >= buf.size ||
      state.trails[next] !== EMPTY_CELL ||
      buf.seen[next] === 1
    )
      continue;
    const branch = exploreBranch(state, myIndex, next, buf);
    if (!branch.isolated) isolated = false;
    if (branch.capacity > bestCapacity) bestCapacity = branch.capacity;
  }
  return { chamberCapacity: bestCapacity, isolated };
}

function tallyRivalTotals(
  state: LightCyclesState,
  myIndex: number,
  buf: VoronoiBuffers
) {
  let rivalMax = 0;
  let rivalSum = 0;
  let rivalCount = 0;
  for (let i = 0; i < state.riders.length; i += 1) {
    if (i === myIndex || !state.riders[i]?.alive) continue;
    const area = buf.rivals[i] ?? 0;
    rivalSum += area;
    rivalCount += 1;
    if (area > rivalMax) rivalMax = area;
  }
  return { rivalMax, rivalSum, rivalCount };
}

function tallyVoronoi(
  state: LightCyclesState,
  myIndex: number,
  buf: VoronoiBuffers
) {
  buf.rivals.fill(0);
  let myTerritory = 0;
  let contested = 0;
  for (let i = 0; i < buf.size; i += 1) {
    const cellOwner = buf.owner[i] ?? -1;
    if (cellOwner === myIndex) myTerritory += 1;
    else if (cellOwner === -2) contested += 1;
    else if (cellOwner >= 0)
      buf.rivals[cellOwner] = (buf.rivals[cellOwner] ?? 0) + 1;
  }
  return { myTerritory, contested, ...tallyRivalTotals(state, myIndex, buf) };
}

const BLOCKED_REPORT: VoronoiReport = {
  open: false,
  myTerritory: 0,
  rivalMax: 0,
  rivalSum: 0,
  rivalCount: 0,
  chamberCapacity: 0,
  isolated: true,
  adjacentWalls: 4,
  exits: 0,
  pinchThreat: 0,
  contested: 0,
};

function evaluateVoronoi(
  state: LightCyclesState,
  rider: LightCyclesRider,
  target: LightCyclesCell,
  buf: VoronoiBuffers
): VoronoiReport {
  const startIndex = openCellIndex(state, target);
  if (startIndex === null) return BLOCKED_REPORT;
  const myIndex = state.riders.indexOf(rider);
  const exits = countOpenExits(state, buf.edges, buf.size, startIndex);
  const tail = seedVoronoiQueue(state, myIndex, startIndex, buf);
  expandVoronoiQueue(state, tail, buf);
  const tally = tallyVoronoi(state, myIndex, buf);
  const chamber = measureChamber(state, myIndex, startIndex, buf);
  const pinchThreat = computePinchThreat(state, myIndex, startIndex, buf);
  return {
    open: true,
    ...tally,
    ...chamber,
    adjacentWalls: LIGHT_CYCLES_HEADINGS.length - exits,
    exits,
    pinchThreat,
  };
}

export type SpaceTactics = (
  state: LightCyclesState,
  rider: LightCyclesRider,
  target: LightCyclesCell
) => VoronoiReport;

export function createSpaceTactics(): SpaceTactics {
  const cache = new Map<string, VoronoiBuffers>();
  return (state, rider, target) => {
    const layout = courseLayout(state)?.name;
    const key = `${state.width}/${state.height}/${state.gates}/${layout}`;
    let buf = cache.get(key);
    if (buf === undefined) {
      buf = createVoronoiBuffers(state);
      cache.set(key, buf);
    }
    return evaluateVoronoi(state, rider, target, buf);
  };
}
