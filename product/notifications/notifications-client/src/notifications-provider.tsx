import { deferredComponent } from '@platform/async-client/deferred-component';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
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
