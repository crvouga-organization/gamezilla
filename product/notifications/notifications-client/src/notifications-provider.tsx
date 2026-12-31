import { deferredComponent } from '@platform/async-client/deferred-component';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import {
  DeviceNoticesSlot,
  type VisibleTurn,
  VisibleTurnSlot,
} from '@product/app-module-client/device-notices-slot';
import { useMyId } from '@product/auth-client/use-current-user';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { useNotificationSources } from './notification-sources';
import { NotificationsProviderRegistry } from './notifications-provider-registry';
import type { PushSwitch } from './push-switch';
import { PushSwitchContext } from './push-switch-context';

const NotificationsUnreadCountLiveBridge = deferredComponent(
  () => import('./notifications-unread-count-live-bridge'),
  'NotificationsUnreadCountLiveBridge',
  { fallback: () => null }
);

const PushSettingsSection = deferredComponent(
  () => import('./push-settings-section'),
  'PushSettingsSection',
  { fallback: () => null }
);

const ReadVisibleTurn = deferredComponent(
  () => import('./visible-turn'),
  'ReadVisibleTurn',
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
  const [push, setPush] = createSignal<PushSwitch | null>(null);
  const BoardTurn = (turn: VisibleTurn) => (
    <Show when={canReceive() && dbReady()}>
      <ReadVisibleTurn gameId={turn.gameId} revision={turn.revision} />
    </Show>
  );

  return (
    <NotificationsProviderRegistry userId={userId()} providers={providers()}>
      <PushSwitchContext value={push}>
        <Show when={dbReady()}>
          <NotificationsUnreadCountLiveBridge onPush={setPush}>
            {null}
          </NotificationsUnreadCountLiveBridge>
        </Show>
        <DeviceNoticesSlot value={PushSettingsSection}>
          <VisibleTurnSlot value={BoardTurn}>{props.children}</VisibleTurnSlot>
        </DeviceNoticesSlot>
      </PushSwitchContext>
    </NotificationsProviderRegistry>
  );
}
