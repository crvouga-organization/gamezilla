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
  | { kind: 'clear' | 'coverage' | 'complete' };

type Step = {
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

type Position = {
  board: NumberlinkDefinition;
  endpoints: ReadonlyMap<string, string>;
  occupied: ReadonlyMap<string, string>;
  paths: ReadonlyMap<string, readonly Cell[]>;
};

function reachable(position: Position, pair: EndpointPair, omit?: string) {
  const { board, paths, endpoints, occupied } = position;
  const cells = omit === pair.id ? [] : (paths.get(pair.id) ?? []);
  const [a, b] = pair.endpoints;
  const target = sameCell(cells[0] ?? a, a) ? b : a;
  const start = { cell: cells.at(-1) ?? a, previous: cells.at(-2) };
  const drawn = new Set(cells.map(cellKey));
  const available = (cell: Cell, lane: string) => {
    const owner = occupied.get(lane);
    if (owner !== undefined && owner !== omit) return false;
    return !endpoints.has(cellKey(cell)) && !drawn.has(cellKey(cell));
  };
  return canReach(board, start, target, available);
}

function canReach(
  board: NumberlinkDefinition,
  start: Step,
  target: Cell,
  available: (cell: Cell, lane: string) => boolean
) {
  const pending: Step[] = [start];
  const seen = new Set<string>();
  for (let index = 0; index < pending.length; index++) {
    const step = present(pending[index], 'current step');
    for (const cell of outgoing(board, step)) {
      if (sameCell(cell, target)) return true;
      const lane = track(board, cell, step.cell);
      if (!available(cell, lane)) continue;
      const key = forcedExit(board, step.cell, cell) ? lane + ':in' : lane;
      if (seen.has(key)) continue;
      seen.add(key);
      pending.push({ cell, previous: step.cell });
    }
  }
  return false;
}

export function checkNumberlinkPaths(
  board: NumberlinkDefinition,
  state: NumberlinkState
): PathCheck {
  const joined = new Set(connectedPairs(board, state));
  const position = {
    board,
    endpoints: endpointOwners(board),
    occupied: claimed(board, state),
    paths: new Map(state.paths.map((path) => [path.pairId, path.cells])),
  };
  for (const pair of board.pairs) {
    if (joined.has(pair.id) || reachable(position, pair)) continue;
    const redraw = state.paths.find((path) =>
      reachable(position, pair, path.pairId)
    );
    const label = board.pairs.find(
      (entry) => entry.id === redraw?.pairId
    )?.label;
    return label
      ? { kind: 'blocked', pair: pair.label, redraw: label }
      : { kind: 'blocked', pair: pair.label };
  }
  if (joined.size < board.pairs.length) return { kind: 'clear' };
  return { kind: numberlinkComplete(board, state) ? 'complete' : 'coverage' };
}
