import {
  type PuzzlePlayerProps,
  type PuzzlePreviewProps,
  usePuzzleLibraryNavigation,
} from '@libs/game-puzzle-client-ts/puzzle-content-client';
import {
  reviewSokobanDeadlock,
  type SokobanDeadlockReview,
} from '@libs/sokoban-shared-ts/sokoban-cues';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import {
  decodeSokobanPosition,
  sokobanComplete,
} from '@libs/sokoban-shared-ts/sokoban-position';
import { sokobanReplay } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import {
  type SokobanBoard,
  type SokobanPosition,
  squareName,
} from '@libs/sokoban-shared-ts/sokoban-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  WarehousePreview,
  WarehouseRun,
} from '@pkgs/sokoban-board-client-ts/warehouse';
import { Action, Command } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import { createSokobanSteering } from './create-sokoban-steering';
import type { Replay } from './sokoban-board-view';
import {
  SokobanDeadlockAlert,
  type SokobanFeedback,
  SokobanLive,
  SokobanRefusal,
  WalkReview,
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

function useDeadlock(props: {
  tour: boolean;
  board: SokobanBoard;
  position: SokobanPosition;
}) {
  const review = createMemo<SokobanDeadlockReview | undefined>((previous) =>
    props.tour
      ? undefined
      : reviewSokobanDeadlock(props.board, props.position, previous)
  );
  const report = createMemo(
    () => review()?.report ?? { deadlocked: false, crates: [], kind: null }
  );
  const crates = createMemo(
    () => new Set(report().crates.map((crate) => crate.crateIndex))
  );
  return { report, crates, push: () => review()?.push ?? null };
}

function Steering(props: {
  tour: boolean;
  board: SokobanBoard;
  position: SokobanPosition;
  disabled: boolean;
  onAction: (action: string) => void;
  onUndo?: (() => void) | undefined;
}): JSX.Element {
  const device = useSpaceSessionStatus();
  const active = createMemo(() => !props.tour && !device?.readOnly);
  const steering = createSokobanSteering({
    readOnly: () => !!device?.readOnly,
    board: () => props.board,
    position: () => props.position,
    disabled: () => props.disabled,
    onAction: (action) => props.onAction(action),
  });
  const deadlock = useDeadlock(props);
  const hold = holdToRepeat.use();
  const steerKey = (
    direction: Parameters<typeof steering.steer>[0],
    repeated = false
  ) => {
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
        pieces={props.position}
        deadlockedCrates={deadlock.crates()}
        onDirection={steerKey}
        preference={boardView()}
        active={active()}
        feedback={
          <SokobanRefusal
            feedback={steeringFeedback(steering, props.disabled)}
          />
        }
        tapEnabled={stepOnTap() && !device?.readOnly}
        onDrag={steering.drag}
        onTile={(index) => stepOnTap() && steering.tap(index)}
      />
      <SokobanDeadlockAlert
        report={deadlock.report()}
        push={deadlock.push()}
        disabled={props.disabled || !!device?.readOnly}
        onUndo={props.onUndo}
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
      onUndo={props.onUndo}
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
          onUndo={props.onUndo}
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

type Frame = ReturnType<Replay['frame']>;

function MoveControls(props: {
  frame: Frame;
  end: number;
  seek: (step: number) => void;
}) {
  const { t } = useLingui();
  return (
    <>
      <Section purpose="navigation">
        <Command
          intent="history"
          reviewing
          movement="start"
          label={t`Show starting board`}
          disabled={props.frame.moves === 0}
          run={() => props.seek(0)}
        />
        <Command
          intent="history"
          reviewing
          movement="back"
          label={t`Previous move`}
          disabled={props.frame.moves === 0}
          run={() => props.seek(props.frame.moves - 1)}
        />
        <Command
          intent="history"
          reviewing
          movement="forward"
          label={t`Next move`}
          disabled={props.frame.moves === props.end}
          run={() => props.seek(props.frame.moves + 1)}
        />
        <Command
          intent="history"
          reviewing
          movement="end"
          label={t`Show finish`}
          disabled={props.frame.moves === props.end}
          run={() => props.seek(props.end)}
        />
      </Section>
      <Section purpose="responses">
        <Action
          label={t`Previous push`}
          dataSet={{ testid: 'sokoban-previous-push' }}
          disabled={props.frame.previousPush === undefined}
          run={() => props.seek(props.frame.previousPush ?? props.frame.moves)}
        />
        <Action
          label={t`Next push`}
          dataSet={{ testid: 'sokoban-next-push' }}
          disabled={props.frame.nextPush === undefined}
          run={() => props.seek(props.frame.nextPush ?? props.frame.moves)}
        />
      </Section>
    </>
  );
}

function MoveReview(props: { replay: Replay }) {
  const { t } = useLingui();
  const words = useSokobanWords();
  const [step, seek] = createSignal(0);
  const frame = createMemo(() => props.replay.frame(step()));
  const describe = () => {
    const { moves, push, board } = frame();
    if (!moves) return t`Starting board`;
    if (!push) return t`Walked to ${squareName(board.worker)}.`;
    const { from, to, leftGoal, reachedGoal } = push;
    if (leftGoal && reachedGoal)
      return t`Pushed a crate from goal ${from} to goal ${to}.`;
    if (leftGoal) return t`Pushed a crate off goal ${from} to ${to}.`;
    if (reachedGoal) return t`Pushed a crate from ${from} onto goal ${to}.`;
    return t`Pushed a crate from ${from} to ${to}.`;
  };
  return (
    <Section purpose="sequence">
      <Narrative
        purpose="instruction"
        update="event"
        dataSet={{ testid: 'sokoban-review-move' }}
      >
        {t`Move ${frame().moves} of ${props.replay.moves} · Pushes ${frame().pushes} of ${props.replay.pushes}`}{' '}
        {describe()}
      </Narrative>
      <WarehousePreview board={frame().board} words={words} />
      <MoveControls frame={frame()} end={props.replay.moves} seek={seek} />
      <WalkReview replay={props.replay} step={step()} seek={seek} />
    </Section>
  );
}

function ReviewButton(props: { replay: Replay }) {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Action
        task="review"
        scope="item"
        purpose="alternative"
        opens="dialog"
        label={t`Review moves`}
        dataSet={{ testid: 'sokoban-review' }}
        run={() => setOpen(true)}
      />
      <Surface
        purpose="review"
        visible={open()}
        onClose={() => setOpen(false)}
        title={t`Your solution`}
        closeDataSet={{ testid: 'sokoban-review-close' }}
      >
        <Show when={open()}>
          <MoveReview replay={props.replay} />
        </Show>
      </Surface>
    </>
  );
}

export function SokobanReview(props: PuzzlePlayerProps) {
  const replay = createMemo(() =>
    props.disabled || props.context?.kind === 'playtest'
      ? null
      : sokobanReplay(props.definition, props.state, props.actions)
  );
  return (
    <Show when={replay()} keyed>
      {(solution) => <ReviewButton replay={solution} />}
    </Show>
  );
}
