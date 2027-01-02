import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { useHasAuthSession } from './access-facts';
import { AccountScreenView } from './account-screen-view';
import { useSignInModal, useSignOutModal } from './auth-modals-context';
import { useAccountDeviceCatchUp } from './use-account-revocation';
import { useSignInMethods } from './use-sign-in-methods';
import { useSignOutEverywhere } from './use-sign-out-everywhere';

export type AccountScreenProps = {
  /**
   * Who this account is. `holdsEmail` while signed in, when an email may
   * still be on its way and its line has to be kept.
   */
  readonly identity?: ((holdsEmail: boolean) => JSX.Element) | undefined;
  readonly canExportData: boolean;
  readonly canDeleteAccount: boolean;
};

/** `/more/account`: wires `AccountScreenView` to the session and auth port. */
export function AccountScreen(props: AccountScreenProps): JSX.Element {
  const router = useRouter();
  const signedIn = useHasAuthSession();
  useAccountDeviceCatchUp(signedIn);
  const signIn = useSignInModal();
  const signOut = useSignOutModal();
  const methods = useSignInMethods(signedIn);
  const everywhere = useSignOutEverywhere();
  const openDevices = () => {
    if (!signedIn()) {
      signIn.open();
      return;
    }
    router.push('/more/account/devices');
  };
  return (
    <AccountScreenView
      signedIn={signedIn()}
      identity={props.identity?.(signedIn())}
      canExportData={props.canExportData}
      canDeleteAccount={props.canDeleteAccount}
      methods={methods.view()}
      removingMethod={methods.removing()}
      signingOutEverywhere={everywhere.confirming()}
      onOpenDevices={openDevices}
      onOpenPrivacy={router.push}
      onOpenDeletion={router.push}
      onSignIn={() => signIn.open()}
      onSignOut={() => signOut.open()}
      onConnectMethod={methods.connect}
      onRefreshMethods={methods.refresh}
      onRemoveMethod={methods.remove}
      onConnectPasskey={methods.connectPasskey}
      onRenewRecoveryCode={methods.renewRecoveryCode}
      onCancelRemoveMethod={methods.cancelRemove}
      onConfirmRemoveMethod={methods.confirmRemove}
      onSignOutEverywhere={everywhere.open}
      onCancelSignOutEverywhere={everywhere.close}
      onConfirmSignOutEverywhere={everywhere.confirm}
    />
  );
}
