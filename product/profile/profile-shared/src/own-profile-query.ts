import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readOwnProfileRows } from './own-profile-batch-read';

export const ownProfile = defineQuery({
  hydrates: ['profile'],
  name: 'ownProfile',
  changesWith: 'owner',
  async run(ctx) {
    const rows = await readOwnProfileRows(ctx, () =>
      ctx.db.query(sql`
        SELECT id, created_at, username, username_norm, avatar_config, username_changed_at, account_kind, deleted_at
        FROM profile
        WHERE id = ${ctx.env.actorId}
        ORDER BY id
      `)
    );
    return { profile: rows };
  },
});
