import type { SqlTx } from '@platform/sql-client-shared/interface';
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

export function isAnonFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't';
}

export async function isGuestUser(
  db: Pick<SqlTx, 'query'>,
  userId: string
): Promise<boolean | null> {
  const rows = await db.query(sql<{ readonly is_anon: unknown }>`
    SELECT is_anon FROM auth_users WHERE id = ${userId} AND deleted_at IS NULL LIMIT 1
  `);
  const row = rows[0];
  return row === undefined ? null : isAnonFlag(row.is_anon);
}
