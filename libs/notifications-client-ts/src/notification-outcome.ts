import type { NotificationAction } from '@libs/notifications-shared-ts/notification-action';
import type { OperationOutcome } from '@pkgs/ui-semantic-client-ts/semantic-action';

export function notificationOutcome(
  action: Pick<NotificationAction, 'soundKey'> | undefined
): OperationOutcome | undefined {
  const key = action?.soundKey;
  switch (key) {
    case 'space-joined':
    case 'friend-request-sent':
    case 'friend-request-accepted':
    case 'friend-request-declined':
      return key;
    default:
      return undefined;
  }
}
