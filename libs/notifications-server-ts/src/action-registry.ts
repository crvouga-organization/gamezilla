import type { Notification } from '@libs/notifications-shared-ts/notification';
import { NotificationsError } from '@libs/notifications-shared-ts/notifications-errors';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';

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

export function dispatchNotificationAction(
  ctx: NotificationActionContext
): Promise<NotificationActionEffects> {
  return new Promise<NotificationActionEffects>((resolve) => {
    const handler = handlers.get(ctx.interaction.sourceNamespace);
    if (handler === undefined)
      throw new NotificationsError(
        'NOTIFICATIONS_HANDLER_MISSING',
        `No action handler registered for ${ctx.interaction.sourceNamespace}`
      );
    resolve(handler(ctx));
  });
}
