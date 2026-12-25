import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';

export async function nextAttemptActivity(
  tx: MutationDb,
  ownerId: string
): Promise<number> {
  const rows = await tx.query(sql<{ latest: number | null }>`
    SELECT MAX(activity_order) AS latest FROM puzzle_content_attempts WHERE owner_id = ${ownerId}
  `);
  return (rows[0]?.latest ?? 0) + 1;
}
