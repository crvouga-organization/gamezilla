import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  type PuzzlePackPlayerProps,
  type PuzzlePreviewProps,
  usePuzzleLibraryNavigation,
} from '@product/game-puzzle-client/puzzle-packs-client';
import {
  ReplayControls,
  WarehousePreview,
  WarehouseReview,
  WarehouseRun,
} from '@product/sokoban-board-client/warehouse';
import {
  reviewSokobanDeadlock,
  type SokobanDeadlockReview,
} from '@product/sokoban-shared/sokoban-cues';
import { decodeSokobanBoard } from '@product/sokoban-shared/sokoban-definition';
import { squareName } from '@product/sokoban-shared/sokoban-notation';
import {
  decodeSokobanPosition,
  sokobanComplete,
} from '@product/sokoban-shared/sokoban-position';
import { sokobanReplay } from '@product/sokoban-shared/sokoban-puzzle-packs';
import type {
  SokobanBoard,
  SokobanPosition,
} from '@product/sokoban-shared/sokoban-types';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import { createSokobanSteering } from './create-sokoban-steering';
import { pushPractice, type Replay } from './sokoban-board-view';
import {
  PracticeStatus,
  SokobanDeadlockAlert,
  SokobanLive,
  WalkReview,
} from './sokoban-feedback';
import { holdToRepeat, largeBoardView, tapToStep } from './sokoban-preferences';
import { useSokobanWords } from './use-sokoban-words';

type SteeringState = ReturnType<typeof createSokobanSteering>;

function useSteeringRefusal(steering: SteeringState, disabled: () => boolean) {
  const { t } = useLingui();
  const words = useSokobanWords();
  return () => {
    if (disabled() && steering.queueOverflow())
      return {
        reason: t`Not added: four moves waiting.`,
        dataSet: { testid: 'sokoban-saving', state: 'full' },
      };
    const refused = steering.refusal();
    return refused === null
      ? undefined
      : {
          reason: words.refusal(refused.code, refused.message),
          dataSet: { testid: 'sokoban-refusal', code: refused.code },
        };
  };
}

function useDeadlock(props: {
  tour: boolean;
  board: SokobanBoard;
  position: SokobanPosition;
  onUndo?: (() => void) | undefined;
}) {
  const review = createMemo<SokobanDeadlockReview | undefined>((previous) =>
    props.tour && props.onUndo === undefined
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

function useSokobanSteeringControls(props: {
  tour: boolean;
  board: SokobanBoard;
  position: SokobanPosition;
  disabled: boolean;
  readOnly?: boolean | undefined;
  onAction: (action: string) => void;
}) {
  const device = useSpaceSessionStatus();
  const readOnly = createMemo(
    () => props.readOnly === true || !!device?.readOnly
  );
  const steering = createSokobanSteering({
    readOnly,
    board: () => props.board,
    position: () => props.position,
    disabled: () => props.disabled,
    onAction: (action) => props.onAction(action),
  });
  const hold = holdToRepeat.use();
  const active = createMemo(() => !props.tour && !readOnly());
  return {
    readOnly,
    active,
    steering,
    steerKey: (
      direction: Parameters<typeof steering.steer>[0],
      repeated = false
    ) => {
      if (!repeated || hold()) steering.steer(direction, repeated);
    },
  };
}

function Steering(props: {
  tour: boolean;
  practice?: 'starting' | 'moving';
  board: SokobanBoard;
  position: SokobanPosition;
  disabled: boolean;
  readOnly?: boolean | undefined;
  onAction: (action: string) => void;
  onUndo?: (() => void) | undefined;
}): JSX.Element {
  const controls = useSokobanSteeringControls(props);
  const deadlock = useDeadlock(props);
  const words = useSokobanWords();
  const refusal = useSteeringRefusal(controls.steering, () => props.disabled);
  const stepOnTap = tapToStep.use();
  const boardView = largeBoardView.use();
  return (
    <>
      <Show when={!props.practice}>
        <SokobanLive
          position={props.position}
          complete={sokobanComplete(props.board, props.position)}
        />
      </Show>
      <WarehouseRun
        testId={props.practice ? 'sokoban-practice-board' : 'sokoban-board'}
        practiceAtStart={props.practice === 'starting'}
        words={words}
        board={props.board}
        pieces={props.position}
        deadlockedCrates={deadlock.crates()}
        onDirection={controls.steerKey}
        preference={boardView()}
        active={controls.active()}
        refusal={refusal()}
        tapEnabled={stepOnTap() && !controls.readOnly()}
        onDrag={controls.steering.drag}
        onTile={(index) => stepOnTap() && controls.steering.tap(index)}
      />
      <Show when={!controls.readOnly()}>
        <SokobanDeadlockAlert
          report={deadlock.report()}
          push={deadlock.push()}
          disabled={props.disabled}
          onUndo={props.onUndo}
        />
      </Show>
    </>
  );
}

/** Push every crate onto a goal, with swipes, taps or the keyboard. */
export function SokobanPlayer(props: PuzzlePackPlayerProps): JSX.Element {
  const openLibrary = usePuzzleLibraryNavigation();
  return (
    <SokobanPlayerView
      definition={props.definition}
      state={props.state}
      disabled={props.disabled}
      readOnly={props.readOnly}
      onAction={props.onAction}
      onUndo={props.onUndo}
      pathPreview={props.pathPreview}
      context={props.context}
      onReturnToLibrary={openLibrary}
    />
  );
}

function UnopenableNotice(props: {
  readonly context: PuzzlePackPlayerProps['context'];
  readonly onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const action = () => {
    const run = props.context?.kind === 'pack' && props.context.onOpenPack;
    return run ? { label: t`Pack overview`, run } : undefined;
  };
  return (
    <Alert
      severity="error"
      action={action()}
      dataSet={{ testid: 'sokoban-unreadable' }}
    >
      <Switch
        fallback={
          <Trans>This puzzle cannot be opened. Choose another puzzle.</Trans>
        }
      >
        <Match when={action()}>
          <Trans>
            This puzzle cannot be opened. Choose another in this pack.
          </Trans>
        </Match>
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
          purpose="primary"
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
  props: PuzzlePackPlayerProps & {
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
          readOnly={props.readOnly}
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
type Practice = NonNullable<ReturnType<typeof pushPractice>>;

function PracticePush(props: { drill: Practice; back: () => void }) {
  const { t } = useLingui();
  const words = useSokobanWords();
  const retry = useContinuation({ reveal: true });
  const [attempt, setAttempt] =
    createSignal<ReturnType<Practice['move']>>(null);
  const position = () => attempt()?.position ?? props.drill.initial;
  const done = () => attempt()?.kind === 'complete';
  const move = (action: string) => {
    const result = props.drill.move(position(), action);
    if (result) setAttempt(result);
    if (result?.kind === 'complete') retry.resume();
  };
  return (
    <>
      <PracticeStatus drill={props.drill} attempt={attempt()} />
      <Show
        when={!done()}
        fallback={
          <WarehousePreview
            board={{ ...props.drill.board, ...position() }}
            words={words}
          />
        }
      >
        <Steering
          tour={false}
          practice={attempt() ? 'moving' : 'starting'}
          board={props.drill.board}
          position={position()}
          disabled={false}
          onAction={move}
        />
      </Show>
      <Section purpose="navigation">
        <Action
          purpose="alternative"
          label={done() ? t`Try again` : t`Reset push`}
          continuation={retry}
          disabled={!attempt()}
          run={() => setAttempt(null)}
        />
        <Action
          purpose="alternative"
          label={t`Back to review`}
          run={props.back}
        />
      </Section>
    </>
  );
}

function PushControls(props: { frame: Frame; seek: (step: number) => void }) {
  const { t } = useLingui();
  return (
    <Section purpose="responses">
      <Action
        purpose="alternative"
        label={t`Previous push`}
        dataSet={{ testid: 'sokoban-previous-push' }}
        disabled={props.frame.previousPush === undefined}
        run={() => props.seek(props.frame.previousPush ?? props.frame.moves)}
      />
      <Action
        purpose="alternative"
        label={t`Next push`}
        dataSet={{ testid: 'sokoban-next-push' }}
        disabled={props.frame.nextPush === undefined}
        run={() => props.seek(props.frame.nextPush ?? props.frame.moves)}
      />
    </Section>
  );
}

function MoveReview(props: { replay: Replay }) {
  const { t } = useLingui();
  const words = useSokobanWords();
  const launcher = useContinuation();
  const [step, seek] = createSignal(0);
  const [practice, setPractice] = createSignal<Practice | null>(null);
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
      <WarehouseReview step={step()} practicing={practice() !== null}>
        <Show when={!practice()}>
          <Narrative
            purpose="instruction"
            update="event"
            dataSet={{ testid: 'sokoban-review-move' }}
          >
            {t`Move ${frame().moves} of ${props.replay.moves} · Pushes ${frame().pushes} of ${props.replay.pushes}`}{' '}
            {describe()}
          </Narrative>
          <WarehousePreview board={frame().board} words={words} />
          <ReplayControls index={step()} end={props.replay.moves} seek={seek} />
          <PushControls frame={frame()} seek={seek} />
          <Show when={frame().push}>
            <Action
              purpose="alternative"
              label={t`Practice this push`}
              continuation={launcher}
              run={() => setPractice(pushPractice(props.replay, step()))}
            />
          </Show>
        </Show>
        <Show when={practice()} keyed>
          {(drill) => (
            <PracticePush
              drill={drill}
              back={() => {
                setPractice(null);
                launcher.resume();
              }}
            />
          )}
        </Show>
      </WarehouseReview>
      <Show when={!practice()}>
        <WalkReview replay={props.replay} step={step()} seek={seek} />
      </Show>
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

export function SokobanReview(props: PuzzlePackPlayerProps) {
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
