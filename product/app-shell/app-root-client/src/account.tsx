import { AccountScreen } from '@product/auth-client/account-screen';
import { useOffered } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useAppSubs } from './app-subs-context';

export default function AccountRoute(): JSX.Element {
  const { routes } = useAppSubs();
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
