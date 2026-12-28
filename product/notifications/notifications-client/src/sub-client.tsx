import { deferredComponent } from '@platform/async-client/deferred-component';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { defineSubClient } from '@product/app-module-client/client';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { AppNotificationsProvider } from './notifications-provider';
import {
  NotificationsUnreadCountRoot,
  useNotificationsUnreadCountChrome,
} from './notifications-unread-count-chrome';

const NotificationsScreen = deferredComponent(() => import('./notifications'));

function notificationsTabLabel(): string {
  const { t } = useLingui();
  return t`Notifications`;
}

export const NOTIFICATIONS_CLIENT = defineSubClient({
  name: 'notifications',
  prefetch: NotificationsScreen.preload,
  routes: [
    {
      path: '/notifications',
      tab: true,
      component: NotificationsScreen,
    },
  ],
  tabs: [
    {
      name: 'Notifications',
      href: '/notifications',
      order: 2,
      label: notificationsTabLabel,
      destination: { inbox: useNotificationsUnreadCountChrome },
      testID: Handles.tabNotifications,
      showInSpaceBar: true,
    },
  ],
  chrome: NotificationsUnreadCountRoot,
  session: AppNotificationsProvider,
});
