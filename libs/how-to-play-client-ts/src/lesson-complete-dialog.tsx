import {
  GameResultDialog,
  type GameResultDialogState,
} from '@pkgs/game-ui-client-ts/game-session-layout';
import { GameResultCard } from '@pkgs/game-ui-client-ts/game-stage-overlay';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createFocusTarget } from '@pkgs/ui-root-client-ts/focus';
import { ArrowRightIcon, RotateCcwIcon } from '@pkgs/ui-root-client-ts/icons';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';

import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { createEffect, Show } from 'solid-js';
import type { LessonStep } from './lesson';

export function PracticeNext(props: {
  readonly last: boolean;
  readonly onNext: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const next = createFocusTarget();
  createEffect(
    () => next.mounted(),
    (mounted) => {
      if (mounted) next.focus({ preventScroll: true });
    }
  );
  return (
    <Action
      scope="step"
      label={props.last ? t`View syllabus` : t`Next lesson`}
      icon={ArrowRightIcon}
      focusTarget={next.target}
      run={props.onNext}
      dataSet={{ testid: 'practice-next' }}
    />
  );
}

export function PracticeSecondaryActions(props: {
  readonly complete: boolean;
  readonly last: boolean;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <StackHorizontal align="center" gap="sm">
      <Show when={!props.complete || !props.last}>
        <Action
          scope="choice"
          purpose="alternative"
          label={t`Syllabus`}
          dataSet={{ testid: 'practice-syllabus' }}
          run={props.onLeave}
        />
      </Show>
      <Action
        scope="choice"
        purpose="alternative"
        label={t`Restart lesson`}
        icon={RotateCcwIcon}
        dataSet={{ testid: 'practice-retry' }}
        run={props.onRetry}
      />
    </StackHorizontal>
  );
}

function LessonCompleteAlerts(props: {
  readonly visible: boolean;
  readonly onRetrySave: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.visible}>
      <StackVertical gap="sm">
        <Alert severity="warning">
          <Trans>Progress could not be saved.</Trans>
        </Alert>
        <Action
          label={t`Retry saving progress`}
          run={props.onRetrySave}
          dataSet={{ testid: 'practice-retry-save' }}
        />
      </StackVertical>
    </Show>
  );
}

function LessonCompleteActions(props: {
  readonly open: boolean;
  readonly watching: boolean;
  readonly last: boolean;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
}): JSX.Element {
  return (
    <Show when={props.open}>
      <Show
        when={!props.watching}
        fallback={
          <Narrative purpose="metadata">
            <Trans>Waiting for the host to choose the next lesson.</Trans>
          </Narrative>
        }
      >
        <PracticeSecondaryActions
          complete
          last={props.last}
          onRetry={props.onRetry}
          onLeave={props.onLeave}
        />
      </Show>
    </Show>
  );
}

type LessonCompleteProps = {
  readonly state: GameResultDialogState;
  readonly title: string;
  readonly step: LessonStep;
  readonly index: number;
  readonly total: number;
  readonly courseComplete: boolean;
  readonly watching: boolean;
  readonly saveFailed: boolean;
  readonly onRetrySave: () => void;
  readonly onNext: () => void;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
};

export function LessonCompleteDialog(props: LessonCompleteProps): JSX.Element {
  const { t } = useLingui();
  const last = () => props.index + 1 === props.total;
  const heading = () =>
    props.courseComplete ? t`Course complete!` : t`Lesson complete!`;
  const eyebrow = () =>
    t`${props.title} · Lesson ${props.index + 1} of ${props.total}`;
  return (
    <GameResultDialog
      state={props.state}
      label={props.courseComplete ? t`Course complete` : t`Lesson complete`}
      outcome={
        <GameResultCard
          tone="won"
          eyebrow={eyebrow()}
          title={heading()}
          live
          dataSet={{ testid: 'practice-complete-dialog' }}
        >
          <SpeakingAvatar
            message={props.step.success()}
            mood="pleased"
            hushed
          />
        </GameResultCard>
      }
      alerts={
        <LessonCompleteAlerts
          visible={props.state.open() && !props.watching && props.saveFailed}
          onRetrySave={props.onRetrySave}
        />
      }
      primaryAction={
        <Show when={props.state.open() && !props.watching}>
          <PracticeNext last={last()} onNext={props.onNext} />
        </Show>
      }
      actions={
        <LessonCompleteActions
          open={props.state.open()}
          watching={props.watching}
          last={last()}
          onRetry={props.onRetry}
          onLeave={props.onLeave}
        />
      }
    />
  );
}
