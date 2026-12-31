import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Operation,
  useOperation,
  useOutcome,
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
import { type Accessor, createSignal, Show, untrack } from 'solid-js';

export type CancellationFeedbackFormProps = {
  readonly saved: CancellationFeedback | null;
  readonly online: boolean;
  readonly delivery?: 'pending' | 'confirmed' | 'rejected' | null;
  readonly onSave: (answer: CancellationFeedback) => Promise<void>;
};

/** Optional feedback after cancellation; saving never controls billing actions. */
export function CancellationFeedbackForm(
  props: CancellationFeedbackFormProps
): JSX.Element {
  const [reason, setReason] = createSignal<CancellationReason>('');
  const [comment, setComment] = createSignal('');
  const [dirty, setDirty] = createSignal(false);
  createSteadyEffect(
    () => props.saved,
    (saved) => {
      if (saved === null || untrack(dirty)) return;
      setReason(saved.reason);
      setComment(saved.comment);
    }
  );
  const report = useOutcome();
  const failure = useSaveFailureText();
  const save = useSaveFeedbackButton(props, reason, comment, setDirty);
  createSteadyEffect(
    () => props.delivery === 'rejected',
    (rejected) => {
      if (!rejected) return;
      untrack(() =>
        report({
          result: 'failed',
          message: failure(),
          retry: () => void save.run(),
        })
      );
    }
  );
  return (
    <Task dataSet={{ testid: 'billing-cancellation-feedback' }}>
      <CancellationFeedbackIntro />
      <CancellationAnswerFields
        reason={reason()}
        comment={comment()}
        disabled={save.phase() === 'loading'}
        onReasonChange={(value) => {
          setDirty(true);
          setReason(value);
        }}
        onCommentChange={(value) => {
          setDirty(true);
          setComment(value);
        }}
      />
      <Action
        purpose="primary"
        operation={save}
        dataSet={{ testid: 'billing-feedback-save' }}
      />
      <CancellationFeedbackMessages
        saved={props.saved}
        dirty={dirty()}
        delivery={props.delivery}
        online={props.online}
      />
    </Task>
  );
}

function useSaveFailureText(): () => string {
  const { t } = useLingui();
  return () =>
    t`Couldn't save your feedback. Your answer is still here, and your cancellation is unchanged.`;
}

function useSaveFeedbackButton(
  props: CancellationFeedbackFormProps,
  reason: Accessor<CancellationReason>,
  comment: Accessor<string>,
  setDirty: (dirty: boolean) => void
): Operation {
  const { t } = useLingui();
  const failure = useSaveFailureText();
  return useOperation({
    operation: async () => {
      await props.onSave({ reason: reason(), comment: comment() });
      setDirty(false);
    },
    get labels() {
      return {
        idle: t`Save feedback`,
        loading: t`Saving…`,
        error: failure(),
      };
    },
  });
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

function CancellationFeedbackMessages(props: {
  readonly saved: CancellationFeedback | null;
  readonly dirty: boolean;
  readonly delivery: CancellationFeedbackFormProps['delivery'];
  readonly online: boolean;
}): JSX.Element {
  return (
    <Show
      when={
        props.saved !== null && !props.dirty && props.delivery !== 'rejected'
      }
    >
      <Narrative purpose="body" update="event" testId="billing-feedback-saved">
        <Show
          when={props.delivery === 'pending'}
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
    </Show>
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
