import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';

import {
  BOOT_NOTIFICATIONS_UNREAD_COUNT,
  useNotificationsUnreadCountPublisher,
} from './notifications-unread-count-chrome';
import { PushLive } from './push-live';
import type { PushSwitch } from './push-switch';
import {
  useNewestUnreadAt,
  useNotificationArrivalCue,
} from './use-notification-arrival-cue';
import { useNotificationsUnreadCount } from './use-notifications-unread-count';

export function NotificationsUnreadCountLiveBridge(props: {
  readonly onPush: (push: PushSwitch | null) => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const publish = useNotificationsUnreadCountPublisher();
  const unreadCount = useNotificationsUnreadCount();
  useNotificationArrivalCue(useNewestUnreadAt());
  createSteadyEffect(
    () => unreadCount(),
    (count) => {
      if (count !== null) publish(count);
    }
  );
  onCleanup(() => {
    publish(BOOT_NOTIFICATIONS_UNREAD_COUNT);
  });
  return (
    <>
      <PushLive publish={props.onPush} />
      {props.children}
    </>
  );
}
