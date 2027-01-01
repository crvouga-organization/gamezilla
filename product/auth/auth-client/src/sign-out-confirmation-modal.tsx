import { Trans } from '@platform/lingui-solid-client/macro';
import { useLogger } from '@platform/logger-client/solid';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { SignOutReview, UnsharedChangesNote } from './unshared-changes-note';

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

  const onError = (err: Error) => {
    log.error('sign out failed', { error: err.message });
  };

  return (
    <SignOutReview visible={props.visible} onClose={props.onClose}>
      {(check) => (
        <Change
          consequence="destructive"
          visible={props.visible}
          onClose={props.onClose}
          title={<Trans>Sign out?</Trans>}
          submitDescribedBy={check.loss() ? check.warningId : undefined}
          submitLabel={
            check.loss() ? (
              <Trans>Discard and sign out</Trans>
            ) : (
              <Trans>Sign out</Trans>
            )
          }
          operation={() => check.confirm(props.signOut)}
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
        >
          <UnsharedChangesNote check={check} onClose={props.onClose} />
          <Narrative purpose="explanation">
            <Trans>
              You’ll play as a guest on this device. Your other devices stay
              signed in.
            </Trans>
          </Narrative>
        </Change>
      )}
    </SignOutReview>
  );
}
