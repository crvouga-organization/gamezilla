import { present } from '@platform/assert-shared/present';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  hasPostgresRowLocking,
  lockOrCreatePartitionForUpdate,
  lockPartitionRowForUpdate,
} from './owner-lock';
import { activePartitionId } from './tables';

function readAcceptedCount(value: number | string | null | undefined): number {
  const count = Number(value ?? 0);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

type Partition = {
  readonly signature: string;
  readonly groupSize: number;
  readonly nowMs: number;
};

export async function lockPartitionForBegin(
  tx: SqlTx,
  args: Partition
): Promise<number | undefined> {
  if (!hasPostgresRowLocking(tx)) return lockPartition(tx, args);
  const id = activePartitionId(args.signature, args.groupSize);
  const row = await lockOrCreatePartitionForUpdate(tx, id, args);
  if (row !== undefined) return readAcceptedCount(row.accepted_count);
  // READ COMMITTED needs a new snapshot to lock a concurrent winner.
  const [winner] = await lockPartitionRowForUpdate(tx, id);
  return readAcceptedCount(
    present(winner, 'matchmaking: partition disappeared').accepted_count
  );
}

export async function lockPartition(
  tx: SqlTx,
  args: Partition
): Promise<number | undefined> {
  const id = activePartitionId(args.signature, args.groupSize);
  if (hasPostgresRowLocking(tx)) {
    const locked = await lockPartitionRowForUpdate(tx, id);
    if (locked[0] !== undefined)
      return readAcceptedCount(locked[0].accepted_count);
  }
  const iso = new Date(args.nowMs).toISOString();
  await tx.run(sql<void>`INSERT INTO matchmaking_active_partitions
    (id, partition_signature, group_size, first_seen_at, accepted_count, created_at, updated_at, deleted_at)
    VALUES (${id}, ${args.signature}, ${args.groupSize},
      ${args.nowMs}, ${0}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO NOTHING`);
  if (hasPostgresRowLocking(tx)) {
    const locked = await lockPartitionRowForUpdate(tx, id);
    return locked[0] === undefined
      ? undefined
      : readAcceptedCount(locked[0].accepted_count);
  }
  return undefined;
}
