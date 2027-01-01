import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { cssPx } from '@platform/ui-shared/css-px';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { CircleAlertIcon, CircleCheckIcon } from '../icons';
import { LoadingState } from '../loading-state/index';
import { ModalBody, ModalButton, ModalFooter } from '../modal-parts/index';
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
  inline: boolean;
}): JSX.Element {
  return (
    <div
      class={[
        'box w-full',
        props.inline ? 'gap-1 mb-3' : 'items-center gap-2 overflow-hidden p-3',
      ]}
      role="alert"
      {...dataAttrs({ component: 'ErrorState', ...props.dataSet })}
    >
      <Show when={!props.inline}>
        <CircleAlertIcon size="md" tone="destructive" />
      </Show>
      <p
        class={[
          'text textLabel w-full',
          props.inline ? 'text-destructive' : 'text-center line-clamp-2',
        ]}
      >
        {props.title}
      </p>
      <p
        class={[
          'text textCaption text-text-secondary w-full',
          { 'text-center': !props.inline },
        ]}
      >
        {props.body}
      </p>
    </div>
  );
}

function useFailureReason(props: {
  labels: MutationModalLabels;
  error: Error | null;
}): () => JSX.Element {
  const { t } = useLingui();
  return () => {
    const reason = explanationOf(props.error) ?? props.labels.errorBody;
    if (reason !== undefined) return reason;
    return t`This didn't go through. Check your connection and try again.`;
  };
}

type MutationErrorProps = {
  ids: MutationModalIds;
  labels: MutationModalLabels;
  error: Error | null;
  /** A destructive retry must show the full decision again. */
  confirmation?: (() => JSX.Element) | undefined;
  onRetry: () => void;
  onClose: () => void;
};

function MutationRetryFooter(props: MutationErrorProps): JSX.Element {
  const { t } = useLingui();
  const unknown = (): boolean => isOutcomeUnknown(props.error);
  return (
    <FooterSlot>
      <ModalButton
        label={
          unknown() ? t`Check again` : (props.labels.retryLabel ?? t`Try again`)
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
  );
}

export function MutationError(props: MutationErrorProps): JSX.Element {
  const { t } = useLingui();
  const unknown = (): boolean => isOutcomeUnknown(props.error);
  const reason = useFailureReason(props);
  const notice = (inline: boolean): JSX.Element => (
    <MutationErrorMessage
      inline={inline}
      dataSet={{ ...failureMark(props.error), ...props.ids.errorDataSet }}
      title={
        unknown()
          ? t`Not confirmed yet`
          : (props.labels.errorTitle ?? t`Something went wrong`)
      }
      body={
        unknown()
          ? t`You can close this and keep using the app. Check again to learn the outcome of this choice.`
          : reason()
      }
    />
  );
  return (
    <Show
      when={!unknown() && props.confirmation !== undefined}
      fallback={
        <>
          <StateArea>{notice(false)}</StateArea>
          <MutationRetryFooter {...props} />
        </>
      }
    >
      {notice(true)}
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
