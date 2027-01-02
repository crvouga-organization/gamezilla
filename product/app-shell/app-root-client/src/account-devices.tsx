import { useClientEnv } from '@product/app-env-client/client-env-context';
import { AccountDevicesScreen } from '@product/auth-devices-client/account-devices-screen';
import type { JSX } from '@solidjs/web';

export default function AccountDevicesRoute(): JSX.Element {
  const env = useClientEnv();
  return <AccountDevicesScreen serverDemand={env.serverDemand} />;
}
