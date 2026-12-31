import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';
import type { CreateId } from '@platform/uuid-shared/create-id';
import {
  pushDevicesOf,
  sendPushesLater,
  turnDeviceOf,
} from '@product/notifications-push-server/push-due';
import {
  type Notification,
  TURN_NOTICE,
} from '@product/notifications-shared/notification';
import { buildNotificationId } from '@product/notifications-shared/notification-id';
import { NotificationsError } from '@product/notifications-shared/notifications-errors';
import type {
  DeactivateNotificationInput,
  PublishNotificationInput,
} from '@product/notifications-shared/publish-types';
import { rowToNotification } from '@product/notifications-shared/row-mapper';
import {
  findById,
  findBySource,
  upsertNotificationSql,
} from './publish-helpers';

export async function publishNotification(
  db: SqlTx,
  input: PublishNotificationInput,
  now: () => number,
  createId: CreateId
): Promise<Notification> {
  const id = buildNotificationId(input.source, input.userId);
  const atMs = now();
  const turn = input.source.type === TURN_NOTICE;
  const [pushDevices] = await Promise.all([
    turn && input.payload?.['reminder'] === true
      ? []
      : (turn ? turnDeviceOf : pushDevicesOf)(db, input.userId),
    db.run(upsertNotificationSql(input, () => atMs, createId)),
  ]);

  const row = await findById(db, id);
  if (row === null) {
    throw new NotificationsError(
      'NOTIFICATIONS_NOT_FOUND',
      'Notification publish failed'
    );
  }
  const notification = rowToNotification(row);
  if (
    !notification.pushMuted &&
    new Date(notification.createdAt).getTime() === atMs
  )
    await sendPushesLater(db, pushDevices, {
      notificationId: id,
      atMs,
      urgent: input.urgent === true,
      createId,
    });
  return notification;
}

export async function deactivateNotification(
  db: SqlTx,
  input: DeactivateNotificationInput,
  now: () => number
): Promise<boolean> {
  const nowIso = managedUpdatedAtIso(now);
  const result = await db.run(
    sql<void>`
      UPDATE notifications
         SET active = FALSE,
             updated_at = ${nowIso}
       WHERE user_id = ${input.userId}
         AND source_namespace = ${input.source.namespace}
         AND source_type = ${input.source.type}
         AND source_id = ${input.source.id}
         AND active = TRUE`
  );
  return result.changes > 0;
}

export async function findNotificationById(
  db: Pick<SqlTx, 'query'>,
  actorId: string,
  interactionId: string
): Promise<Notification | null> {
  const row = await findById(db, interactionId);
  if (row === null || row.user_id !== actorId) return null;
  return rowToNotification(row);
}

export async function findNotificationBySource(
  db: SqlTx,
  lookup: {
    readonly userId: string;
    readonly source: PublishNotificationInput['source'];
  }
): Promise<Notification | null> {
  const row = await findBySource(db, {
    userId: lookup.userId,
    ...lookup.source,
  });
  if (row === null) return null;
  return rowToNotification(row);
}
