import type { AppModeration } from '@product/moderation-shared/policy';
import { mustShowEveryPush } from '@product/notifications-push-shared/push-address';
import type { Notification } from '@product/notifications-shared/notification';
import { displayNotification } from '@product/notifications-shared/notification-display';

const INBOX = '/notifications';

function pathOf({ deepLink }: Notification): string {
  if (deepLink === undefined) return INBOX;
  return Object.entries(deepLink.params ?? {}).reduce(
    (path, [slot, value]) =>
      path.replaceAll(`[${slot}]`, encodeURIComponent(value)),
    deepLink.path
  );
}

export function pushText(
  moderation: AppModeration,
  notification: Notification,
  endpoint: string
): string {
  const { id, title, subtitle, body } = displayNotification(
    moderation,
    notification
  );
  return JSON.stringify({
    id,
    title,
    body: [subtitle, body].filter((line) => line !== undefined).join('\n'),
    path: pathOf(notification),
    always: mustShowEveryPush(endpoint),
  });
}
