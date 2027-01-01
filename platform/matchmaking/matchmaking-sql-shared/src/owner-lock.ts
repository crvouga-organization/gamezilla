import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';

export function hasPostgresRowLocking(tx: SqlTx): boolean {
  return 'dbScope' in tx && tx.dbScope !== undefined;
}

export async function lockOwnerRowForUpdate<T extends Record<string, unknown>>(
  tx: SqlTx,
  ownerId: string
): Promise<T[]> {
  return tx.query(sql<T>`
    SELECT current_id, available FROM matchmaking_owners
    WHERE id = ${ownerId}
    FOR UPDATE`);
}

export async function lockOwnerWithWaitingRowForUpdate<
  T extends Record<string, unknown>,
>(tx: SqlTx, ownerId: string): Promise<T[]> {
  return tx.query(sql<T>`
    WITH locked_owner AS (
      SELECT id, current_id, available FROM matchmaking_owners
      WHERE id = ${ownerId}
      FOR UPDATE
    )
    SELECT o.current_id, o.available, w.id IS NOT NULL AS current_waiting
    FROM locked_owner AS o
    LEFT JOIN matchmaking_waiting AS w ON w.id = o.current_id
      AND w.owner_id = o.id AND w.deleted_at IS NULL`);
}

export async function lockOwnerRowsForUpdate(
  tx: SqlTx,
  ownerIds: readonly string[]
): Promise<{ readonly id: string }[]> {
  if (ownerIds.length === 0) return [];
  return tx.query(sql<{ readonly id: string }>`
    SELECT id FROM matchmaking_owners
    WHERE id IN (${join(ownerIds)})
    ORDER BY id
    FOR UPDATE`);
}

export async function lockPartitionRowForUpdate(
  tx: SqlTx,
  partitionId: string
): Promise<
  {
    readonly id: string;
    readonly accepted_count?: number | string | null;
  }[]
> {
  return tx.query(sql<{
    readonly id: string;
    readonly accepted_count?: number | string | null;
  }>`
    SELECT id, accepted_count FROM matchmaking_active_partitions
    WHERE id = ${partitionId}
    FOR UPDATE`);
}

// Keep the hot path read-only. Insertion owns a new partition until commit.
// A concurrent creator can win ON CONFLICT outside this statement's snapshot.
export async function lockOrCreatePartitionForUpdate(
  tx: SqlTx,
  id: string,
  args: {
    readonly signature: string;
    readonly groupSize: number;
    readonly nowMs: number;
  }
) {
  const iso = new Date(args.nowMs).toISOString();
  const [partition] = await tx.query(sql<{
    readonly accepted_count: string | null;
  }>`
    WITH existing AS MATERIALIZED (
      SELECT accepted_count FROM matchmaking_active_partitions
      WHERE id = ${id} FOR UPDATE
    ), created AS (
      INSERT INTO matchmaking_active_partitions
        (id, partition_signature, group_size, first_seen_at, accepted_count, created_at, updated_at, deleted_at)
      SELECT ${id}, ${args.signature}, ${args.groupSize}, ${args.nowMs}, ${0}, ${iso}, ${iso}, ${null}
      WHERE NOT EXISTS (SELECT 1 FROM existing)
      ON CONFLICT (id) DO NOTHING RETURNING accepted_count
    )
    SELECT CAST(accepted_count AS text) AS accepted_count FROM existing
    UNION ALL SELECT CAST(accepted_count AS text) AS accepted_count FROM created`);
  return partition;
}
