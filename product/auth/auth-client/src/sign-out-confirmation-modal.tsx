import { Trans } from '@platform/lingui-solid-client/macro';
import { useLogger } from '@platform/logger-client/solid';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { UnsharedChangesNote } from './unshared-changes-note';

export type SignOutConfirmationModalProps = {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly signOut: () => Promise<void>;
};

/** Asks before signing this device out of the account. */
export function SignOutConfirmationModal(
  props: SignOutConfirmationModalProps
): JSX.Element {
  const log = useLogger('auth-sign-out');

  const operation = async () => {
    await props.signOut();
  };

  const onError = (err: Error) => {
    log.error('sign out failed', { error: err.message });
  };

  return (
    <Change
      consequence="destructive"
      visible={props.visible}
      onClose={props.onClose}
      title={<Trans>Sign out?</Trans>}
      message={
        <>
          <Trans>
            This device goes back to playing as a guest. Your other devices stay
            signed in, and you can sign in here again at any time.
          </Trans>
          <UnsharedChangesNote />
        </>
      }
      submitLabel={<Trans>Sign out</Trans>}
      operation={operation}
      loadingLabel={<Trans>Signing out…</Trans>}
      successTitle={<Trans>Signed out</Trans>}
      successBody={<Trans>You're signed out on this device.</Trans>}
      errorTitle={<Trans>Couldn't sign out</Trans>}
      errorBody={<Trans>Check your connection and try again.</Trans>}
      onError={onError}
      submitDataSet={{ testid: Handles.authSignOutConfirm }}
      successDataSet={{ testid: Handles.authSignedOut }}
      dismissDataSet={{ testid: Handles.authSignOutDone }}
      dataSet={{ testid: Handles.authSignOutModal }}
    />
  );
}
