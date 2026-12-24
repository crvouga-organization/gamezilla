import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Change,
  type ChangeProps,
} from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { useLeaveSpace } from './use-leave-space';
import { useSpaceCan } from './use-space-can';
import { useSpaceDisplayTitle } from './use-space-display-title';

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

type LeaveSpaceCopy = Pick<
  ChangeProps,
  | 'message'
  | 'submitLabel'
  | 'consequence'
  | 'loadingLabel'
  | 'successTitle'
  | 'successBody'
  | 'errorTitle'
  | 'errorBody'
>;

function LeaveSpaceTitle(props: {
  readonly asHost: boolean;
  readonly spaceName: string | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.asHost}
      fallback={
        <Show
          when={props.spaceName}
          fallback={<Trans>Leave this space?</Trans>}
        >
          {(name) => <Trans>Leave {name()}?</Trans>}
        </Show>
      }
    >
      <Show when={props.spaceName} fallback={<Trans>Stop this space?</Trans>}>
        {(name) => <Trans>Stop {name()}?</Trans>}
      </Show>
    </Show>
  );
}

function memberLeaveCopy(): LeaveSpaceCopy {
  return {
    message: (
      <Trans>
        The space keeps going for everyone else. You'll leave on all your
        devices and can join again while it's live.
      </Trans>
    ),
    submitLabel: <Trans>Leave space</Trans>,
    consequence: 'leave',
    loadingLabel: <Trans>Leaving…</Trans>,
    successTitle: <Trans>You left the space</Trans>,
    successBody: (
      <Trans>You can join again from Spaces or the link while it's live.</Trans>
    ),
    errorTitle: <Trans>Couldn't leave space</Trans>,
    errorBody: (
      <Trans>
        You're still in the space. Check your connection and try again.
      </Trans>
    ),
  };
}

function hostEndCopy(): LeaveSpaceCopy {
  return {
    message: (
      <Trans>
        Everyone in it leaves and the space stops. It stays under Stopped
        spaces, but nobody can join it again. To step away and keep it going,
        minimize it instead.
      </Trans>
    ),
    submitLabel: <Trans>Stop space</Trans>,
    consequence: 'end-session',
    loadingLabel: <Trans>Stopping space…</Trans>,
    successTitle: <Trans>Space stopped</Trans>,
    successBody: <Trans>Everyone in it is back in Spaces.</Trans>,
    errorTitle: <Trans>Couldn't stop space</Trans>,
    errorBody: (
      <Trans>
        The space is still going. Check your connection and try again.
      </Trans>
    ),
  };
}

/** Confirm-leave shell (space-agnostic; action wiring lives at the call site). */
export function LeaveSpaceConfirmModal(
  props: LeaveSpaceConfirmModalProps
): JSX.Element {
  const [confirmedAsHost, setConfirmedAsHost] = createSignal<boolean>();
  createEffect(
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
  const copy = createMemo(
    (): LeaveSpaceCopy => (asHost() ? hostEndCopy() : memberLeaveCopy())
  );
  return (
    <Change
      consequence={copy().consequence}
      visible={props.visible}
      onClose={props.onClose}
      title={<LeaveSpaceTitle asHost={asHost()} spaceName={props.spaceName} />}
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
