import {
  type PuzzlePlayerProps,
  type PuzzlePreviewProps,
  usePuzzleLibraryNavigation,
} from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import {
  decodeSokobanPosition,
  sokobanComplete,
} from '@libs/sokoban-shared-ts/sokoban-position';
import { detectSokobanDeadlock } from '@libs/sokoban-shared-ts/sokoban-push-solver';
import type {
  SokobanBoard,
  SokobanDirection,
  SokobanPosition,
} from '@libs/sokoban-shared-ts/sokoban-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  WarehousePreview,
  WarehouseRun,
} from '@pkgs/sokoban-board-client-ts/warehouse';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { createSokobanSteering } from './create-sokoban-steering';
import {
  SokobanDeadlock,
  type SokobanFeedback,
  SokobanLive,
  SokobanRefusal,
} from './sokoban-feedback';
import { holdToRepeat, largeBoardView, tapToStep } from './sokoban-preferences';
import { useSokobanWords } from './use-sokoban-words';

type SteeringState = ReturnType<typeof createSokobanSteering>;

function steeringFeedback(
  steering: SteeringState,
  disabled: boolean
): SokobanFeedback {
  const refused = steering.refusal();
  if (disabled && steering.queueOverflow()) return { kind: 'overflow' };
  if (refused) return { kind: 'refusal', ...refused };
  return null;
}

function positionStateKey(position: SokobanPosition): string {
  const crates = [...position.crates]
    .map((crate) => `${crate.x},${crate.y}`)
    .sort()
    .join(';');
  return `${position.moves}|${position.worker.x},${position.worker.y}|${crates}`;
}

function facingFromStep(
  previous: SokobanPosition['worker'],
  next: SokobanPosition['worker']
): SokobanDirection | null {
  const dx = next.x - previous.x;
  const dy = next.y - previous.y;
  if (dx === 1 && dy === 0) return 'right';
  if (dx === -1 && dy === 0) return 'left';
  if (dy === 1 && dx === 0) return 'down';
  if (dy === -1 && dx === 0) return 'up';
  return null;
}

export type SokobanTransitionCue = {
  readonly cue: 'select' | 'path-cut';
  readonly playbackRate: number;
};

export function planSokobanTransitionCues(
  undoneKeys: string[],
  transition: {
    readonly prevPos: SokobanPosition;
    readonly pos: SokobanPosition;
    readonly source: 'manual' | 'external';
    readonly wasDeadlocked: 'yes' | 'no';
    readonly nowDeadlocked: 'yes' | 'no';
  }
): readonly SokobanTransitionCue[] {
  const { prevPos, pos, source, wasDeadlocked, nowDeadlocked } = transition;
  const cues: SokobanTransitionCue[] = [];
  if (pos.moves === prevPos.moves - 1) {
    undoneKeys.push(positionStateKey(prevPos));
    cues.push({ cue: 'select', playbackRate: 0.85 });
  } else if (
    source === 'external' &&
    undoneKeys.at(-1) === positionStateKey(pos)
  ) {
    undoneKeys.pop();
    cues.push({ cue: 'select', playbackRate: 1.15 });
  } else if (source === 'manual') {
    undoneKeys.length = 0;
  }
  if (nowDeadlocked === 'yes' && wasDeadlocked === 'no') {
    cues.push({ cue: 'path-cut', playbackRate: 0.9 });
  }
  return cues;
}

function usePlayerDynamics(args: {
  readonly board: () => SokobanBoard;
  readonly position: () => SokobanPosition;
  readonly onAction: (action: string) => void;
}) {
  const cues = useGameCuePort();
  const [facing, setFacing] = createSignal<SokobanDirection>('down');
  const deadlock = createMemo(() =>
    detectSokobanDeadlock(args.board(), args.position())
  );
  const undoneKeys: string[] = [];
  let prevBoard: SokobanBoard | undefined;
  let prevPos: SokobanPosition | undefined;
  let prevDeadlocked: 'yes' | 'no' = 'no';
  let pendingManualToMoves: number | null = null;
  createEffect(
    () => [args.board(), args.position(), deadlock().deadlocked] as const,
    ([board, pos, deadlocked]) => {
      const nowDeadlocked: 'yes' | 'no' = deadlocked ? 'yes' : 'no';
      if (board !== prevBoard || prevPos === undefined) {
        prevBoard = board;
        prevPos = pos;
        prevDeadlocked = nowDeadlocked;
        undoneKeys.length = 0;
        pendingManualToMoves = null;
        setFacing('down');
        return;
      }
      if (pos === prevPos) return;
      const step =
        pos.moves === 0 && prevPos.moves > 1
          ? 'down'
          : facingFromStep(prevPos.worker, pos.worker);
      if (step !== null) setFacing(step);
      const isManual = pendingManualToMoves === pos.moves;
      pendingManualToMoves = null;
      for (const item of planSokobanTransitionCues(undoneKeys, {
        prevPos,
        pos,
        source: isManual ? 'manual' : 'external',
        wasDeadlocked: prevDeadlocked,
        nowDeadlocked,
      })) {
        cues.play(item.cue, { playbackRate: item.playbackRate });
      }
      prevPos = pos;
      prevDeadlocked = nowDeadlocked;
    }
  );
  const emitAction = (action: string): void => {
    pendingManualToMoves = args.position().moves + 1;
    args.onAction(action);
  };
  return { facing, setFacing, deadlock, emitAction };
}

function SteeringFeedback(props: {
  readonly steering: SteeringState;
  readonly disabled: boolean;
  readonly reason: ReturnType<typeof detectSokobanDeadlock>['reason'];
}): JSX.Element {
  return (
    <Show
      when={steeringFeedback(props.steering, props.disabled)}
      fallback={<SokobanDeadlock reason={props.reason} />}
    >
      {(feedback) => <SokobanRefusal feedback={feedback()} />}
    </Show>
  );
}

function Steering(props: {
  tour: boolean;
  board: SokobanBoard;
  position: SokobanPosition;
  disabled: boolean;
  onAction: (action: string) => void;
}): JSX.Element {
  const device = useSpaceSessionStatus();
  const active = createMemo(() => !props.tour && !device?.readOnly);
  const dynamics = usePlayerDynamics({
    board: () => props.board,
    position: () => props.position,
    onAction: (action) => props.onAction(action),
  });
  const steering = createSokobanSteering({
    readOnly: () => !!device?.readOnly,
    board: () => props.board,
    position: () => props.position,
    disabled: () => props.disabled,
    onAction: dynamics.emitAction,
  });
  const hold = holdToRepeat.use();
  const steerKey = (
    direction: Parameters<typeof steering.steer>[0],
    repeated = false
  ) => {
    dynamics.setFacing(direction);
    if (!repeated || hold()) steering.steer(direction, repeated);
  };
  const words = useSokobanWords();
  const stepOnTap = tapToStep.use();
  const boardView = largeBoardView.use();
  return (
    <>
      <SokobanLive
        position={props.position}
        complete={sokobanComplete(props.board, props.position)}
      />
      <WarehouseRun
        words={words}
        board={props.board}
        pieces={{ ...props.position, facing: dynamics.facing() }}
        onDirection={steerKey}
        preference={boardView()}
        active={active()}
        feedback={
          <SteeringFeedback
            steering={steering}
            disabled={props.disabled}
            reason={dynamics.deadlock().reason}
          />
        }
        tapEnabled={stepOnTap() && !device?.readOnly}
        onTile={(index) => {
          if (stepOnTap()) steering.tap(index);
        }}
      />
    </>
  );
}

/** Push every crate onto a goal, with swipes, taps or the keyboard. */
export function SokobanPlayer(props: PuzzlePlayerProps): JSX.Element {
  const openLibrary = usePuzzleLibraryNavigation();
  return (
    <SokobanPlayerView
      definition={props.definition}
      state={props.state}
      disabled={props.disabled}
      onAction={props.onAction}
      pathPreview={props.pathPreview}
      context={props.context}
      onReturnToLibrary={openLibrary}
    />
  );
}

function UnopenableNotice(props: {
  readonly context: PuzzlePlayerProps['context'];
  readonly onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Alert severity="error" dataSet={{ testid: 'sokoban-unreadable' }}>
      <Switch
        fallback={
          <Trans>This puzzle cannot be opened. Choose another puzzle.</Trans>
        }
      >
        <Match when={props.context?.kind === 'pack'}>
          <Trans>
            This puzzle cannot be opened. Choose another from Pack overview.
          </Trans>
        </Match>
        <Match when={props.context?.kind === 'playtest'}>
          <Trans>
            This draft cannot be opened. Go back to the builder to fix it.
          </Trans>
        </Match>
      </Switch>
      <Show when={props.context?.shellOffersWayOn !== true}>
        <Action
          label={t`More puzzles`}
          task="coordinates"
          run={props.onReturnToLibrary}
        />
      </Show>
    </Alert>
  );
}

/** Board presentation; navigation is supplied by the production player container. */
export function SokobanPlayerView(
  props: PuzzlePlayerProps & {
    readonly tour?: boolean;
    readonly onReturnToLibrary: () => void;
  }
): JSX.Element {
  const definition = createMemo(() => props.definition);
  const state = createMemo(() => props.state);
  const board = createMemo(() => decodeSokobanBoard(definition()));
  const input = createMemo(() => {
    const decoded = board();
    if (!decoded.valid) return null;
    const position = decodeSokobanPosition(decoded.value, state());
    return position.valid
      ? { board: decoded.value, position: position.value }
      : null;
  });
  return (
    <Show
      when={input()}
      fallback={
        <UnopenableNotice
          context={props.context}
          onReturnToLibrary={props.onReturnToLibrary}
        />
      }
    >
      {(value) => (
        <Steering
          tour={props.tour === true}
          board={value().board}
          position={value().position}
          disabled={props.disabled}
          onAction={props.onAction}
        />
      )}
    </Show>
  );
}

/** The board as built, pieces where they start; draft boards may be incomplete. */
export function SokobanPreview(props: PuzzlePreviewProps): JSX.Element {
  const { t } = useLingui();
  const words = useSokobanWords();
  const board = createMemo(() => {
    const decoded = decodeSokobanBoard(props.definition);
    return decoded.valid ? decoded.value : null;
  });
  return (
    <Show
      when={board()}
      fallback={
        <Alert
          severity="error"
          dataSet={{ testid: 'sokoban-preview-unreadable' }}
        >
          {t`This puzzle cannot be shown.`}
        </Alert>
      }
    >
      {(value) => <WarehousePreview board={value()} words={words} />}
    </Show>
  );
}
