import { useAppLifecycle } from '@platform/device-client/solid';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useHasAuthSession } from '@product/auth-client/access-facts';
import { AccountScreen } from '@product/auth-client/account-screen';
import { useOffered } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useAppSubs } from './app-subs-context';

export default function AccountRoute(): JSX.Element {
  const { routes } = useAppSubs();
  const active = useScreenActive();
  const signedIn = useHasAuthSession();
  const lifecycle = useAppLifecycle();
  const available = createSubscriptionSignal({
    getSnapshot: () => lifecycle.isForeground() && lifecycle.isOnline(),
    subscribe: lifecycle.subscribe,
  });
  useLiveSocket('account', () => active() && signedIn() && available());
  return (
    <Show
      when={routes.some((route) => route.path === '/profile/privacy')}
      fallback={
        <AccountScreen canExportData={false} canDeleteAccount={false} />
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
      canExportData={offersExport()}
      canDeleteAccount={offersDeletion()}
    />
  );
}
