import { present } from '@pkgs/assert-root-shared-ts/present';
import { endpointOwners } from './numberlink-path-validation';
import { lockOwner, waypointAllows } from './numberlink-special-tiles';
import { connectedPairs, numberlinkComplete } from './numberlink-state';
import {
  allowsStep,
  forcedExit,
  hasCell,
  portalExit,
  track,
} from './numberlink-terrain';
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
  waypoints: readonly Cell[];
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

type Edge = {
  cell: Cell;
  lane: string;
  key: string;
  bit: bigint;
  multipleTracks: boolean;
  waypoint: boolean;
};

function routes(board: NumberlinkDefinition) {
  const cache = new Map<string, Edge[]>();
  return (step: Step) => {
    const known = cache.get(step.key);
    if (known) return known;
    const edges = outgoing(board, step).map((cell) => {
      const lane = track(board, cell, step.cell);
      const key = forcedExit(board, step.cell, cell) ? lane + ':in' : lane;
      return {
        cell,
        lane,
        key,
        bit: 1n << BigInt(cell.y * board.width + cell.x),
        multipleTracks:
          hasCell(board.bridges, cell) || !!portalExit(board, cell),
        waypoint: lockOwner(board, cell) !== undefined,
      };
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
  const first = cells[0] ?? a;
  const target = sameCell(first, a) ? b : a;
  const previous = cells.at(-2);
  const required =
    position.board.locks?.filter((lock) => lock.pairId === pair.id).length ?? 0;
  const waypoints = cells.filter(
    (cell) => lockOwner(position.board, cell) === pair.id
  );
  const drawn = new Set(cells.map(cellKey));
  const available = (cell: Cell, lane: string) => {
    const owner = occupied.get(lane);
    if (owner !== undefined && owner !== omit) return false;
    return !endpoints.has(cellKey(cell)) && !drawn.has(cellKey(cell));
  };
  const search = (tip: Cell, goal: Cell) =>
    canReach(
      position,
      {
        key: track(position.board, tip, previous),
        visited: 0n,
        cell: tip,
        previous,
        waypoints,
      },
      goal,
      { pairId: pair.id, required, available }
    );
  const result = search(cells.at(-1) ?? first, target);
  if (result === false && !cells.length && position.board.gates?.length)
    return search(b, a);
  return result;
}

type Route = {
  pairId: string;
  required: number;
  available: (cell: Cell, lane: string) => boolean;
};

function advance(
  board: NumberlinkDefinition,
  route: Route,
  step: Step,
  edge: Edge
): Step | null {
  const { cell, lane, key, bit, multipleTracks, waypoint } = edge;
  if (!route.available(cell, lane) || (step.visited & bit) !== 0n) return null;
  if (waypoint && !waypointAllows(board, route.pairId, step.waypoints, cell))
    return null;
  const visited =
    multipleTracks || route.required ? step.visited | bit : step.visited;
  return {
    cell,
    key,
    previous: step.cell,
    visited,
    waypoints: waypoint ? [...step.waypoints, cell] : step.waypoints,
  };
}

function canReach(position: Position, start: Step, target: Cell, route: Route) {
  const pending: Step[] = [start];
  const seen = new Set<string>();
  for (let index = 0; index < pending.length; index++) {
    if (position.remaining === 0) return null;
    position.remaining--;
    const step = present(pending[index], 'current step');
    for (const edge of position.routes(step)) {
      if (
        sameCell(edge.cell, target) &&
        step.waypoints.length === route.required
      )
        return true;
      const next = advance(position.board, route, step, edge);
      if (!next) continue;
      const visit = `${next.key}/${next.visited}`;
      if (seen.has(visit)) continue;
      seen.add(visit);
      pending.push(next);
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
