import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readOwnAccountPrivacyRows } from './account-privacy-batch-read';

export const ownAccountPrivacy = defineQuery({
  hydrates: ['profile_account_privacy'],
  name: 'ownAccountPrivacy',
  changesWith: 'owner',
  async run(ctx) {
    return {
      profile_account_privacy: await readOwnAccountPrivacyRows(ctx, () =>
        ctx.db.query(sql`
          SELECT id, owner_id, created_at, updated_at, deleted_at, deletion_at, erase_by, erased_at, export_status, requested_at, ready_at, cancellation_status, legal_purpose, legal_end_condition
          FROM profile_account_privacy WHERE owner_id = ${ctx.env.actorId} ORDER BY id
        `)
      ),
    };
  },
});
