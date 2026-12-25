import { AccountScreen } from '@product/auth-client/account-screen';
import { useOffered } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';

export default function AccountRoute(): JSX.Element {
  const offersExport = useOffered(PERMISSION.profileExportData);
  const offersDeletion = useOffered(PERMISSION.profileDeleteAccount);
  return (
    <AccountScreen
      canExportData={offersExport()}
      canDeleteAccount={offersDeletion()}
    />
  );
}
