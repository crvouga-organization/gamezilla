import {
  type CompanionPrompt,
  Guidance,
} from '@platform/game-companion-client/guidance';
import {
  Achievement,
  type LessonResult,
} from '@platform/game-ui-client/game-result/completion';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { LessonStep } from './lesson';

export function PracticeNext(props: {
  readonly courseComplete: boolean;
  readonly onNext: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="primary"
      scope="step"
      label={props.courseComplete ? t`View syllabus` : t`Next lesson`}
      task="continue-lesson"
      run={props.onNext}
      dataSet={{ testid: 'practice-next' }}
    />
  );
}

export function PracticeSecondaryActions(props: {
  readonly complete: boolean;
  readonly courseComplete: boolean;
  readonly retryLabel?: string | undefined;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={!props.complete || !props.courseComplete}>
        <Action
          scope="choice"
          purpose="alternative"
          label={t`Syllabus`}
          task="list"
          dataSet={{ testid: 'practice-syllabus' }}
          run={props.onLeave}
        />
      </Show>
      <Action
        scope="choice"
        purpose="alternative"
        label={
          props.retryLabel ?? (props.complete ? t`Restart` : t`Restart lesson`)
        }
        task="restart"
        dataSet={{ testid: 'practice-retry' }}
        run={props.onRetry}
      />
    </>
  );
}

function LessonCompleteAlerts(props: {
  readonly visible: boolean;
  readonly onRetrySave: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.visible}>
      <Section purpose="actions">
        <Alert severity="warning">
          <Trans>Progress could not be saved.</Trans>
        </Alert>
        <Action
          purpose="alternative"
          label={t`Retry saving progress`}
          run={props.onRetrySave}
          dataSet={{ testid: 'practice-retry-save' }}
        />
      </Section>
    </Show>
  );
}

function LessonCompleteActions(props: {
  readonly open: boolean;
  readonly watching: boolean;
  readonly courseComplete: boolean;
  readonly retryLabel?: string | undefined;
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
        <Section purpose="heading">
          <PracticeSecondaryActions
            complete
            courseComplete={props.courseComplete}
            retryLabel={props.retryLabel}
            onRetry={props.onRetry}
            onLeave={props.onLeave}
          />
        </Section>
      </Show>
    </Show>
  );
}

type LessonCompleteProps = {
  readonly state: LessonResult;
  readonly prompt: CompanionPrompt | undefined;
  readonly title: string;
  readonly step: LessonStep;
  readonly index: number;
  readonly total: number;
  readonly courseComplete: boolean;
  readonly watching: boolean;
  readonly saveFailed: boolean;
  readonly onRetrySave: () => void;
  readonly onNext: () => void;
  readonly retryLabel?: string | undefined;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
};

export function LessonCompleteDialog(props: LessonCompleteProps): JSX.Element {
  const { t } = useLingui();
  const heading = () =>
    props.courseComplete ? t`Course complete!` : t`Lesson complete!`;
  const progress = () =>
    t`${props.title} · Lesson ${props.index + 1} of ${props.total}`;
  return (
    <Achievement
      activity="lesson"
      state={props.state}
      courseComplete={props.courseComplete}
      title={heading()}
      progress={progress()}
      testId="practice-complete-dialog"
      feedback={
        <Guidance
          purpose="completion"
          prompt={props.prompt}
          message={props.step.success()}
        />
      }
      alerts={
        <LessonCompleteAlerts
          visible={props.state.open() && !props.watching && props.saveFailed}
          onRetrySave={props.onRetrySave}
        />
      }
      next={
        <Show when={props.state.open() && !props.watching}>
          <PracticeNext
            courseComplete={props.courseComplete}
            onNext={props.onNext}
          />
        </Show>
      }
      alternatives={
        <LessonCompleteActions
          open={props.state.open()}
          watching={props.watching}
          courseComplete={props.courseComplete}
          retryLabel={props.retryLabel}
          onRetry={props.onRetry}
          onLeave={props.onLeave}
        />
      }
    />
  );
}
