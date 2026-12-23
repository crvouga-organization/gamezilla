import {
  applySokobanMove,
  decodeSokobanAction,
  encodeSokobanAction,
  walkingRoute,
} from '@product/sokoban-shared/sokoban-position';
import { solveSokobanByPushes } from '@product/sokoban-shared/sokoban-push-solver';
import type {
  SokobanBoard,
  SokobanDirection,
  SokobanPosition,
} from '@product/sokoban-shared/sokoban-types';
import { isStandable } from '@product/sokoban-shared/sokoban-types';
import { useGameCuePort } from '@platform/turn-game-client/game-cue-port';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';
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
  const [refusal, setRefusal] = createSignal((): Refusal | null => {
    args.position();
    return null;
  });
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
  createEffect(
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

function createWalking(
  args: Steering,
  attempt: (direction: SokobanDirection) => void,
  onBlocked: () => void
) {
  let walk: SokobanDirection[] = [];
  let expected = 0;
  let layout: SokobanBoard | undefined;
  function continueWalk() {
    const next = walk.shift();
    if (!next) return;
    expected = args.position().moves + 1;
    attempt(next);
  }
  createEffect(
    () =>
      [
        args.position(),
        args.disabled(),
        args.readOnly?.(),
        args.board(),
      ] as const,
    ([position, disabled, readOnly, board]) => {
      if (!walk.length || disabled) return;
      if (readOnly || layout !== board || position.moves !== expected) {
        walk = [];
        return;
      }
      untrack(continueWalk);
    }
  );
  function walkTo(index: number, crate?: number) {
    if (args.disabled() || args.readOnly?.()) return;
    const board = args.board();
    layout = board;
    const position = args.position();
    const start = position.worker.y * board.width + position.worker.x;
    walk = routeTo(board, position, index, crate);
    if ((index !== start || crate !== undefined) && walk.length === 0) {
      onBlocked();
      return;
    }
    continueWalk();
  }
  return {
    walkTo,
    drag: (from: number, to: number) => {
      const width = args.board().width;
      const crates = args.position().crates;
      if (!crates.some((c) => c.y * width + c.x === from)) return false;
      walkTo(to, from);
      return true;
    },
    cancel: () => {
      walk = [];
    },
  };
}

function routeTo(
  board: SokobanBoard,
  position: SokobanPosition,
  target: number,
  from?: number
): SokobanDirection[] {
  const at = (cell: SokobanPosition['worker']) => cell.y * board.width + cell.x;
  const boxes = new Set(position.crates.map(at));
  const open = (i: number) =>
    isStandable(board.squares[i] ?? null) && !boxes.has(i);
  if (from === undefined)
    return walkingRoute(board.width, at(position.worker), target, open);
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
      crates: [cellOf(board, from)],
    },
    { maxExpansions: 1600 }
  );
  if (result.status !== 'solved') return [];
  return result.moves.split('').flatMap((move) => {
    const action = decodeSokobanAction(move);
    return action.valid ? [action.value] : [];
  });
}
