import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import {
  type CompanionPrompt,
  Guidance,
} from '@product/game-companion-client/guidance';
import {
  Achievement,
  type LessonResult,
} from '@product/game-ui-client/game-result/completion';

import type { LessonAttempt } from '@product/spaces-shared/games';
import type { JSX } from '@solidjs/web';
import { createContext, Show, useContext } from 'solid-js';
import type { LessonStep } from './lesson';

export function useRetryLabel(
  lesson: () => {
    readonly step: LessonStep;
    readonly attempt: LessonAttempt;
  }
) {
  const { t } = useLingui();
  return () => {
    const { step, attempt } = lesson();
    if (!step.challenge) return undefined;
    if (attempt.hint) return t`Retry without hints`;
    if (attempt.retries > 0) return t`Retry without mistakes`;
    return undefined;
  };
}

export function PracticeNext(props: {
  readonly courseComplete: boolean;
  readonly onNext: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="primary"
      scope="step"
      label={props.courseComplete ? t`Done` : t`Next lesson`}
      task="continue-lesson"
      run={props.onNext}
      dataSet={{ testid: 'practice-next' }}
    />
  );
}

export const LessonPlayContext = createContext<{
  readonly resume: boolean | 'search' | 'result';
  readonly play: () => void;
} | null>(null);

export function PracticeSecondaryActions(props: {
  readonly complete: boolean;
  readonly courseComplete: boolean;
  readonly retryLabel?: string | undefined;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContext(LessonPlayContext);
  return (
    <>
      <Show when={game?.resume || props.complete ? game : undefined}>
        {(offer) => (
          <Action
            scope="choice"
            purpose="alternative"
            label={
              offer().resume === 'search'
                ? t`Back to search`
                : offer().resume === 'result'
                  ? t`Back to results`
                  : offer().resume
                    ? t`Back to game`
                    : t`Easy game`
            }
            task="play"
            run={offer().play}
            dataSet={{ testid: 'practice-play' }}
          />
        )}
      </Show>
      <Show when={!props.complete || !props.courseComplete}>
        <Action
          scope="choice"
          purpose="alternative"
          label={t`All lessons`}
          task="list"
          dataSet={{ testid: 'practice-syllabus' }}
          run={props.onLeave}
        />
      </Show>
      <Action
        scope="choice"
        purpose="alternative"
        label={
          props.retryLabel ??
          (props.complete ? t`Try again` : t`Restart lesson`)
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

type LessonCompleteProps = {
  readonly state: LessonResult;
  readonly prompt: CompanionPrompt | undefined;
  readonly title: string;
  readonly step: LessonStep;
  readonly index: number;
  readonly total: number;
  readonly courseComplete: boolean;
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
          visible={props.state.open() && props.saveFailed}
          onRetrySave={props.onRetrySave}
        />
      }
      next={
        <Show when={props.state.open()}>
          <PracticeNext
            courseComplete={props.courseComplete}
            onNext={props.onNext}
          />
        </Show>
      }
      alternatives={
        <Show when={props.state.open()}>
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
      }
    />
  );
}
