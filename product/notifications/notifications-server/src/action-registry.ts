import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { RaisedNumbers } from '@platform/sync-engine-server/numbered-transaction';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { Notification } from '@product/notifications-shared/notification';
import { NotificationsError } from '@product/notifications-shared/notifications-errors';

export type NotificationActionContext = {
  readonly db: SqlClient;
  readonly actorId: string;
  readonly deviceId: string;
  readonly interaction: Notification;
  readonly actionId: string;
  readonly clock: Clock;
  readonly createId: CreateId;
};

export type NotificationActionEffects = {
  readonly notifyUserIds: readonly string[];
  readonly numbers: RaisedNumbers;
  readonly tables?: readonly string[];
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
};

export type NotificationActionHandler = (
  ctx: NotificationActionContext
) => Promise<NotificationActionEffects>;

const handlers = new Map<string, NotificationActionHandler>();

export function registerNotificationActionHandler(
  namespace: string,
  handler: NotificationActionHandler
): void {
  handlers.set(namespace, handler);
}

export async function dispatchNotificationAction(
  ctx: NotificationActionContext
): Promise<NotificationActionEffects> {
  const handler = handlers.get(ctx.interaction.sourceNamespace);
  if (handler === undefined)
    throw new NotificationsError(
      'NOTIFICATIONS_HANDLER_MISSING',
      `No action handler registered for ${ctx.interaction.sourceNamespace}`
    );
  return handler(ctx);
}
