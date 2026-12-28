import {
  type ActorDefinition,
  type ActorRef,
  openActor,
} from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import { defineGame } from '@product/game-session-shared/game-definition';
import { relayRoom } from './relay-room';
import { decodeSokobanAction } from './sokoban-position';
import { solveSokobanByPushes } from './sokoban-push-solver';
import {
  checkSokobanBoardSolvability,
  type SokobanBoardSolvability,
  sokobanPuzzlePacks,
} from './sokoban-puzzle-packs';
import {
  isStandable,
  type SokobanBoard,
  type SokobanDirection,
  type SokobanPosition,
} from './sokoban-types';

export const sokobanGameShared = defineGame({
  id: 'sokoban',
  own: relayRoom,
  puzzlePacks: sokobanPuzzlePacks,
});

export type SokobanCrateRouteRequest = {
  readonly kind: 'crate-route';
  readonly board: SokobanBoard;
  readonly position: SokobanPosition;
  readonly target: number;
  readonly from: number;
  readonly maxExpansions: number;
};

export type SokobanSolverRequest =
  | {
      readonly kind: 'solvability';
      readonly board: SokobanBoard;
      readonly maxExpansions: number;
    }
  | SokobanCrateRouteRequest;

export type SokobanSolverResult =
  | { readonly kind: 'solvability'; readonly result: SokobanBoardSolvability }
  | {
      readonly kind: 'crate-route';
      readonly moves: readonly SokobanDirection[];
    };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRequest(value: unknown): value is SokobanSolverRequest {
  if (!isObject(value)) return false;
  if (value['kind'] === 'solvability')
    return (
      isObject(value['board']) && typeof value['maxExpansions'] === 'number'
    );
  if (value['kind'] === 'crate-route')
    return (
      isObject(value['board']) &&
      isObject(value['position']) &&
      typeof value['target'] === 'number' &&
      typeof value['from'] === 'number' &&
      typeof value['maxExpansions'] === 'number'
    );
  return false;
}

function isResult(value: unknown): value is SokobanSolverResult {
  if (!isObject(value)) return false;
  if (value['kind'] === 'solvability') return isObject(value['result']);
  if (value['kind'] === 'crate-route') return Array.isArray(value['moves']);
  return false;
}

function solveCrateRoute(
  request: SokobanCrateRouteRequest
): readonly SokobanDirection[] {
  const { board, position, target, from, maxExpansions } = request;
  assert.positiveInteger(board.width, 'sokoban board width must be positive');
  const at = (cell: SokobanPosition['worker']) => cell.y * board.width + cell.x;
  const boxes = new Set(position.crates.map(at));
  const open = (i: number) =>
    isStandable(board.squares[i] ?? null) && !boxes.has(i);
  if (!open(target)) return [];
  boxes.delete(from);
  const squares = board.squares.map((tile, i) => {
    if (boxes.has(i)) return 'wall';
    if (i === target) return 'goal';
    return tile === 'goal' ? 'floor' : tile;
  });
  const result = solveSokobanByPushes(
    {
      ...board,
      squares,
      worker: position.worker,
      crates: [{ x: from % board.width, y: Math.floor(from / board.width) }],
    },
    { maxExpansions }
  );
  if (result.status !== 'solved') return [];
  return result.moves.split('').flatMap((move) => {
    const action = decodeSokobanAction(move);
    return action.valid ? [action.value] : [];
  });
}

function runSokobanSolver(request: SokobanSolverRequest): SokobanSolverResult {
  if (request.kind === 'solvability') {
    return {
      kind: 'solvability',
      result: checkSokobanBoardSolvability(request.board, {
        maxExpansions: request.maxExpansions,
      }),
    };
  }
  return {
    kind: 'crate-route',
    moves: solveCrateRoute(request),
  };
}

export const sokobanSolver: ActorDefinition<
  SokobanSolverRequest,
  SokobanSolverResult
> = {
  name: 'sokoban-solver',
  input: isRequest,
  output: isResult,
  create: () => runSokobanSolver,
};

function requestSolver(
  request: SokobanSolverRequest,
  onResult: (result: SokobanSolverResult) => void,
  onFail?: () => void
): () => void {
  let actor: ActorRef<SokobanSolverRequest, SokobanSolverResult>;
  try {
    actor = openActor(sokobanSolver);
  } catch {
    onFail?.();
    return () => undefined;
  }
  if (!actor.remote) {
    actor.stop();
    onResult(runSokobanSolver(request));
    return () => undefined;
  }
  let active = true;
  void actor.ask(request).then(
    (result) => {
      actor.stop();
      if (active) onResult(result);
    },
    () => {
      actor.stop();
      if (active) onFail?.();
    }
  );
  return () => {
    active = false;
    actor.stop();
  };
}

export function requestSokobanSolvability(
  board: SokobanBoard,
  maxExpansions: number,
  publish: (result: SokobanBoardSolvability | null) => void
): () => void {
  return requestSolver(
    { kind: 'solvability', board, maxExpansions },
    (reply) => {
      if (reply.kind === 'solvability') publish(reply.result);
    },
    () => publish(null)
  );
}

export function requestSokobanCrateRoute(
  args: Omit<SokobanCrateRouteRequest, 'kind'>,
  publish: (moves: readonly SokobanDirection[]) => void
): () => void {
  return requestSolver(
    { kind: 'crate-route', ...args },
    (reply) => {
      if (reply.kind === 'crate-route') publish(reply.moves);
    },
    () => publish([])
  );
}
