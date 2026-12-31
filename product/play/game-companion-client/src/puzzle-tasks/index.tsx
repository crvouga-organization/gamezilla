import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { GameCommandBar } from '@product/game-ui-client/game-action-bar';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import {
  type ActionBarSolveStatus,
  type BarCommandId,
  buildPuzzleActionBarPlan,
  type PuzzleActionBarSlot,
  reviewPlan,
} from '../companion-policy';
import type { PuzzleMoveNavProps } from '../review';
import {
  type PuzzleActionBarModel,
  PuzzleActionButton,
  PuzzleSkipButton,
  useRetryWords,
} from './commands';
import {
  FittedRow,
  LatestCommand,
  type Placement,
  ShareCommand,
  STEP_IDS,
  StepCommand,
  useSeparatePuzzleMoves,
} from './fitted-row';

export { PuzzleFinish } from '../puzzle-finish';

type Review = {
  status: ActionBarSolveStatus;
  failed: boolean;
  nextLabel?: string | undefined;
  onNext: () => void;
  onRetry: () => void;
};
type RecordActions = {
  /** Stepping through the played line; drawn on the row unless the line has its own. */
  navigation?: PuzzleMoveNavProps | undefined;
  /** Copy a link to this puzzle. */
  onShare?: (() => void) | undefined;
};
type Attempt = PuzzleActionBarModel & RecordActions;

export function PuzzleRecord(props: {
  moves: JSX.Element;
  playedLine: JSX.Element;
}): JSX.Element {
  const separateMoves = useSeparatePuzzleMoves();
  return (
    <Show when={separateMoves()} fallback={props.playedLine}>
      {props.moves}
    </Show>
  );
}

type ActionSlot = Exclude<PuzzleActionBarSlot, { id: 'skip' }>;

function skipSlotOf(
  slots: readonly PuzzleActionBarSlot[]
): Extract<PuzzleActionBarSlot, { id: 'skip' }> | undefined {
  return slots.find(
    (slot): slot is Extract<PuzzleActionBarSlot, { id: 'skip' }> =>
      slot.id === 'skip'
  );
}

function closing(run: () => void, done: () => void): () => void {
  return () => {
    done();
    run();
  };
}

function closingModel(
  model: PuzzleActionBarModel,
  done: () => void
): PuzzleActionBarModel {
  return {
    get status() {
      return model.status;
    },
    get hintStage() {
      return model.hintStage;
    },
    get ideaShown() {
      return model.ideaShown;
    },
    get canGoForward() {
      return model.canGoForward;
    },
    onHint: closing(() => model.onHint(), done),
    onSolution: closing(() => model.onSolution(), done),
    onRetry: closing(() => model.onRetry(), done),
    onSkip: closing(() => model.onSkip(), done),
    onNext: closing(() => model.onNext(), done),
  };
}

function useRecordIds(
  props: RecordActions & { canGoForward?: boolean }
): () => BarCommandId[] {
  const separateMoves = useSeparatePuzzleMoves();
  return () => [
    ...(!separateMoves() && props.navigation ? STEP_IDS : []),
    ...(props.canGoForward && props.navigation ? (['latest'] as const) : []),
    ...(props.onShare ? (['share'] as const) : []),
  ];
}

function RecordCommand(props: {
  id: BarCommandId;
  placement: Placement;
  done: () => void;
  record: RecordActions;
  result?: boolean;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.id === 'share' && props.record.onShare} keyed>
        {(onShare) => (
          <ShareCommand
            placement={props.placement}
            result={props.result === true}
            onShare={onShare}
            done={props.done}
          />
        )}
      </Match>
      <Match when={props.id === 'latest' && props.record.navigation} keyed>
        {(nav) => <LatestCommand nav={nav} done={props.done} />}
      </Match>
      <Match when={props.record.navigation} keyed>
        {(nav) => (
          <StepCommand
            id={props.id}
            placement={props.placement}
            nav={nav}
            done={props.done}
          />
        )}
      </Match>
    </Switch>
  );
}

function usePlanSlots(props: Attempt) {
  const slots = createMemo(() =>
    buildPuzzleActionBarPlan({
      status: props.status,
      hintStage: props.hintStage,
      ideaShown: props.ideaShown,
      canGoForward: props.canGoForward,
    })
  );
  const actions = (): ActionSlot[] =>
    slots().filter((slot): slot is ActionSlot => slot.id !== 'skip');
  const lead = (): ActionSlot | undefined =>
    actions().find(
      (slot) =>
        (slot.id === 'retry' && slot.type === 'button') || slot.id === 'next'
    );
  return {
    lead,
    skip: () => skipSlotOf(slots()),
    rest: (): ActionSlot[] => {
      const promoted = lead();
      return actions().filter((slot) => slot !== promoted);
    },
  };
}

function TaskCommand(props: {
  id: BarCommandId;
  placement: Placement;
  done: () => void;
  attempt: Attempt;
  plan: ReturnType<typeof usePlanSlots>;
}): JSX.Element {
  const model = (): PuzzleActionBarModel =>
    props.placement === 'menu'
      ? closingModel(props.attempt, props.done)
      : props.attempt;
  return (
    <Switch
      fallback={
        <RecordCommand
          id={props.id}
          placement={props.placement}
          done={props.done}
          record={props.attempt}
        />
      }
    >
      <Match
        when={props.plan.rest().find((slot) => slot.id === props.id)}
        keyed
      >
        {(slot) => <PuzzleActionButton slot={slot} model={model()} />}
      </Match>
      <Match when={props.id === 'skip' && props.plan.skip()} keyed>
        {(slot) => (
          <PuzzleSkipButton
            disabled={slot.disabled}
            onSkip={() => model().onSkip()}
          />
        )}
      </Match>
    </Switch>
  );
}

/** Choose the safe next action for this attempt. Older positions cannot reveal a hint. */
export function PuzzleTasks(props: Attempt): JSX.Element {
  const plan = usePlanSlots(props);
  const recordIds = useRecordIds(props);
  const ids = (): BarCommandId[] => [
    ...plan.rest().map((slot) => slot.id),
    ...(plan.skip() ? (['skip'] as const) : []),
    ...recordIds(),
  ];
  return (
    <GameCommandBar
      primary={
        <Show when={plan.lead()} keyed>
          {(slot) => <PuzzleActionButton slot={slot} model={props} fullWidth />}
        </Show>
      }
    >
      <Section purpose="playCommands" testId="puzzle-feed-action-row">
        <FittedRow
          ids={ids()}
          primary={plan.lead() !== undefined}
          render={(id, placement, done) => (
            <TaskCommand
              id={id}
              placement={placement}
              done={done}
              attempt={props}
              plan={plan}
            />
          )}
        />
      </Section>
    </GameCommandBar>
  );
}

function ReviewAction(props: {
  attempt: Pick<Review, 'onNext' | 'onRetry' | 'nextLabel'>;
  retry: boolean;
  lead: boolean;
}): JSX.Element {
  const words = useRetryWords();
  return (
    <Action
      scope={props.lead ? 'step' : 'command'}
      purpose={props.lead ? 'primary' : 'alternative'}
      name={props.retry ? words(props.lead).name : undefined}
      label={
        <Show
          when={props.retry}
          fallback={props.attempt.nextLabel ?? <Trans>Next puzzle</Trans>}
        >
          {words(props.lead).label}
        </Show>
      }
      task={props.retry ? 'retry' : 'advance'}
      run={() =>
        props.retry ? props.attempt.onRetry() : props.attempt.onNext()
      }
      dataSet={{
        testid: props.retry
          ? 'puzzle-feed-action-retry'
          : 'puzzle-feed-summary-next',
      }}
    />
  );
}

function ReviewCommand(props: {
  id: BarCommandId;
  placement: Placement;
  done: () => void;
  review: Review & RecordActions;
}): JSX.Element {
  const attempt: Pick<Review, 'onNext' | 'onRetry' | 'nextLabel'> = {
    get nextLabel() {
      return props.review.nextLabel;
    },
    onNext: () => {
      props.done();
      props.review.onNext();
    },
    onRetry: () => {
      props.done();
      props.review.onRetry();
    },
  };
  return (
    <Show
      when={props.id === 'retry' || props.id === 'next'}
      fallback={
        <RecordCommand
          id={props.id}
          placement={props.placement}
          done={props.done}
          result
          record={props.review}
        />
      }
    >
      <ReviewAction
        attempt={attempt}
        retry={props.id === 'retry'}
        lead={false}
      />
    </Show>
  );
}

/** An attempt that still counts as a failure offers a clean retry first. */
export function PuzzleReview(props: Review & RecordActions): JSX.Element {
  const plan = createMemo(() => reviewPlan(props.status, props.failed));
  const second = (): 'retry' | 'next' | undefined => {
    if (plan().repeatFirst) return plan().next ? 'next' : undefined;
    return plan().retry ? 'retry' : undefined;
  };
  const recordIds = useRecordIds(props);
  const ids = (): BarCommandId[] => {
    const alternative = second();
    return [...(alternative ? [alternative] : []), ...recordIds()];
  };
  const primary = (): boolean => plan().repeatFirst || plan().next;
  return (
    <GameCommandBar
      primary={
        <Show when={primary()}>
          <ReviewAction attempt={props} retry={plan().repeatFirst} lead />
        </Show>
      }
    >
      <FittedRow
        ids={ids()}
        primary={primary()}
        render={(id, placement, done) => (
          <ReviewCommand
            id={id}
            placement={placement}
            done={done}
            review={props}
          />
        )}
      />
    </GameCommandBar>
  );
}
