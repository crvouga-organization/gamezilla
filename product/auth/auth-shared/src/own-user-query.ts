import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readOwnUserRows } from './own-auth-batch-read';

export const ownUser = defineQuery({
  hydrates: ['auth_users'],
  name: 'ownUser',
  changesWith: 'owner',
  async run(ctx) {
    const rows = await readOwnUserRows(ctx, () =>
      ctx.db.query(
        sql`SELECT id, created_at, is_anon, deleted_at FROM auth_users WHERE id = ${ctx.env.actorId} ORDER BY id`
      )
    );
    return { auth_users: rows };
  },
});
