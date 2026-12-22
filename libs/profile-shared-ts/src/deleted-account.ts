import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

export function isErasedAccount(profileId: string): boolean {
  return profileId.startsWith('deleted:');
}

export function deletedAccountSql(profileId: string): Sql<{ id: string }> {
  return sql<{ id: string }>`
    SELECT id FROM profile
    WHERE id = ${profileId} AND deleted_at IS NOT NULL`;
}
