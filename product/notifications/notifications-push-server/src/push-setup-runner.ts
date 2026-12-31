import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { PushSender } from '@platform/web-push-server/push-sender';
import { pushSetup } from '@product/notifications-push-shared/push-setup-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';

export function createPushSetupRunner(
  push: Pick<PushSender, 'serverKey'> | null
) {
  return implementQuery(pushSetup, {
    authorize: queryRequires(PERMISSION.notificationsReceive),
    run: async ({ db, env }) => {
      if (push === null)
        return { serverKey: null, endpoint: null, turnedOn: false };
      const [serverKey, devices] = await Promise.all([
        push.serverKey(),
        db.query(sql`
          SELECT device_id,
                 CASE WHEN device_id = ${env.deviceId} THEN endpoint END AS endpoint,
                 CASE WHEN device_id = ${env.deviceId} THEN quiet_zone END AS quiet_zone
            FROM notifications_push_devices
           WHERE user_id = ${env.actorId}
             AND deleted_at IS NULL
           ORDER BY CASE WHEN device_id = ${env.deviceId} THEN 0 ELSE 1 END, id
           LIMIT 2`),
      ]);
      const device = devices.find((row) => row['device_id'] === env.deviceId);
      const endpoint = device?.['endpoint'];
      const quietZone = device?.['quiet_zone'];
      return {
        serverKey,
        endpoint: typeof endpoint === 'string' ? endpoint : null,
        turnedOn: device !== undefined,
        ...(devices.some((row) => row['device_id'] !== env.deviceId) && {
          otherDevices: true as const,
        }),
        ...(typeof quietZone === 'string' && { quietZone }),
      };
    },
  });
}
