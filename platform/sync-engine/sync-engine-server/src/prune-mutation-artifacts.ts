import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';

export async function pruneMutationArtifacts(
  db: Pick<SqlClient, 'run'>,
  olderThanMs: number,
  now: Date
): Promise<void> {
  const cutoff = new Date(now.getTime() - olderThanMs).toISOString();
  const updatedAt = managedUpdatedAtIso(() => now.getTime());
  await db.run(sql`
    UPDATE sync_engine_write_rejections
    SET deleted_at = ${updatedAt}, updated_at = ${updatedAt}
    WHERE acknowledged = ${1}
      AND deleted_at IS NULL
      AND created_at < ${cutoff}
  `);
}
