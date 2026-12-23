import { Handles } from '@product/test-ids-shared/handles';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';

import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';

/** A guest's way into an account: what signing in keeps, then Sign in. */
export function AccountSignInAction(props: {
  readonly onSignIn: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="section"
      subject="profile"
      title={<Trans>You're playing as a guest</Trans>}
      body={
        <Trans>
          Sign in to play on any device with your username, friends and
          progress. Your guest progress is kept the first time you sign in.
        </Trans>
      }
      action={{
        label: t`Sign in`,
        onClick: () => props.onSignIn(),
        dataSet: { testid: Handles.accountSignIn },
      }}
    />
  );
}

/**
 * Sign out of this device: a calm row in the Security panel, like every
 * other account choice. It only opens the confirmation, which carries the
 * destructive tone.
 */
export function SignOutRow(props: {
  readonly onOpen: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Entry
      behavior="perform"
      title={t`Sign out`}
      description={t`This device only`}
      topic="signOut"
      run={() => props.onOpen()}
      dataSet={{ testid: Handles.accountSignOut }}
    />
  );
}
