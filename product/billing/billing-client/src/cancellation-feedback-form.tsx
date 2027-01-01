import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useContinuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { ResponseField } from '@platform/ui-semantic-client/semantic-field';
import { Task } from '@platform/ui-semantic-client/semantic-section';
import { Selection } from '@platform/ui-semantic-client/semantic-selection';
import type {
  CancellationFeedback,
  CancellationReason,
} from '@product/billing-shared/cancellation-feedback';
import { CANCELLATION_COMMENT_LIMIT } from '@product/billing-shared/cancellation-feedback';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';

export type CancellationFeedbackFormProps = {
  readonly saved: CancellationFeedback | null;
  readonly online: boolean;
  readonly delivery?: 'pending' | 'confirmed' | 'rejected' | null;
  readonly loading?: boolean;
  readonly deliveryId?: string | undefined;
  readonly onDone: () => void;
  readonly onSave: (
    answer: CancellationFeedback
  ) => Promise<string> | Promise<void>;
};

type Submission = {
  readonly answer: CancellationFeedback;
  readonly mutationId: string | undefined;
};

const EMPTY: CancellationFeedback = { reason: '', comment: '' };

function matches(
  a: CancellationFeedback,
  b: CancellationFeedback | null
): boolean {
  return a.reason === b?.reason && a.comment === b.comment;
}

function useFeedbackAnswer(props: CancellationFeedbackFormProps) {
  const [draft, setDraft] = createSignal<CancellationFeedback | null>(null);
  const [submitted, setSubmitted] = createSignal<Submission | null>(null);
  const saved = () => submitted()?.answer ?? props.saved;
  const answer = () => draft() ?? saved() ?? EMPTY;
  const delivery = () => {
    const local = submitted();
    if (local === null) return props.delivery;
    if (local.mutationId === undefined || local.mutationId !== props.deliveryId)
      return 'pending';
    return props.delivery ?? 'pending';
  };
  const changed = () => !matches(answer(), saved());
  createSteadyEffect(
    () => {
      const local = submitted();
      if (!local || !matches(local.answer, props.saved)) return false;
      return local.mutationId === undefined
        ? props.delivery !== 'rejected'
        : delivery() === 'confirmed';
    },
    (observed) => {
      if (observed) setSubmitted(null);
    }
  );
  return {
    answer,
    rejected: () => delivery() === 'rejected',
    changed,
    pending: () => delivery() === 'pending',
    edit: (value: CancellationFeedback) =>
      setDraft(matches(value, saved()) ? null : value),
    submit: async () => {
      const next = answer();
      const mutationId = await props.onSave(next);
      setSubmitted({ answer: next, mutationId: mutationId ?? undefined });
      setDraft(null);
    },
  };
}

function useFeedbackEditor(props: CancellationFeedbackFormProps) {
  const { t } = useLingui();
  const feedback = useFeedbackAnswer(props);
  const done = useContinuation();
  const save = useOperation({
    inlineError: true,
    get disabled() {
      return props.loading;
    },
    operation: feedback.submit,
    onSuccess: done.resume,
    get labels() {
      return {
        idle: failed() ? t`Try again` : t`Save feedback`,
        loading: t`Saving…`,
      };
    },
  });
  const saving = () => save.phase() === 'loading';
  const failed = (): boolean =>
    save.phase() === 'error' ||
    (feedback.rejected() && !feedback.changed() && !saving());
  const settled = () => !saving() && !failed() && !feedback.changed();
  const edit = (value: CancellationFeedback) => {
    save.reset();
    feedback.edit(value);
  };
  return { feedback, done, save, saving, failed, settled, edit };
}

/** Saving optional feedback never changes the cancellation. */
export function CancellationFeedbackForm(
  props: CancellationFeedbackFormProps
): JSX.Element {
  const { t } = useLingui();
  const { feedback, done, save, saving, failed, settled, edit } =
    useFeedbackEditor(props);
  return (
    <Task dataSet={{ testid: 'billing-cancellation-feedback' }}>
      <CancellationFeedbackIntro />
      <Show when={settled()}>
        <DeliveryStatus pending={feedback.pending()} online={props.online} />
      </Show>
      <CancellationAnswerFields
        reason={feedback.answer().reason}
        comment={feedback.answer().comment}
        disabled={saving() || props.loading === true}
        onReasonChange={(reason) => edit({ ...feedback.answer(), reason })}
        onCommentChange={(comment) => edit({ ...feedback.answer(), comment })}
      />
      <Show when={failed()}>
        <Narrative
          purpose="body"
          meaning="failure"
          update="urgent"
          failure={save.error() ?? undefined}
          testId="billing-feedback-error"
        >
          <Trans>
            Couldn't save your feedback. Your answer is still here, and your
            cancellation is unchanged.
          </Trans>
        </Narrative>
      </Show>
      <Show
        when={settled()}
        fallback={
          <Action
            purpose="primary"
            operation={save}
            dataSet={{ testid: 'billing-feedback-save' }}
          />
        }
      >
        <Action
          purpose="primary"
          label={t`Done`}
          run={props.onDone}
          continuation={done}
          dataSet={{ testid: 'billing-feedback-done' }}
        />
      </Show>
    </Task>
  );
}

function CancellationFeedbackIntro(): JSX.Element {
  return (
    <>
      <Heading purpose="topic">
        <Trans>Help us improve the subscription</Trans>
      </Heading>
      <Narrative purpose="body">
        <Trans>
          Your cancellation is already arranged. Sharing a reason or comment is
          optional and will not change it.
        </Trans>
      </Narrative>
    </>
  );
}

function DeliveryStatus(props: {
  readonly pending: boolean;
  readonly online: boolean;
}): JSX.Element {
  return (
    <Narrative purpose="body" update="event" testId="billing-feedback-saved">
      <Show
        when={props.pending}
        fallback={
          <Trans>Feedback saved. Thank you for helping us improve.</Trans>
        }
      >
        <Show
          when={props.online}
          fallback={
            <Trans>
              Feedback saved on this device. It will be shared when the
              connection returns.
            </Trans>
          }
        >
          <Trans>
            Feedback saved on this device. Waiting to share it with the team.
          </Trans>
        </Show>
      </Show>
    </Narrative>
  );
}

function CancellationAnswerFields(props: {
  readonly reason: CancellationReason;
  readonly comment: string;
  readonly disabled: boolean;
  readonly onReasonChange: (value: CancellationReason) => void;
  readonly onCommentChange: (value: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <CancellationReasonSelect
        value={props.reason}
        disabled={props.disabled}
        onChange={props.onReasonChange}
      />
      <ResponseField
        label={t`Comment (optional)`}
        help={t`Please leave out payment details or other sensitive information.`}
        meaning="comment"
        value={props.comment}
        onEdit={props.onCommentChange}
        disabled={props.disabled}
        limit={CANCELLATION_COMMENT_LIMIT}
        testId="billing-feedback-comment"
      />
    </>
  );
}

function CancellationReasonSelect(props: {
  readonly value: CancellationReason;
  readonly disabled: boolean;
  readonly onChange: (value: CancellationReason) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Selection<CancellationReason>
      purpose="answer"
      label={t`Reason (optional)`}
      disabled={props.disabled}
      value={props.value}
      change={props.onChange}
      inputDataSet={{ testid: 'billing-feedback-reason' }}
      options={[
        {
          value: '',
          label: t`Prefer not to say`,
          dataSet: { testid: 'billing-feedback-option-none' },
        },
        {
          value: 'price',
          label: t`Too expensive`,
          dataSet: { testid: 'billing-feedback-option-price' },
        },
        {
          value: 'missing features',
          label: t`Missing features`,
          dataSet: { testid: 'billing-feedback-option-missing-features' },
        },
        {
          value: 'difficulty using the app',
          label: t`Difficult to use`,
          dataSet: {
            testid: 'billing-feedback-option-difficulty-using-the-app',
          },
        },
        {
          value: 'low usage',
          label: t`Not using it enough`,
          dataSet: { testid: 'billing-feedback-option-low-usage' },
        },
        {
          value: 'switching products',
          label: t`Using something else`,
          dataSet: { testid: 'billing-feedback-option-switching-products' },
        },
        {
          value: 'other',
          label: t`Another reason`,
          dataSet: { testid: 'billing-feedback-option-other' },
        },
      ]}
    />
  );
}
