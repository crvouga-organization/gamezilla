import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type {
  ActionBarHintStage as HintStage,
  PuzzleActionBarSlot,
  ActionBarSolveStatus as SolveStatus,
} from '../companion-policy';

export type PuzzleActionBarModel = {
  status: SolveStatus;
  hintStage: HintStage;
  ideaShown?: boolean | undefined;
  canGoForward: boolean;
  onHint: () => void;
  onSolution: () => void;
  onRetry: () => void;
  onSkip: () => void;
  onNext: () => void;
};

type Slot<Id extends PuzzleActionBarSlot['id']> = Extract<
  PuzzleActionBarSlot,
  { id: Id }
>;

function HintButton(props: {
  slot: Slot<'hint'>;
  hintStage: HintStage;
  onHint: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const mode = useLayoutMode();
  const revealing = (): boolean =>
    props.slot.hintLabel === 'solution' && props.hintStage === 'solution';
  const compactReveal = (): boolean => revealing() && mode() === 'compact';
  return (
    <Action
      scope="command"
      purpose="alternative"
      label={
        <Switch fallback={<Trans>Reveal move</Trans>}>
          <Match when={props.slot.hintLabel === 'hint'}>
            <Trans>Hint</Trans>
          </Match>
          <Match when={props.slot.hintLabel === 'piece'}>
            <Trans>Show piece</Trans>
          </Match>
          <Match when={compactReveal()}>
            <Trans>Reveal</Trans>
          </Match>
          <Match when={revealing()}>
            <Trans>Reveal and end attempt</Trans>
          </Match>
        </Switch>
      }
      name={compactReveal() ? t`Reveal and end attempt` : undefined}
      task={revealing() ? 'reveal' : 'hint'}
      disabled={props.slot.disabled}
      run={() => props.onHint()}
      dataSet={{ testid: 'chess-puzzle-action-hint' }}
    />
  );
}

function SolutionButton(props: {
  slot: Slot<'solution'>;
  onSolution: () => void;
  fullWidth?: boolean | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const mode = useLayoutMode();
  const compact = (): boolean => mode() === 'compact';
  return (
    <Action
      scope={props.fullWidth ? 'step' : 'command'}
      purpose="alternative"
      label={
        compact() ? (
          <Trans>Reveal</Trans>
        ) : (
          <Trans>Reveal and end attempt</Trans>
        )
      }
      name={compact() ? t`Reveal and end attempt` : undefined}
      task="reveal"
      disabled={props.slot.disabled}
      run={() => props.onSolution()}
      dataSet={{ testid: 'chess-puzzle-action-solution' }}
    />
  );
}

export function useRetryWords(): (lead: boolean) => {
  readonly label: string;
  readonly name: string | undefined;
} {
  const { t } = useLingui();
  const mode = useLayoutMode();
  return (lead) => {
    if (!lead) return { label: t`Retry`, name: undefined };
    const full = t`Try again, unrated`;
    return mode() === 'compact'
      ? { label: t`Try again`, name: full }
      : { label: full, name: undefined };
  };
}

function RetryButton(props: {
  slot: Slot<'retry'>;
  onRetry: () => void;
  fullWidth?: boolean | undefined;
}): JSX.Element {
  const prominent = (): boolean => props.slot.type === 'button';
  const words = useRetryWords();
  return (
    <Action
      scope={props.fullWidth ? 'step' : 'command'}
      purpose={prominent() ? 'primary' : 'alternative'}
      label={words(prominent()).label}
      name={words(prominent()).name}
      task="retry"
      disabled={props.slot.type === 'action' && props.slot.disabled}
      run={() => props.onRetry()}
      dataSet={{ testid: 'chess-puzzle-action-retry' }}
    />
  );
}

function NextButton(props: {
  onNext: () => void;
  fullWidth?: boolean | undefined;
}): JSX.Element {
  return (
    <Action
      purpose="primary"
      scope={props.fullWidth ? 'step' : 'command'}
      label={
        <Show when={props.fullWidth === true} fallback={<Trans>Next</Trans>}>
          <Trans>Next puzzle</Trans>
        </Show>
      }
      task="advance"
      run={() => props.onNext()}
      dataSet={{ testid: 'chess-puzzle-action-next' }}
    />
  );
}

/** One slot of the plan as its button; Skip is drawn after them. */
export function PuzzleActionButton(props: {
  slot: Exclude<PuzzleActionBarSlot, { id: 'skip' }>;
  model: PuzzleActionBarModel;
  /** The one thing to do now, on a row of its own. */
  fullWidth?: boolean | undefined;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.slot.id === 'hint' && props.slot} keyed>
        {(slot) => (
          <HintButton
            slot={slot}
            hintStage={props.model.hintStage}
            onHint={props.model.onHint}
          />
        )}
      </Match>
      <Match when={props.slot.id === 'solution' && props.slot} keyed>
        {(slot) => (
          <SolutionButton
            slot={slot}
            onSolution={props.model.onSolution}
            fullWidth={props.fullWidth}
          />
        )}
      </Match>
      <Match when={props.slot.id === 'retry' && props.slot} keyed>
        {(slot) => (
          <RetryButton
            slot={slot}
            onRetry={props.model.onRetry}
            fullWidth={props.fullWidth}
          />
        )}
      </Match>
      <Match when={props.slot.id === 'next'}>
        <NextButton onNext={props.model.onNext} fullWidth={props.fullWidth} />
      </Match>
    </Switch>
  );
}

/** Leaving this puzzle for the next: a quiet icon action after help. */
export function PuzzleSkipButton(props: {
  disabled: boolean;
  onSkip: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const mode = useLayoutMode();
  const compact = (): boolean => mode() === 'compact';
  return (
    <Action
      scope="command"
      purpose="alternative"
      label={compact() ? <Trans>Skip</Trans> : <Trans>Skip puzzle</Trans>}
      name={compact() ? t`Skip puzzle` : undefined}
      task="skip"
      disabled={props.disabled}
      run={() => props.onSkip()}
      dataSet={{ testid: 'chess-puzzle-action-skip' }}
    />
  );
}
