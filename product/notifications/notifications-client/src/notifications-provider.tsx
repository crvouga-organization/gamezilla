import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useCan } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useNotificationSources } from './notification-sources';
import { NotificationsProviderRegistry } from './notifications-provider-registry';

const NotificationsUnreadCountLiveBridge = deferredComponent(
  () => import('./notifications-unread-count-live-bridge'),
  'NotificationsUnreadCountLiveBridge',
  { fallback: () => null }
);

export function AppNotificationsProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const dbReady = useLocalDbReady();
  const userId = useMyId();
  const canReceive = useCan(PERMISSION.notificationsReceive);
  const sources = useNotificationSources();

  const providers = createMemo(() => (canReceive() ? sources() : []));

  return (
    <NotificationsProviderRegistry userId={userId()} providers={providers()}>
      <Show when={dbReady()}>
        <NotificationsUnreadCountLiveBridge>
          {null}
        </NotificationsUnreadCountLiveBridge>
      </Show>
      {props.children}
    </NotificationsProviderRegistry>
  );
}
