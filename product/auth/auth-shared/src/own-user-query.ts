import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { readOwnUserRows } from './own-auth-batch-read';

export const ownUser = defineQuery({
  name: 'ownUser',
  async run(ctx) {
    const rows = await readOwnUserRows(ctx, () =>
      ctx.db.query(
        sql`SELECT id, created_at, is_anon, deleted_at FROM auth_users WHERE id = ${ctx.env.actorId} ORDER BY id`
      )
    );
    return { auth_users: rows };
  },
});
