import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { readOwnProfileRows } from './own-profile-batch-read';

export const ownProfile = defineQuery({
  name: 'ownProfile',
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
