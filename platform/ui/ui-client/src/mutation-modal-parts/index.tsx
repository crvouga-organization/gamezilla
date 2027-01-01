import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { cssPx } from '@platform/ui-shared/css-px';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { CircleAlertIcon, CircleCheckIcon } from '../icons';
import { LoadingState } from '../loading-state/index';
import { ModalBody, ModalButton, ModalFooter } from '../modal-parts/index';
import { focusedElement, useMoveFocusAfterPaint } from '../move-focus';
import {
  explanationOf,
  failureMark,
  MutationOutcomeUnknownError,
} from '../mutation-outcome-unknown-error';
import { StateBlock, StateBlockIcon } from '../state-block/index';
import { SuccessState } from '../success-state/index';

export type MutationModalLabels = {
  submitLabel: JSX.Element;
  cancelLabel: JSX.Element | undefined;
  loadingLabel: JSX.Element | undefined;
  successTitle: JSX.Element;
  successBody: JSX.Element | undefined;
  errorTitle: JSX.Element | undefined;
  errorBody: JSX.Element | undefined;
  dismissLabel: JSX.Element | undefined;
  retryLabel: JSX.Element | undefined;
};

export type MutationModalIds = {
  submitDataSet: ComponentDataSet | undefined;
  cancelDataSet: ComponentDataSet | undefined;
  successDataSet: ComponentDataSet | undefined;
  errorDataSet?: ComponentDataSet | undefined;
  dismissDataSet: ComponentDataSet | undefined;
};

const MUTATION_STATE_AREA_MIN_HEIGHT = 160;

function StateArea(props: { children: JSX.Element }): JSX.Element {
  return (
    <div
      class="box justify-center"
      style={{ 'min-height': cssPx(MUTATION_STATE_AREA_MIN_HEIGHT) }}
    >
      {props.children}
    </div>
  );
}

function FooterSlot(props: {
  children?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <ModalFooter>
      <Show
        when={props.children !== undefined}
        fallback={<div class="box min-h-11" />}
      >
        {props.children}
      </Show>
    </ModalFooter>
  );
}

export function MutationLoading(props: {
  labels: MutationModalLabels;
  onClose: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <div class="contents" data-settles="together">
      <StateArea>
        <LoadingState caption={props.labels.loadingLabel ?? t`Working…`} />
      </StateArea>
      <p class="text textCaption text-text-secondary">
        {t`You can close this while we finish. Closing does not cancel your request.`}
      </p>
      <FooterSlot>
        <ModalButton
          label={t`Close`}
          variant="cancel"
          onClick={() => props.onClose()}
          dataSet={{ action: 'close-pending' }}
        />
      </FooterSlot>
    </div>
  );
}

export function MutationSuccess(props: {
  labels: MutationModalLabels;
  ids: MutationModalIds;
  onDismiss: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <StateArea>
        <Show
          when={props.labels.successBody}
          fallback={
            <SuccessState
              title={props.labels.successTitle}
              dataSet={props.ids.successDataSet}
            />
          }
        >
          {(body) => (
            <StateBlock
              variant="fill"
              role="status"
              dataSet={{
                component: 'SuccessState',
                ...props.ids.successDataSet,
              }}
            >
              <StateBlockIcon icon={CircleCheckIcon} tone="success" />
              <p class="text textBody text-center w-full">{body()}</p>
            </StateBlock>
          )}
        </Show>
      </StateArea>
      <FooterSlot>
        <ModalButton
          label={props.labels.dismissLabel ?? t`Done`}
          onClick={() => props.onDismiss()}
          dataSet={{ action: 'dismiss', ...props.ids.dismissDataSet }}
        />
      </FooterSlot>
    </>
  );
}

function isOutcomeUnknown(error: Error | null): boolean {
  return error instanceof MutationOutcomeUnknownError;
}

function MutationErrorMessage(props: {
  title: JSX.Element;
  body: JSX.Element;
  dataSet: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <div
      class="box w-full items-center gap-2 overflow-hidden p-3"
      role="alert"
      {...dataAttrs({ component: 'ErrorState', ...props.dataSet })}
    >
      <CircleAlertIcon size="md" tone="destructive" />
      <p class="text textLabel text-center line-clamp-2 w-full">
        {props.title}
      </p>
      <p class="text textCaption text-text-secondary text-center w-full">
        {props.body}
      </p>
    </div>
  );
}

function useFailureDetails(props: MutationErrorProps) {
  const { t } = useLingui();
  const body = (): JSX.Element => {
    const reason = explanationOf(props.error) ?? props.labels.errorBody;
    if (reason !== undefined) return reason;
    return t`This didn't go through. Check your connection and try again.`;
  };
  return {
    title: () => props.labels.errorTitle ?? t`Something went wrong`,
    body,
    dataSet: () => ({ ...failureMark(props.error), ...props.ids.errorDataSet }),
  };
}

type MutationErrorProps = {
  ids: MutationModalIds;
  labels: MutationModalLabels;
  error: Error | null;
  /** Reuse the original decision when retrying would repeat a destructive action. */
  confirmation?: (() => JSX.Element) | undefined;
  onRetry: () => void;
  onClose: () => void;
};

function ReconfirmationAlert(props: {
  error: Error | null;
  failure: ReturnType<typeof useFailureDetails>;
}): JSX.Element {
  let notice: HTMLDivElement | undefined;
  const moveFocus = useMoveFocusAfterPaint();
  createSteadyEffect(
    () => props.error,
    (error) => {
      if (error === null || !notice) return;
      const doc = notice.ownerDocument;
      if (focusedElement(doc) === doc.body) moveFocus(notice);
    }
  );
  return (
    <div
      ref={notice}
      role="alert"
      tabindex={-1}
      class="box w-full gap-1 mb-3"
      {...dataAttrs({ component: 'ErrorState', ...props.failure.dataSet() })}
    >
      <p class="text textLabel text-destructive">{props.failure.title()}</p>
      <p class="text textCaption text-text-secondary">{props.failure.body()}</p>
    </div>
  );
}

export function MutationError(props: MutationErrorProps): JSX.Element {
  const { t } = useLingui();
  const unknown = (): boolean => isOutcomeUnknown(props.error);
  const failure = useFailureDetails(props);
  const standalone = (): JSX.Element => (
    <>
      <StateArea>
        <MutationErrorMessage
          dataSet={failure.dataSet()}
          title={unknown() ? t`Not confirmed yet` : failure.title()}
          body={
            unknown()
              ? t`You can close this and keep using the app. Check again to learn the outcome of this choice.`
              : failure.body()
          }
        />
      </StateArea>
      <FooterSlot>
        <ModalButton
          label={
            unknown()
              ? t`Check again`
              : (props.labels.retryLabel ?? t`Try again`)
          }
          agentConfirm={
            typeof props.labels.submitLabel === 'string'
              ? props.labels.submitLabel
              : t`Confirm this action`
          }
          cue="retry"
          onClick={() => props.onRetry()}
          dataSet={props.ids.submitDataSet}
        />
        <ModalButton
          label={unknown() ? t`Close` : (props.labels.cancelLabel ?? t`Cancel`)}
          variant="cancel"
          onClick={() => props.onClose()}
          dataSet={{ action: 'cancel', ...props.ids.cancelDataSet }}
        />
      </FooterSlot>
    </>
  );
  return (
    <Show
      when={!unknown() && props.confirmation !== undefined}
      fallback={standalone()}
    >
      <ReconfirmationAlert error={props.error} failure={failure} />
      {props.confirmation?.()}
    </Show>
  );
}

export function MutationIdle(props: {
  labels: MutationModalLabels;
  ids: MutationModalIds;
  message: JSX.Element | undefined;
  /** What the decision is about, on its own line above `message`. */
  subject?: JSX.Element | undefined;
  /** Custom idle body (form fields); takes precedence over `message`. */
  children: JSX.Element | undefined;
  destructive: boolean;
  submitDisabled: boolean;
  submitDescribedBy?: string | undefined;
  onRun: () => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show
        when={props.children !== undefined}
        fallback={<ModalBody message={props.message} subject={props.subject} />}
      >
        <div class="box mb-4">{props.children}</div>
      </Show>
      <ModalFooter>
        <ModalButton
          label={props.labels.submitLabel}
          agentConfirm={
            typeof props.labels.submitLabel === 'string'
              ? props.labels.submitLabel
              : t`Confirm this action`
          }
          variant={props.destructive ? 'destructive' : 'default'}
          cue="none"
          disabled={props.submitDisabled}
          aria-describedby={props.submitDescribedBy}
          onClick={() => props.onRun()}
          dataSet={{ action: 'submit', ...props.ids.submitDataSet }}
        />
        <ModalButton
          label={props.labels.cancelLabel ?? t`Cancel`}
          variant="cancel"
          onClick={() => props.onClose()}
          dataSet={{ action: 'cancel', ...props.ids.cancelDataSet }}
        />
      </ModalFooter>
    </>
  );
}
