import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { useHasAuthSession } from './access-facts';
import { AccountScreenView } from './account-screen-view';
import { useSignInModal, useSignOutModal } from './auth-modals-context';
import { useSignInMethods } from './use-sign-in-methods';
import { useSignOutEverywhere } from './use-sign-out-everywhere';

export type AccountScreenProps = {
  /** Profile identity block (avatar + username + email). */
  readonly identity?: JSX.Element | undefined;
  readonly canExportData: boolean;
  readonly canDeleteAccount: boolean;
};

/** `/more/account`: wires `AccountScreenView` to the session and auth port. */
export function AccountScreen(props: AccountScreenProps): JSX.Element {
  const router = useRouter();
  const signedIn = useHasAuthSession();
  const signIn = useSignInModal();
  const signOut = useSignOutModal();
  const methods = useSignInMethods(signedIn);
  const everywhere = useSignOutEverywhere();
  const engine = useSyncEngine();
  const refresh = async (): Promise<void> => {
    await Promise.all([
      engine.refreshQueries(),
      signedIn() ? methods.refresh().catch(() => undefined) : undefined,
    ]);
  };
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
      identity={props.identity}
      canExportData={props.canExportData}
      canDeleteAccount={props.canDeleteAccount}
      methods={methods.view()}
      removingMethod={methods.removing()}
      signingOutEverywhere={everywhere.confirming()}
      onOpenDevices={openDevices}
      onOpenPrivacy={() => router.push('/profile/privacy')}
      onOpenDeletion={() => router.push('/profile/privacy')}
      onSignIn={() => signIn.open()}
      onSignOut={() => signOut.open()}
      onConnectMethod={methods.connect}
      onRemoveMethod={methods.remove}
      onConnectPasskey={methods.connectPasskey}
      onRenewRecoveryCode={methods.renewRecoveryCode}
      onCancelRemoveMethod={methods.cancelRemove}
      onConfirmRemoveMethod={methods.confirmRemove}
      onSignOutEverywhere={everywhere.open}
      onCancelSignOutEverywhere={everywhere.close}
      onConfirmSignOutEverywhere={everywhere.confirm}
      onRefresh={refresh}
    />
  );
}
