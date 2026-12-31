import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { PushSender } from '@platform/web-push-server/push-sender';
import type { AppModeration } from '@product/moderation-shared/policy';
import type { PushAddress } from '@product/notifications-push-shared/push-address';
import { forgetPushEndpoint } from '@product/notifications-push-shared/push-mutations';
import { TURN_NOTICE } from '@product/notifications-shared/notification';
import { rowToNotification } from '@product/notifications-shared/row-mapper';
import type { StoredNotificationRow } from '@product/notifications-shared/stored-notification-row';
import { PushDue, type PushDuePayload } from './push-due';
import { pushText } from './push-message';

import { pushWindow } from './quiet-hours';

const HOUR_MS = 3_600_000;
const NEWS_FOR_MS = 24 * HOUR_MS;
const URGENT_NEWS_FOR_MS = HOUR_MS;
const TRY_AGAIN = {
  maxAttempts: 4,
  backoffMs: [10_000, 60_000, 300_000],
};

export type PushDelivery = {
  readonly sender: PushSender;
  readonly moderation: () => AppModeration;
};

type UnseenRow = StoredNotificationRow & {
  readonly quiet_zone: string | null;
  readonly push_endpoint: string;
  readonly push_message_key: string;
  readonly push_message_secret: string;
  readonly push_server_key: string;
};

type Unseen = {
  readonly row: UnseenRow;
  readonly address: PushAddress;
};

async function stillUnseen(
  db: Pick<SqlTx, 'query'>,
  { notificationId, raisedAt, pushDeviceId }: PushDuePayload
): Promise<Unseen | null> {
  const [row] = await db.query(sql<UnseenRow>`
    SELECT n.*, p.quiet_zone,
           p.endpoint AS push_endpoint,
           p.message_key AS push_message_key,
           p.message_secret AS push_message_secret,
           p.server_key AS push_server_key
      FROM notifications AS n
      INNER JOIN notifications_push_devices AS p
              ON p.id = ${pushDeviceId}
             AND p.user_id = n.user_id
             AND p.endpoint IS NOT NULL
             AND p.deleted_at IS NULL
      INNER JOIN auth_devices AS d
              ON d.id = p.device_id
             AND d.user_id = p.user_id
             AND d.deleted_at IS NULL
     WHERE n.id = ${notificationId}
       AND n.created_at = ${raisedAt}
       AND n.active IS TRUE
       AND n.push_muted IS NOT TRUE
       AND n.read_at IS NULL
       AND n.archived_at IS NULL
       AND n.dismissed_at IS NULL
       AND n.deleted_at IS NULL`);
  if (row === undefined) return null;
  return {
    row,
    address: {
      endpoint: row.push_endpoint,
      messageKey: row.push_message_key,
      messageSecret: row.push_message_secret,
      serverKey: row.push_server_key,
    },
  };
}

async function claimTurn(
  db: Pick<SqlTx, 'run'>,
  due: PushDuePayload,
  revision: unknown
) {
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision))
    return false;
  const result = await db.run(sql`
    UPDATE notifications SET push_attempted_revision = ${revision}
     WHERE id = ${due.notificationId} AND created_at = ${due.raisedAt}
       AND active IS TRUE AND read_at IS NULL AND push_muted IS NOT TRUE
       AND archived_at IS NULL AND dismissed_at IS NULL AND deleted_at IS NULL
       AND (push_attempted_revision IS NULL OR push_attempted_revision < ${revision})`);
  return result.changes === 1;
}

export function createPushConsumer(push: PushDelivery | null) {
  return defineOutboxConsumer({
    id: 'notifications.push',
    delivery: 'background',
    on: PushDue,
    retryPolicy: TRY_AGAIN,
    prepare: async ({ db, clock }, due) => {
      if (push === null) return null;
      const { sender, moderation } = push;
      const keptForMs =
        Date.parse(due.raisedAt) +
        (due.urgent ? URGENT_NEWS_FOR_MS : NEWS_FOR_MS) -
        clock.now();
      if (keptForMs <= 0) return null;
      const unseen = await stillUnseen(db, due);
      if (unseen === null) return null;
      const { row, address } = unseen;
      if (address.serverKey !== (await sender.serverKey())) return null;
      const now = clock.now();
      const window = pushWindow(row.quiet_zone, now, keptForMs);
      if (window.keepForMs <= 0) return null;
      const notification = rowToNotification(row);
      if (
        row.source_type === TURN_NOTICE &&
        !(await claimTurn(db, due, notification.payload['revision']))
      )
        return null;
      const outcome = await sender.send({
        to: address,
        about: row.id,
        urgent: due.urgent,
        keptForMs: window.keepForMs,
        text: pushText(moderation(), notification, address.endpoint),
      });
      return outcome === 'gone'
        ? { userId: row.user_id, endpoint: address.endpoint }
        : null;
    },
    handler: async ({ tx, clock }, _due, gone) => {
      if (gone === null) return;
      await forgetPushEndpoint(
        tx,
        gone.endpoint,
        new Date(clock.now()).toISOString()
      );
      return { notifyUserIds: [gone.userId] };
    },
  });
}
