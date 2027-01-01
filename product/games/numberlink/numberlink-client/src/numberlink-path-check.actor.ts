import {
  type ActorDefinition,
  type ActorRef,
  actorEntry,
  openActor,
} from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import { formatNotationCell } from '@product/numberlink-shared/numberlink-notation-records';
import {
  checkNumberlinkGaps,
  checkNumberlinkPaths,
  type PathCheck,
} from '@product/numberlink-shared/numberlink-path-check';
import { connectedPairs } from '@product/numberlink-shared/numberlink-state';
import {
  hasCell,
  openEdge,
  reserved,
} from '@product/numberlink-shared/numberlink-terrain';
import {
  cellKey,
  type NumberlinkDefinition,
  type NumberlinkState,
  neighbors,
} from '@product/numberlink-shared/numberlink-types';

type NumberlinkPathCheckRequest = {
  readonly definition: NumberlinkDefinition;
  readonly state: NumberlinkState;
};

type CheckedPaths =
  | PathCheck
  | NonNullable<ReturnType<typeof checkNumberlinkGaps>>
  | {
      readonly kind: 'space';
      readonly cell: string;
      readonly cellIndex: number;
    };

export type NumberlinkPathCheckResult =
  | CheckedPaths
  | { readonly kind: 'unavailable' };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRequest(value: unknown): value is NumberlinkPathCheckRequest {
  return (
    isObject(value) && isObject(value['definition']) && isObject(value['state'])
  );
}

function isResult(value: unknown): value is CheckedPaths {
  return isObject(value) && typeof value['kind'] === 'string';
}

function trappedSpace(board: NumberlinkDefinition, state: NumberlinkState) {
  assert.positiveInteger(
    board.width,
    'numberlink board width must be a positive integer'
  );
  if (board.coverage !== 'all') return null;
  const joined = new Set(connectedPairs(board, state));
  const fixed = new Set<string>();
  const taken = new Set(
    board.pairs.flatMap((pair) => pair.endpoints.map(cellKey))
  );
  for (const path of state.paths) {
    path.cells.forEach((cell, index) => {
      taken.add(cellKey(cell));
      if (!joined.has(path.pairId) && index === path.cells.length - 1) return;
      if (!hasCell(board.bridges, cell)) fixed.add(cellKey(cell));
    });
  }
  for (let i = 0; i < board.width * board.height; i++) {
    const cell = { x: i % board.width, y: Math.floor(i / board.width) };
    if (taken.has(cellKey(cell)) || reserved(board, cell)) continue;
    const edges = neighbors(board, cell).filter((next) =>
      openEdge(board, cell, next)
    );
    const available = edges.filter((next) => !fixed.has(cellKey(next)));
    if (edges.length >= 2 && available.length < 2)
      return {
        kind: 'space' as const,
        cell: formatNotationCell(cell),
        cellIndex: i,
      };
  }
  return null;
}

function evaluateNumberlinkPaths(
  definition: NumberlinkDefinition,
  state: NumberlinkState
): CheckedPaths {
  const check = checkNumberlinkPaths(definition, state);
  if (check.kind === 'coverage')
    return checkNumberlinkGaps(definition, state) ?? check;
  if (check.kind !== 'clear') return check;
  return trappedSpace(definition, state) ?? check;
}

const numberlinkPathCheck: ActorDefinition<
  NumberlinkPathCheckRequest,
  CheckedPaths
> = {
  name: 'numberlink-path-check',
  input: isRequest,
  output: isResult,
  create:
    () =>
    ({ definition, state }) =>
      evaluateNumberlinkPaths(definition, state),
};

export function requestNumberlinkPathCheck(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  publish: (result: NumberlinkPathCheckResult) => void
): () => void {
  let actor: ActorRef<NumberlinkPathCheckRequest, CheckedPaths>;
  try {
    actor = openActor(numberlinkPathCheck);
  } catch {
    publish({ kind: 'unavailable' });
    return () => undefined;
  }
  if (!actor.remote) {
    actor.stop();
    publish(evaluateNumberlinkPaths(definition, state));
    return () => undefined;
  }
  let active = true;
  void actor.ask({ definition, state }).then(
    (result) => {
      actor.stop();
      if (active) publish(result);
    },
    () => {
      actor.stop();
      if (active) publish({ kind: 'unavailable' });
    }
  );
  return () => {
    active = false;
    actor.stop();
  };
}

export default actorEntry(numberlinkPathCheck);
