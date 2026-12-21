import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export async function seedAccount(
  db: SqlClient,
  id: string,
  joinedAt: string
): Promise<void> {
  await db.run(sql`
    INSERT INTO auth_users (id, is_anon, created_at, updated_at)
    VALUES (${id}, ${false}, ${joinedAt}, ${joinedAt})
    ON CONFLICT (id) DO NOTHING
  `);
}
