import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createComponent, onSettled } from 'solid-js';
import AccountRoute from './account';

export default function AccountProvidersStub(): JSX.Element {
  const router = useRouter();
  onSettled(() => router.replace('/more/account'));
  return createComponent(AccountRoute, {});
}
