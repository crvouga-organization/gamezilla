import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyMemo,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { BoardMove } from '@product/quoridor-board-client/position';
import {
  decodeQuoridor,
  playQuoridor,
} from '@product/quoridor-shared/quoridor';
import {
  type Quoridor,
  quoridorCellName,
} from '@product/quoridor-shared/quoridor-geometry';
import { type Accessor, createMemo, onCleanup, untrack } from 'solid-js';

function nextMove(
  before: Quoridor | undefined,
  after: Quoridor,
  training: boolean
): BoardMove | null {
  if (!before || before.mode !== after.mode) return null;
  const count = after.actions.length - before.actions.length;
  if (!matchesTurn(before, after, count, training)) return null;
  const action = after.actions[before.actions.length];
  if (!action || action === 'pass') return null;
  if (action.length === 3)
    return {
      kind: 'wall',
      anchor: action.slice(0, 2),
      horizontal: action.endsWith('h'),
    };
  const from = before.pawns[before.turn];
  return from === undefined
    ? null
    : { kind: 'pawn', from: quoridorCellName(from, before.size), to: action };
}

export function createQuoridorTransition(
  game: Accessor<Quoridor>,
  training: Accessor<boolean>
) {
  return createMemo<{ game: Quoridor; move: BoardMove | null }>((previous) => {
    const current = game();
    return {
      game: current,
      move: nextMove(previous?.game, current, training()),
    };
  });
}

function matchesTurn(
  before: Quoridor,
  after: Quoridor,
  count: number,
  training: boolean
) {
  return (
    (count === 1 || (training && count === before.pawns.length)) &&
    before.actions.every((action, index) => action === after.actions[index])
  );
}

type OptimisticQuoridorSource = {
  readonly position: string;
  readonly syncKey?: number | undefined;
  readonly interactive: boolean;
  readonly onAction: (action: string) => void;
};

export function createOptimisticQuoridor(source: OptimisticQuoridorSource) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const position = createMemo(() => source.position);
  const baseGame = createMemo(() => decodeQuoridor(position()));
  const [optimistic, setOptimistic] = createSteadySignal(
    () => [source.position, source.syncKey, source.interactive],
    (): Quoridor | null => null
  );
  let stopCommit = (): void => undefined;
  onCleanup(() => stopCommit());
  const game = createSteadyMemo(() => optimistic() ?? baseGame());
  const interactive = createMemo(
    () => source.interactive && optimistic() === null
  );
  const deliver = (action: string): void => {
    source.onAction(action);
  };
  const commitAction = (action: string): void => {
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      deliver(action);
      return;
    }
    const next = playQuoridor(game(), action);
    if (next === null) {
      deliver(action);
      return;
    }
    setOptimistic(next);
    stopCommit();
    stopCommit = afterPaint(frame, timers, () => {
      stopCommit = () => undefined;
      if (untrack(optimistic) === next) deliver(action);
    });
  };
  return { game, interactive, commitAction };
}
