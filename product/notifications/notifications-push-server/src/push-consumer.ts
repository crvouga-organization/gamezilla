import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { PushSender } from '@platform/web-push-server/push-sender';
import type { AppModeration } from '@product/moderation-shared/policy';
import type { PushAddress } from '@product/notifications-push-shared/push-address';
import { forgetPushEndpoint } from '@product/notifications-push-shared/push-mutations';
import { rowToNotification } from '@product/notifications-shared/row-mapper';
import type { StoredNotificationRow } from '@product/notifications-shared/stored-notification-row';
import { PushDue, type PushDuePayload } from './push-due';
import { pushText } from './push-message';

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
    SELECT n.*,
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
      const outcome = await sender.send({
        to: address,
        about: row.id,
        urgent: due.urgent,
        keptForMs,
        text: pushText(moderation(), rowToNotification(row), address.endpoint),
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
