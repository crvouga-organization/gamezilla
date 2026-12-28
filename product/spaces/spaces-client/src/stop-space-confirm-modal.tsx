import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Change,
  type ChangeProps,
} from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useSpaceDisplayTitle } from './use-space-display-title';
import { useStopSpace } from './use-stop-space';

export type EndSpaceCopy = Pick<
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

/** The question a host answers, whether they came from Stop or from Leave. */
export function StopSpaceTitle(props: {
  readonly spaceName: string | undefined;
}): JSX.Element {
  return (
    <Show when={props.spaceName} fallback={<Trans>Stop space?</Trans>}>
      {(name) => <Trans>Stop {name()}?</Trans>}
    </Show>
  );
}

export function stopSpaceCopy(): EndSpaceCopy {
  return {
    message: <Trans>Everyone leaves and can't rejoin.</Trans>,
    submitLabel: <Trans>Stop</Trans>,
    consequence: 'end-session',
    loadingLabel: <Trans>Stopping…</Trans>,
    successTitle: <Trans>Space stopped</Trans>,
    successBody: <Trans>Everyone is back in Spaces.</Trans>,
    errorTitle: <Trans>Couldn't stop space</Trans>,
    errorBody: (
      <Trans>It's still going. Check your connection and try again.</Trans>
    ),
  };
}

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
  const copy = stopSpaceCopy();
  return (
    <Change
      consequence={copy.consequence}
      visible={props.visible}
      onClose={props.onClose}
      title={<StopSpaceTitle spaceName={props.spaceName} />}
      message={copy.message}
      submitLabel={copy.submitLabel}
      operation={() => props.operation()}
      onSuccess={onSuccess}
      loadingLabel={copy.loadingLabel}
      successTitle={copy.successTitle}
      successBody={copy.successBody}
      errorTitle={copy.errorTitle}
      errorBody={copy.errorBody}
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
