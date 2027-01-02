import { useAppLifecycle } from '@platform/device-client/solid';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { AccountScreen } from '@product/auth-client/account-screen';
import { useDeviceSessionFacts } from '@product/auth-client/use-device-session-facts';
import { useOffered } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { AccountMenuIdentity } from './account-menu-identity';
import { useAppSubs } from './app-subs-context';

function useAccountActivity(): void {
  const session = useDeviceSessionFacts();
  const active = useScreenActive();
  const lifecycle = useAppLifecycle();
  const available = createSubscriptionSignal({
    getSnapshot: () => lifecycle.isForeground() && lifecycle.isOnline(),
    subscribe: lifecycle.subscribe,
  });
  useLiveSocket(
    'account-activity',
    () => active() && available() && session().hasSession
  );
}

export default function AccountRoute(): JSX.Element {
  useAccountActivity();
  const { routes } = useAppSubs();
  return (
    <Show
      when={routes.some((route) => route.path === '/profile/privacy')}
      fallback={
        <AccountScreen
          identity={(holdsEmail) => (
            <AccountMenuIdentity holdsEmail={holdsEmail} />
          )}
          canExportData={false}
          canDeleteAccount={false}
        />
      }
    >
      <AccountWithPrivacy />
    </Show>
  );
}

function AccountWithPrivacy(): JSX.Element {
  const offersExport = useOffered(PERMISSION.profileExportData);
  const offersDeletion = useOffered(PERMISSION.profileDeleteAccount);
  return (
    <AccountScreen
      identity={(holdsEmail) => <AccountMenuIdentity holdsEmail={holdsEmail} />}
      canExportData={offersExport()}
      canDeleteAccount={offersDeletion()}
    />
  );
}
