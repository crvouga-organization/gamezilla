import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';

import { providerName } from './auth-flow-messages';

export function UnlinkMethodModal(props: {
  /** The method being removed; the dialog is open while it is set. */
  readonly provider: SignInMethodId | null;
  readonly onClose: () => void;
  /** Removes the method; rejects with `explained` when it knows why not. */
  readonly onConfirm: () => Promise<void>;
}): JSX.Element {
  const { i18n } = useLingui();
  const name = () =>
    props.provider === null ? '' : providerName(i18n(), props.provider);
  return (
    <Change
      consequence="destructive"
      visible={props.provider !== null}
      onClose={() => props.onClose()}
      title={<Trans>Remove {name()} sign-in?</Trans>}
      message={
        <Trans>
          You won't be able to sign in with {name()} anymore. You can connect it
          again later.
        </Trans>
      }
      submitLabel={<Trans>Remove</Trans>}
      operation={() => props.onConfirm()}
      loadingLabel={<Trans>Removing…</Trans>}
      successTitle={<Trans>Removed</Trans>}
      successBody={<Trans>{name()} no longer signs in to this account.</Trans>}
      errorTitle={<Trans>Couldn't remove it</Trans>}
      errorBody={
        <Trans>
          {name()} still signs in to this account. Check your connection and try
          again.
        </Trans>
      }
      submitDataSet={{ testid: Handles.accountUnlinkConfirm }}
      dismissDataSet={{ testid: Handles.accountUnlinkDone }}
    />
  );
}
