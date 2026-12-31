import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readDeletionReceiptRows } from './account-privacy-batch-read';

export const deletionReceipts = defineQuery({
  hydrates: ['profile_deletion_receipts'],
  name: 'deletionReceipts',
  changesWith: 'owner',
  heldByNewOwner: true,
  allowAnon: true,
  async run(ctx) {
    return {
      profile_deletion_receipts: await readDeletionReceiptRows(ctx, () =>
        ctx.db.query(sql`
          SELECT p.*
          FROM profile_deletion_receipts p
          JOIN auth_account_devices d ON d.user_id = p.owner_id
          WHERE d.device_id = ${ctx.env.deviceId}
          ORDER BY p.id
        `)
      ),
    };
  },
});
