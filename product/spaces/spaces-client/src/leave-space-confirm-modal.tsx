import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import {
  type EndSpaceCopy,
  StopSpaceTitle,
  stopSpaceCopy,
} from './stop-space-confirm-modal';
import { useLeaveSpace } from './use-leave-space';
import { useSpaceCan } from './use-space-can';
import { useSpaceDisplayTitle } from './use-space-display-title';

function LeaveSpaceTitle(props: {
  readonly spaceName: string | undefined;
}): JSX.Element {
  return (
    <Show when={props.spaceName} fallback={<Trans>Leave space?</Trans>}>
      {(name) => <Trans>Leave {name()}?</Trans>}
    </Show>
  );
}

function leaveSpaceCopy(): EndSpaceCopy {
  return {
    message: (
      <Trans>
        You'll leave on all your devices. You can rejoin while it's live.
      </Trans>
    ),
    submitLabel: <Trans>Leave</Trans>,
    consequence: 'leave',
    loadingLabel: <Trans>Leaving…</Trans>,
    successTitle: <Trans>You left the space</Trans>,
    successBody: <Trans>You can rejoin while it's live.</Trans>,
    errorTitle: <Trans>Couldn't leave space</Trans>,
    errorBody: (
      <Trans>You're still in it. Check your connection and try again.</Trans>
    ),
  };
}

export type LeaveSpaceConfirmModalProps = {
  visible: boolean;
  onClose: () => void;
  /** Runs the leave-membership write; the wait and the outcome are dialogs of their own. */
  operation: () => Promise<void>;
  /** Optional hook after the user dismisses the success dialog. Prefer staying on screen. */
  onSuccess?: (() => void) | undefined;
  /** Host leave stops the space for everyone (I4); the copy says so. */
  asHost?: boolean;
  /** The space's name, so the question says which space it is about. */
  spaceName?: string | undefined;
};

/** Confirm-leave shell (space-agnostic; action wiring lives at the call site). */
export function LeaveSpaceConfirmModal(
  props: LeaveSpaceConfirmModalProps
): JSX.Element {
  const [confirmedAsHost, setConfirmedAsHost] = createSignal<boolean>();
  createSteadyEffect(
    () => props.visible,
    (visible) => {
      if (!visible) setConfirmedAsHost(undefined);
    }
  );
  const operation = (): Promise<void> => {
    setConfirmedAsHost(props.asHost ?? false);
    return props.operation();
  };
  const onSuccess = (): void => {
    props.onSuccess?.();
  };
  const asHost = () => confirmedAsHost() ?? props.asHost ?? false;
  const copy = createMemo(() =>
    asHost() ? stopSpaceCopy() : leaveSpaceCopy()
  );
  return (
    <Change
      consequence={copy().consequence}
      visible={props.visible}
      onClose={props.onClose}
      title={
        <Show
          when={asHost()}
          fallback={<LeaveSpaceTitle spaceName={props.spaceName} />}
        >
          <StopSpaceTitle spaceName={props.spaceName} />
        </Show>
      }
      message={copy().message}
      submitLabel={copy().submitLabel}
      operation={operation}
      onSuccess={onSuccess}
      loadingLabel={copy().loadingLabel}
      successTitle={copy().successTitle}
      successBody={copy().successBody}
      errorTitle={copy().errorTitle}
      errorBody={copy().errorBody}
      taskId="leave-space-confirm"
      submitDataSet={{ testid: Handles.spaceLeaveConfirm }}
      dismissDataSet={{ testid: Handles.spaceMutationDismiss }}
    />
  );
}

export function ConnectedLeaveSpaceConfirmModal(props: {
  readonly spaceId: string;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}): JSX.Element {
  const leaveSpace = useLeaveSpace();
  const canStopSpace = useSpaceCan(() => props.spaceId, PERMISSION.spacesStop);
  const title = useSpaceDisplayTitle(() => props.spaceId);
  return (
    <LeaveSpaceConfirmModal
      visible={props.visible}
      onClose={props.onClose}
      operation={() => leaveSpace(props.spaceId)}
      asHost={canStopSpace()}
      spaceName={title() || undefined}
      onSuccess={props.onSuccess}
    />
  );
}
