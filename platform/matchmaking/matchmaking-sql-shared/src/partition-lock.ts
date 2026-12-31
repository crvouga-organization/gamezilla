import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { hasPostgresRowLocking, lockPartitionRowForUpdate } from './owner-lock';
import { activePartitionId } from './tables';

export async function lockPartition(
  tx: SqlTx,
  args: {
    readonly signature: string;
    readonly groupSize: number;
    readonly nowMs: number;
  }
): Promise<void> {
  const id = activePartitionId(args.signature, args.groupSize);
  if (hasPostgresRowLocking(tx)) {
    const locked = await lockPartitionRowForUpdate(tx, id);
    if (locked.length > 0) return;
  }
  const iso = new Date(args.nowMs).toISOString();
  await tx.run(sql<void>`INSERT INTO matchmaking_active_partitions
    (id, partition_signature, group_size, first_seen_at, accepted_count, created_at, updated_at, deleted_at)
    VALUES (${id}, ${args.signature}, ${args.groupSize},
      ${args.nowMs}, ${0}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO NOTHING`);
  if (hasPostgresRowLocking(tx)) {
    await lockPartitionRowForUpdate(tx, id);
  }
}
