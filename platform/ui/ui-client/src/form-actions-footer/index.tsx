import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { children, createMemo, Show } from 'solid-js';
import { Button } from '../button/index';
import type { ButtonIntent } from '../button-face';
import { ValidationMessage } from '../form-field/index';
import type { MutationCompletion } from '../mutation-lifecycle';
import {
  explanationOf,
  MutationOutcomeUnknownError,
} from '../mutation-outcome-unknown-error';
import { useLayoutMode } from '../use-layout-mode';
import {
  type UseMutationButtonResult,
  useMutationButton,
} from '../use-mutation-button/index';

type FormSubmitAction = {
  label: JSX.Element;
  operation: () => MutationCompletion;
  loadingLabel?: JSX.Element | undefined;
  successLabel?: string | undefined;
  errorLabel?: string | undefined;
  onSuccess?: (() => void) | undefined;
  onError?: ((error: Error) => void) | undefined;
  disabled?: boolean | undefined;
  intent?: ButtonIntent | undefined;
  dataSet?: ComponentDataSet | undefined;
};

type FormCancelAction = {
  label: JSX.Element;
  onClick: () => void;
  disabled?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

export type FormActionsFooterProps = {
  submit: FormSubmitAction;
  /** Optional secondary action (omit for save-only forms). */
  cancel?: FormCancelAction | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

export function useFormActions(
  props: FormActionsFooterProps
): UseMutationButtonResult {
  const submit = createMemo(() => props.submit);
  return useMutationButton({
    operation: () => submit().operation(),
    inlineError: true,
    labels: {
      get idle() {
        return submit().label;
      },
      get loading() {
        return submit().loadingLabel;
      },
      get success() {
        return submit().successLabel;
      },
      get error() {
        return submit().errorLabel;
      },
    },
    onSuccess: () => submit().onSuccess?.(),
    onError: (error) => submit().onError?.(error),
    get disabled() {
      return submit().disabled;
    },
  });
}

/**
 * `FormActionsFooter` -- the canonical Save / Cancel row for screen forms.
 *
 * Lives in the screen's `footer` slot, never in the header or the form body:
 * pinned to the bottom of a phone, directly after the form on wide layouts.
 * The submit button runs the mutation through {@link useMutationButton}.
 * Save failures stay above the controls so the draft can be corrected and
 * submitted again. After success, use Cancel (or breadcrumbs) to navigate
 * away.
 *
 * The primary action comes first in reading and tab order. On phones
 * (compact) it is a full-width pill pinned where the thumb is, with Cancel
 * full width under it; on wide layouts the two share one row, the primary on
 * the right.
 *
 * @example
 * ```tsx
 * <FormActionsFooter
 *   cancel={{ label: t`Cancel`, onClick: () => navigate(-1) }}
 *   submit={{
 *     label: t`Save`,
 *     loadingLabel: t`Saving…`,
 *     successLabel: t`Saved`,
 *     errorLabel: t`Couldn't save`,
 *     operation: save,
 *     disabled: !dirty(),
 *   }}
 * />
 * ```
 */
export function FormActionsFooter(props: FormActionsFooterProps): JSX.Element {
  const mutation = useFormActions(props);
  return (
    <FormActionsFooterView
      {...props}
      mutation={mutation}
      submitMode="command"
    />
  );
}

function FormSaveError(props: {
  submit: FormSubmitAction;
  mutation: UseMutationButtonResult;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={
        props.mutation.phase() === 'error' &&
        !(props.mutation.error() instanceof MutationOutcomeUnknownError)
      }
    >
      <div role="alert">
        <ValidationMessage>
          {explanationOf(props.mutation.error()) ??
            props.submit.errorLabel ??
            t`Couldn't save`}
        </ValidationMessage>
      </div>
    </Show>
  );
}

type FormActionsFooterViewProps = FormActionsFooterProps & {
  mutation: UseMutationButtonResult;
  submitMode: 'form' | 'command';
  /** The form above is not complete yet. On wide layouts the row follows it, so until then it keeps its room without being offered. */
  withheld?: boolean | undefined;
};

/** Controlled footer: native forms submit through their owning form event. */
export function FormActionsFooterView(
  props: FormActionsFooterViewProps
): JSX.Element {
  const mode = useLayoutMode();
  const compact = (): boolean => mode() !== 'wide';
  const withheld = (): boolean => !compact() && props.withheld === true;
  return (
    <div class={['box gap-2', { invisible: withheld() }]}>
      <FormSaveError submit={props.submit} mutation={props.mutation} />
      <div
        class={[
          'box gap-2',
          {
            'flex-col items-stretch': compact(),
            'flex-row-reverse': !compact(),
          },
        ]}
        {...dataAttrs({
          component: 'FormActionsFooter',
          layout: compact() ? 'stacked' : 'row',
          ...props.dataSet,
        })}
      >
        <Button
          {...props.mutation.buttonProps}
          type="submit"
          onClick={
            props.submitMode === 'command'
              ? props.mutation.buttonProps.onClick
              : undefined
          }
          intent={props.submit.intent ?? 'primary'}
          flex={compact() ? undefined : 1}
          fullWidth={compact()}
          dataSet={{ component: 'FormSubmitButton', ...props.submit.dataSet }}
        />
        <Show when={props.cancel}>
          {(cancel) => (
            <Button
              title={cancel().label}
              intent="neutral"
              variant="outline"
              cue="cancel"
              onClick={() => cancel().onClick()}
              disabled={cancel().disabled ?? false}
              flex={compact() ? undefined : 1}
              fullWidth={compact()}
              dataSet={{ component: 'FormCancelButton', ...cancel().dataSet }}
            />
          )}
        </Show>
        <FormActionsFeedback submit={props.submit} mutation={props.mutation} />
      </div>
    </div>
  );
}

const MAX_FEEDBACK_NODES = 10_000;

type FeedbackFrame = { readonly value: JSX.Element };

function feedbackLeaf(value: JSX.Element): string {
  if (value instanceof Node) return value.textContent ?? '';
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

function feedbackText(root: JSX.Element): string {
  const pending: FeedbackFrame[] = [{ value: root }];
  let text = '';
  for (let step = 0; step < MAX_FEEDBACK_NODES; step++) {
    const frame = pending.pop();
    if (frame === undefined) return text;
    if (Array.isArray(frame.value)) {
      const items: readonly JSX.Element[] = frame.value;
      pending.push(...[...items].reverse().map((value) => ({ value })));
    } else {
      text += feedbackLeaf(frame.value);
    }
  }
  if (pending.length === 0) return text;
  throw new RangeError(`feedback content exceeds ${MAX_FEEDBACK_NODES} nodes`);
}

function FormActionsFeedback(props: {
  submit: FormSubmitAction;
  mutation: UseMutationButtonResult;
}): JSX.Element {
  const message = children(() =>
    props.mutation.face() === 'loading'
      ? (props.submit.loadingLabel ?? props.submit.label)
      : undefined
  );
  return (
    <span
      class="sr-only"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      {...dataAttrs({ component: 'FormActionsFeedback' })}
    >
      {feedbackText(message())}
    </span>
  );
}
