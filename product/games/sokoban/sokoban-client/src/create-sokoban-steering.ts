import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { requestSokobanCrateRoute } from '@product/sokoban-shared/sokoban-game';
import {
  applySokobanMove,
  encodeSokobanAction,
  walkingRoute,
} from '@product/sokoban-shared/sokoban-position';
import type {
  SokobanBoard,
  SokobanDirection,
  SokobanPosition,
} from '@product/sokoban-shared/sokoban-types';
import { isStandable } from '@product/sokoban-shared/sokoban-types';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js';
import { cellOf } from './sokoban-board-view';

const QUEUE_LIMIT = 4;
type Refusal = { readonly code: string; readonly message: string };

type Steering = {
  readonly board: Accessor<SokobanBoard>;
  readonly position: Accessor<SokobanPosition>;
  readonly disabled: Accessor<boolean>;
  readonly readOnly?: Accessor<boolean>;
  readonly onAction: (action: string) => void;
};
function adjacentStepDirection(
  board: SokobanBoard,
  worker: SokobanPosition['worker'],
  index: number
): SokobanDirection | null {
  const cell = cellOf(board, index);
  const dx = cell.x - worker.x;
  const dy = cell.y - worker.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
  if (dx === 1) return 'right';
  if (dx === -1) return 'left';
  return dy === 1 ? 'down' : 'up';
}

function createMoveQueue(
  args: Steering,
  cues: ReturnType<typeof useGameCuePort>
) {
  const [refusal, setRefusal] = createSteadySignal(
    args.position,
    (): Refusal | null => null
  );
  const [queued, setQueued] = createSignal<readonly SokobanDirection[]>([]);
  const [queueOverflow, setQueueOverflow] = createSignal(false);
  const attempt = (direction: SokobanDirection, repeated = false): void => {
    setQueueOverflow(false);
    const moved = applySokobanMove(args.board(), args.position(), direction);
    if (!moved.valid) {
      if (!repeated) cues.play('refused');
      setRefusal(moved.issues[0] ?? null);
      setQueued([]);
      return;
    }
    setRefusal(null);
    args.onAction(encodeSokobanAction(direction));
  };
  const enqueue = (direction: SokobanDirection): void => {
    if (queued().length >= QUEUE_LIMIT) {
      cues.play('refused');
      setQueueOverflow(true);
    } else setQueued((waiting) => [...waiting, direction]);
  };
  const clear = (): void => {
    setQueued([]);
    setQueueOverflow(false);
  };
  const drain = (): boolean => {
    const [next, ...rest] = queued();
    if (next === undefined) return false;
    setQueued(rest);
    attempt(next);
    return true;
  };
  return { refusal, queueOverflow, attempt, enqueue, clear, drain };
}

export function createSokobanSteering(args: Steering) {
  const cues = useGameCuePort();
  const queue = createMoveQueue(args, cues);
  const route = createWalking(args, queue.attempt, () => cues.play('refused'));
  let pendingTap: number | null = null;
  const steer = (direction: SokobanDirection, repeated = false): void => {
    pendingTap = null;
    route.cancel();
    if (args.readOnly?.()) return;
    if (!args.disabled()) queue.attempt(direction, repeated);
    else if (!repeated) queue.enqueue(direction);
  };
  const tap = (index: number) => {
    if (args.readOnly?.()) return;
    if (args.disabled()) {
      pendingTap = index;
      return;
    }
    pendingTap = null;
    const adjacent = adjacentStepDirection(
      args.board(),
      args.position().worker,
      index
    );
    if (adjacent !== null) steer(adjacent);
    else route.walkTo(index);
  };
  createSteadyEffect(
    () => [args.disabled(), args.position(), args.readOnly?.()] as const,
    ([disabled, , readOnly]) => {
      if (readOnly) {
        pendingTap = null;
        queue.clear();
        return;
      }
      if (disabled) return;
      if (untrack(queue.drain)) return;
      if (pendingTap !== null) {
        const destination = pendingTap;
        pendingTap = null;
        untrack(() => tap(destination));
      }
    }
  );
  return {
    steer,
    tap,
    drag: route.drag,
    refusal: queue.refusal,
    queueOverflow: queue.queueOverflow,
  };
}

function startCrateWalk(args: {
  readonly steering: Steering;
  readonly board: SokobanBoard;
  readonly position: SokobanPosition;
  readonly target: number;
  readonly crate: number;
  readonly apply: (moves: readonly SokobanDirection[]) => void;
}) {
  const originMoves = args.position.moves;
  return requestSokobanCrateRoute(
    {
      board: args.board,
      position: args.position,
      target: args.target,
      from: args.crate,
      maxExpansions: 1600,
    },
    (moves) => {
      if (
        args.steering.disabled() ||
        args.steering.readOnly?.() ||
        args.steering.board() !== args.board ||
        args.steering.position().moves !== originMoves
      )
        return;
      args.apply(moves);
    }
  );
}

function createWalking(
  args: Steering,
  attempt: (direction: SokobanDirection) => void,
  onBlocked: () => void
) {
  const state: WalkState = {
    walk: [],
    expected: 0,
    layout: undefined,
    cancelCrateRoute: undefined,
  };
  const stopPendingRoute = () => {
    state.cancelCrateRoute?.();
    state.cancelCrateRoute = undefined;
  };
  onCleanup(stopPendingRoute);
  const continueWalk = () => {
    const next = state.walk.shift();
    if (!next) return;
    state.expected = args.position().moves + 1;
    attempt(next);
  };
  watchWalkProgress(args, state, continueWalk);
  const walkTo = (index: number, crate?: number) =>
    beginWalk(args, state, {
      index,
      crate,
      stopPendingRoute,
      continueWalk,
      onBlocked,
    });
  return {
    walkTo,
    drag: (from: number, to: number) => {
      const width = args.board().width;
      if (!args.position().crates.some((c) => c.y * width + c.x === from))
        return false;
      walkTo(to, from);
      return true;
    },
    cancel: () => {
      stopPendingRoute();
      state.walk = [];
    },
  };
}

type WalkState = {
  walk: SokobanDirection[];
  expected: number;
  layout: SokobanBoard | undefined;
  cancelCrateRoute: (() => void) | undefined;
};

function watchWalkProgress(
  args: Steering,
  state: WalkState,
  continueWalk: () => void
) {
  createSteadyEffect(
    () =>
      [
        args.position(),
        args.disabled(),
        args.readOnly?.(),
        args.board(),
      ] as const,
    ([position, disabled, readOnly, board]) => {
      if (!state.walk.length || disabled) return;
      if (
        readOnly ||
        state.layout !== board ||
        position.moves !== state.expected
      )
        state.walk = [];
      else untrack(continueWalk);
    }
  );
}

function beginWalk(
  args: Steering,
  state: WalkState,
  step: {
    readonly index: number;
    readonly crate: number | undefined;
    readonly stopPendingRoute: () => void;
    readonly continueWalk: () => void;
    readonly onBlocked: () => void;
  }
) {
  if (args.disabled() || args.readOnly?.()) return;
  step.stopPendingRoute();
  const board = args.board();
  state.layout = board;
  const position = args.position();
  if (step.crate === undefined) {
    state.walk = walkRoute(board, position, step.index);
    const start = position.worker.y * board.width + position.worker.x;
    if (step.index !== start && state.walk.length === 0) step.onBlocked();
    else step.continueWalk();
    return;
  }
  state.walk = [];
  state.cancelCrateRoute = startCrateWalk({
    steering: args,
    board,
    position,
    target: step.index,
    crate: step.crate,
    apply(moves) {
      state.cancelCrateRoute = undefined;
      state.walk = [...moves];
      if (state.walk.length === 0) step.onBlocked();
      else step.continueWalk();
    },
  });
}

function walkRoute(
  board: SokobanBoard,
  position: SokobanPosition,
  target: number
): SokobanDirection[] {
  const at = (cell: SokobanPosition['worker']) => cell.y * board.width + cell.x;
  const boxes = new Set(position.crates.map(at));
  const open = (i: number) =>
    isStandable(board.squares[i] ?? null) && !boxes.has(i);
  return walkingRoute(board.width, at(position.worker), target, open);
}
