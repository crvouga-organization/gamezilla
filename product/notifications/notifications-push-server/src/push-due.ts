import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { CreateId } from '@platform/uuid-shared/create-id';

const MOST_DEVICES = 10;
const SEEN_IN_THE_APP_FIRST_MS = 60_000;

export type PushDuePayload = {
  readonly notificationId: string;
  readonly raisedAt: string;
  readonly pushDeviceId: string;
  readonly urgent: boolean;
};

export const PushDue = createMessageNamespace('notifications')(
  'push-due',
  (p): p is PushDuePayload =>
    isPlainRecord(p) &&
    typeof p['notificationId'] === 'string' &&
    typeof p['raisedAt'] === 'string' &&
    typeof p['pushDeviceId'] === 'string' &&
    typeof p['urgent'] === 'boolean'
);

export async function pushDevicesOf(
  tx: Pick<SqlTx, 'query'>,
  userId: string
): Promise<readonly string[]> {
  const rows = await tx.query(sql<{ id: string }>`
    SELECT id
      FROM notifications_push_devices
     WHERE user_id = ${userId}
       AND endpoint IS NOT NULL
       AND deleted_at IS NULL
     ORDER BY updated_at DESC, id
     LIMIT ${MOST_DEVICES}`);
  return rows.map((row) => row.id);
}

export async function sendPushesLater(
  tx: SqlTx,
  devices: readonly string[],
  raised: {
    readonly notificationId: string;
    readonly atMs: number;
    readonly urgent: boolean;
    readonly createId: CreateId;
  }
): Promise<void> {
  const { notificationId, atMs, urgent, createId } = raised;
  const raisedAt = new Date(atMs).toISOString();
  const outbox = new Outbox({
    tx,
    env: { now: () => new Date(atMs), createId },
  });
  await Promise.all(
    devices.map((pushDeviceId) =>
      outbox.send({
        id: `notifications.push:${JSON.stringify([notificationId, raisedAt, pushDeviceId])}`,
        message: PushDue({ notificationId, raisedAt, pushDeviceId, urgent }),
        availableAt: new Date(atMs + (urgent ? 0 : SEEN_IN_THE_APP_FIRST_MS)),
      })
    )
  );
}
