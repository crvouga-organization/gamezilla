import { Handles } from '@product/test-ids-shared/handles';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Change } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useSpaceDisplayTitle } from './use-space-display-title';
import { useStopSpace } from './use-stop-space';

export type StopSpaceConfirmModalProps = {
  visible: boolean;
  onClose: () => void;
  /** Runs the stop-space write; the wait and the outcome are dialogs of their own. */
  operation: () => Promise<void>;
  /** Optional hook after the user dismisses the success dialog. Prefer staying on screen. */
  onSuccess?: (() => void) | undefined;
  /** The space's name, so the question says which space it stops. */
  spaceName?: string | undefined;
};

/** Confirm-stop shell (space-agnostic; action wiring lives at the call site). */
export function StopSpaceConfirmModal(
  props: StopSpaceConfirmModalProps
): JSX.Element {
  const onSuccess = (): void => {
    props.onSuccess?.();
  };
  return (
    <Change
      consequence="end-session"
      visible={props.visible}
      onClose={props.onClose}
      title={
        <Show when={props.spaceName} fallback={<Trans>Stop this space?</Trans>}>
          {(name) => <Trans>Stop {name()}?</Trans>}
        </Show>
      }
      message={
        <Trans>
          Everyone in it leaves and the space stops. It stays under Stopped
          spaces, but nobody can join it again. To step away and keep it going,
          minimize it instead.
        </Trans>
      }
      submitLabel={<Trans>Stop space</Trans>}
      operation={() => props.operation()}
      onSuccess={onSuccess}
      loadingLabel={<Trans>Stopping space…</Trans>}
      successTitle={<Trans>Space stopped</Trans>}
      successBody={<Trans>Everyone in it is back in Spaces.</Trans>}
      errorTitle={<Trans>Couldn't stop space</Trans>}
      errorBody={
        <Trans>
          The space is still going. Check your connection and try again.
        </Trans>
      }
      taskId="stop-space-confirm"
      submitDataSet={{ testid: Handles.spaceStopConfirm }}
      dismissDataSet={{ testid: Handles.spaceMutationDismiss }}
    />
  );
}

export function ConnectedStopSpaceConfirmModal(props: {
  readonly spaceId: string;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}): JSX.Element {
  const stopSpace = useStopSpace();
  const title = useSpaceDisplayTitle(() => props.spaceId);
  return (
    <StopSpaceConfirmModal
      visible={props.visible}
      onClose={props.onClose}
      operation={() => stopSpace(props.spaceId)}
      spaceName={title() || undefined}
      onSuccess={props.onSuccess}
    />
  );
}
