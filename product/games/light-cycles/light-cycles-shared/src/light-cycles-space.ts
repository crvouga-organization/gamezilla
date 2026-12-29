import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { courseLayout, inStorm, stepDestination } from './light-cycles-course';
import {
  LIGHT_CYCLES_HEADINGS,
  type LightCyclesCell,
  legalHeadings,
} from './light-cycles-heading';
import {
  EMPTY_CELL,
  type LightCyclesRider,
  type LightCyclesState,
} from './light-cycles-state';

type Arena = Pick<
  LightCyclesState,
  | 'trails'
  | 'width'
  | 'height'
  | 'circuit'
  | 'arena'
  | 'gates'
  | 'torus'
  | 'round'
  | 'storm'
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
  if (inStorm(arena, cell)) return null;
  const index = cell.y * arena.width + cell.x;
  const layout = courseLayout(arena);
  if (layout?.solid.has(index) || layout?.portalExits.has(index)) return null;
  return arena.trails[index] === EMPTY_CELL ? index : null;
}

function neighbours(arena: Arena) {
  assert.positiveInteger(
    arena.width,
    'light cycles arena width must be a positive integer'
  );
  const size = arena.width * arena.height;
  const clear = { ...arena, storm: 0, trails: EMPTY_CELL.repeat(size) };
  const edges = new Uint16Array(size * LIGHT_CYCLES_HEADINGS.length);
  let edge = 0;
  for (let index = 0; index < size; index++) {
    const cell = { x: index % arena.width, y: Math.floor(index / arena.width) };
    for (const heading of LIGHT_CYCLES_HEADINGS) {
      const target = stepDestination(clear, cell, heading);
      edges[edge++] = openCellIndex(clear, target) ?? index;
    }
  }
  return edges;
}

const RIVAL = 1;
const MINE = 2;
const STORM = 3;

function resetOwners(owners: Uint8Array, arena: Arena): void {
  const inset = arena.storm ?? 0;
  if (inset === 0) {
    owners.fill(0);
    return;
  }
  owners.fill(STORM);
  for (let y = inset; y < arena.height - inset; y++) {
    const row = y * arena.width;
    owners.fill(0, row + inset, row + arena.width - inset);
  }
}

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
      const target = stepDestination(state, other, heading);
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

const MAX_SEARCH_ARENA_CELLS = 65_535;

function createSearch(arena: Arena) {
  const size = arena.width * arena.height;
  assert.inRange(
    size,
    1,
    MAX_SEARCH_ARENA_CELLS,
    'light cycles search arena size must fit uint16 frontier'
  );
  const owners = new Uint8Array(size);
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
    resetOwners(owners, state);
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
    const key = `${state.width}/${state.height}/${Boolean(state.gates)}/${Boolean(state.torus)}/${layout}`;
    let search = searches.get(key);
    if (search === undefined) {
      search = createSearch(state);
      searches.set(key, search);
    }
    return search(state, rider, target, rules);
  };
}
