import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readOwnAccountDeviceRows } from './own-auth-batch-read';

export const ownAccountDevices = defineQuery({
  hydrates: ['auth_account_devices'],
  name: 'ownAccountDevices',
  changesWith: 'owner',
  heldByNewOwner: true,
  limit: 500,
  async run(ctx) {
    const rows = await readOwnAccountDeviceRows(ctx, () =>
      ctx.db.query(sql`
        SELECT id, user_id, device_id, created_at, updated_at, deleted_at
        FROM auth_account_devices
        WHERE user_id = ${ctx.env.actorId}
        UNION
        SELECT id, user_id, device_id, created_at, updated_at, deleted_at
        FROM auth_account_devices
        WHERE device_id = ${ctx.env.deviceId}
        ORDER BY id
      `)
    );
    return { auth_account_devices: rows };
  },
});
