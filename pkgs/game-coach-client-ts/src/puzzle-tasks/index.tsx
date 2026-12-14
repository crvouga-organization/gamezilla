import { GameCommandBar } from '@pkgs/game-ui-client-ts/game-action-bar';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import type { PuzzleActionBarSlot } from '../coaching-policy';
import {
  type ActionBarSolveStatus,
  buildPuzzleActionBarPlan,
  reviewPlan,
} from '../coaching-policy';
import { type PuzzleMoveNavProps, ReviewDecisions } from '../review';
import {
  type PuzzleActionBarModel,
  PuzzleActionButton,
  PuzzleSkipButton,
} from './commands';

type Review = {
  status: ActionBarSolveStatus;
  failed: boolean;
  onNext: () => void;
  onRetry: () => void;
};
type RecordActions = {
  navigation?: PuzzleMoveNavProps | undefined;
  sharing?: JSX.Element;
};
type Attempt = PuzzleActionBarModel &
  RecordActions & { returnToLatest?: JSX.Element };

function RecordNavigation(
  props: Pick<RecordActions, 'navigation'>
): JSX.Element {
  const mode = useLayoutMode();
  return (
    <Show when={mode() === 'compact' && props.navigation}>
      {(nav) => <ReviewDecisions nav={nav()} />}
    </Show>
  );
}

export function PuzzleRecord(props: {
  moves: JSX.Element;
  completedLine: JSX.Element;
}): JSX.Element {
  const mode = useLayoutMode();
  return (
    <Show when={mode() === 'wide'} fallback={props.completedLine}>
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

/** Choose the safe next action for this attempt. Older positions cannot reveal a hint. */
export function PuzzleTasks(props: Attempt): JSX.Element {
  const slots = createMemo(() =>
    buildPuzzleActionBarPlan({
      status: props.status,
      hintStage: props.hintStage,
      canGoForward: props.canGoForward,
    })
  );
  const actions = (): ActionSlot[] =>
    slots().filter((slot): slot is ActionSlot => slot.id !== 'skip');
  const skip = () => skipSlotOf(slots());
  const lead = (): ActionSlot | undefined =>
    actions().find(
      (slot) =>
        (slot.id === 'retry' && slot.type === 'button') || slot.id === 'next'
    );
  const rest = (): ActionSlot[] => {
    const promoted = lead();
    return actions().filter((slot) => slot !== promoted);
  };
  return (
    <GameCommandBar
      primary={
        <Show when={lead()} keyed>
          {(slot) => <PuzzleActionButton slot={slot} model={props} fullWidth />}
        </Show>
      }
    >
      <Section purpose="playCommands" testId="chess-puzzle-action-row">
        <For each={rest()}>
          {(slot) => <PuzzleActionButton slot={slot} model={props} />}
        </For>
        <Show when={skip()}>
          {(slot) => (
            <PuzzleSkipButton
              disabled={slot().disabled}
              onSkip={props.onSkip}
            />
          )}
        </Show>
        <RecordNavigation navigation={props.navigation} />
        {props.returnToLatest}
        {props.sharing}
      </Section>
    </GameCommandBar>
  );
}

function ReviewAction(props: {
  attempt: Review;
  retry: boolean;
  lead: boolean;
}): JSX.Element {
  return (
    <Action
      scope={props.lead ? 'step' : 'command'}
      purpose={props.lead ? 'primary' : 'alternative'}
      label={
        <Show
          when={props.retry}
          fallback={
            <Show when={props.lead} fallback={<Trans>Next</Trans>}>
              <Trans>Next puzzle</Trans>
            </Show>
          }
        >
          <Trans>Retry</Trans>
        </Show>
      }
      task={props.retry ? 'retry' : 'advance'}
      run={() =>
        props.retry ? props.attempt.onRetry() : props.attempt.onNext()
      }
      dataSet={{
        testid: props.retry
          ? 'chess-puzzle-action-retry'
          : 'chess-puzzle-summary-next',
      }}
    />
  );
}

/** An attempt that still counts as a failure offers a clean retry first. */
export function PuzzleReview(props: Review & RecordActions): JSX.Element {
  const plan = createMemo(() => reviewPlan(props.status, props.failed));
  return (
    <GameCommandBar
      primary={
        <Show when={plan().repeatFirst || plan().next}>
          <ReviewAction attempt={props} retry={plan().repeatFirst} lead />
        </Show>
      }
    >
      <Show when={plan().repeatFirst ? plan().next : plan().retry}>
        <ReviewAction
          attempt={props}
          retry={!plan().repeatFirst}
          lead={false}
        />
      </Show>
      <RecordNavigation navigation={props.navigation} />
      {props.sharing}
    </GameCommandBar>
  );
}
