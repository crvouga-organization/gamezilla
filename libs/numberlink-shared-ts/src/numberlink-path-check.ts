import { present } from '@pkgs/assert-root-shared-ts/present';
import { endpointOwners } from './numberlink-path-validation';
import { connectedPairs, numberlinkComplete } from './numberlink-state';
import { allowsStep, forcedExit, track } from './numberlink-terrain';
import {
  type Cell,
  cellKey,
  type EndpointPair,
  type NumberlinkDefinition,
  type NumberlinkState,
  neighbors,
  sameCell,
} from './numberlink-types';

export type PathCheck =
  | { kind: 'blocked'; pair: string; redraw?: string }
  | { kind: 'clear' | 'coverage' | 'complete' | 'inconclusive' };

const MAX_STEPS = 8192;

type Step = {
  key: string;
  visited: bigint;
  cell: Cell;
  previous: Cell | undefined;
};

function outgoing(board: NumberlinkDefinition, step: Step): Cell[] {
  const { cell, previous } = step;
  const exit = forcedExit(board, previous, cell);
  return exit
    ? [exit]
    : neighbors(board, cell).filter((next) =>
        allowsStep(board, previous, cell, next)
      );
}

function claimed(board: NumberlinkDefinition, state: NumberlinkState) {
  const occupied = new Map<string, string>();
  for (const path of state.paths)
    path.cells.forEach((cell, index) => {
      occupied.set(track(board, cell, path.cells[index - 1]), path.pairId);
    });
  return occupied;
}

function terrainBits(board: NumberlinkDefinition) {
  const features = [...(board.bridges ?? []), ...(board.portals?.flat() ?? [])];
  return new Map(
    features.map((cell, index) => [cellKey(cell), 1n << BigInt(index)])
  );
}

type Edge = { cell: Cell; lane: string; key: string; bit: bigint };

function routes(board: NumberlinkDefinition) {
  const terrain = terrainBits(board);
  const cache = new Map<string, Edge[]>();
  return (step: Step) => {
    const known = cache.get(step.key);
    if (known) return known;
    const edges = outgoing(board, step).map((cell) => {
      const lane = track(board, cell, step.cell);
      const key = forcedExit(board, step.cell, cell) ? lane + ':in' : lane;
      return { cell, lane, key, bit: terrain.get(cellKey(cell)) ?? 0n };
    });
    cache.set(step.key, edges);
    return edges;
  };
}

type Position = {
  board: NumberlinkDefinition;
  remaining: number;
  routes: ReturnType<typeof routes>;
  endpoints: ReadonlyMap<string, string>;
  occupied: ReadonlyMap<string, string>;
  paths: ReadonlyMap<string, readonly Cell[]>;
};

function reachable(position: Position, pair: EndpointPair, omit?: string) {
  const { paths, endpoints, occupied } = position;
  const cells = omit === pair.id ? [] : (paths.get(pair.id) ?? []);
  const [a, b] = pair.endpoints;
  const target = sameCell(cells[0] ?? a, a) ? b : a;
  const tip = cells.at(-1) ?? a;
  const previous = cells.at(-2);
  const start = {
    key: track(position.board, tip, previous),
    visited: 0n,
    cell: tip,
    previous,
  };
  const drawn = new Set(cells.map(cellKey));
  const available = (cell: Cell, lane: string) => {
    const owner = occupied.get(lane);
    if (owner !== undefined && owner !== omit) return false;
    return !endpoints.has(cellKey(cell)) && !drawn.has(cellKey(cell));
  };
  return canReach(position, start, target, available);
}

function canReach(
  position: Position,
  start: Step,
  target: Cell,
  available: (cell: Cell, lane: string) => boolean
) {
  const pending: Step[] = [start];
  const seen = new Set<string>();
  for (let index = 0; index < pending.length; index++) {
    if (position.remaining === 0) return null;
    position.remaining--;
    const step = present(pending[index], 'current step');
    for (const { cell, lane, key, bit } of position.routes(step)) {
      if (sameCell(cell, target)) return true;
      if (!available(cell, lane) || (step.visited & bit) !== 0n) continue;
      const visited = step.visited | bit;
      const visit = `${key}/${visited}`;
      if (seen.has(visit)) continue;
      seen.add(visit);
      pending.push({ cell, key, previous: step.cell, visited });
    }
  }
  return false;
}

function blocked(position: Position, pair: EndpointPair): PathCheck {
  for (const id of position.paths.keys()) {
    const open = reachable(position, pair, id);
    if (open === null) break;
    if (!open) continue;
    const redraw = present(
      position.board.pairs.find((entry) => entry.id === id),
      'drawn pair'
    );
    return { kind: 'blocked', pair: pair.label, redraw: redraw.label };
  }
  return { kind: 'blocked', pair: pair.label };
}

export function checkNumberlinkPaths(
  board: NumberlinkDefinition,
  state: NumberlinkState
): PathCheck {
  const joined = new Set(connectedPairs(board, state));
  const position = {
    board,
    remaining: MAX_STEPS,
    routes: routes(board),
    endpoints: endpointOwners(board),
    occupied: claimed(board, state),
    paths: new Map(state.paths.map((path) => [path.pairId, path.cells])),
  };
  for (const pair of board.pairs) {
    if (joined.has(pair.id)) continue;
    const open = reachable(position, pair);
    if (open === null) return { kind: 'inconclusive' };
    if (!open) return blocked(position, pair);
  }
  if (joined.size < board.pairs.length) return { kind: 'clear' };
  return { kind: numberlinkComplete(board, state) ? 'complete' : 'coverage' };
}
