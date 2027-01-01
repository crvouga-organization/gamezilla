import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { SignOutReview, UnsharedChangesNote } from './unshared-changes-note';

/**
 * A destructive row in the account's danger zone at the foot of the screen,
 * apart from Sign out (this device only): its title is in the destructive
 * ink, its caption says what it ends, and {@link SignOutEverywhereConfirm}
 * asks before anything happens.
 */
export function SignOutEverywhereRow(props: {
  readonly onOpen: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Entry
      behavior="perform"
      title={t`Sign out of all devices`}
      topic="signOut"
      run={() => props.onOpen()}
      dataSet={{ testid: Handles.accountSignOutEverywhere }}
    />
  );
}

/** The confirmation {@link SignOutEverywhereRow} opens. */
export function SignOutEverywhereConfirm(props: {
  /** The confirmation is open. */
  readonly confirming: boolean;
  readonly onClose: () => void;
  /** Ends every session; rejects when it could not. */
  readonly onConfirm: () => Promise<void>;
}): JSX.Element {
  return (
    <SignOutReview visible={props.confirming} onClose={props.onClose}>
      {(check) => (
        <Change
          consequence="destructive"
          visible={props.confirming}
          onClose={() => props.onClose()}
          title={<Trans>Sign out of all devices?</Trans>}
          submitDescribedBy={check.loss() ? check.warningId : undefined}
          submitLabel={
            check.loss() ? (
              <Trans>Discard and sign out everywhere</Trans>
            ) : (
              <Trans>Sign out everywhere</Trans>
            )
          }
          operation={() => check.confirm(props.onConfirm)}
          loadingLabel={<Trans>Signing out…</Trans>}
          successTitle={<Trans>Signed out everywhere</Trans>}
          errorTitle={<Trans>Couldn't sign out everywhere</Trans>}
          errorBody={
            <Trans>
              Other devices may still be signed in. Check your connection and
              try again.
            </Trans>
          }
          submitDataSet={{ testid: Handles.accountSignOutEverywhereConfirm }}
          dismissDataSet={{ testid: Handles.accountSignOutEverywhereDone }}
        >
          <UnsharedChangesNote check={check} onClose={props.onClose} />
          <Narrative purpose="explanation">
            <Trans>
              Every device signed in to this account, including this one, will
              be signed out.
            </Trans>
          </Narrative>
        </Change>
      )}
    </SignOutReview>
  );
}
