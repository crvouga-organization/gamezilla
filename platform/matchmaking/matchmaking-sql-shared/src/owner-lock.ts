import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';

export function hasPostgresRowLocking(tx: SqlTx): boolean {
  return 'dbScope' in tx && tx.dbScope !== undefined;
}

// A trusted server-side port supplies the SELECT for the exact row that
// authorizes this owner. The platform supplies the owner and the lock mode.
export type OwnerLockGuard = {
  readonly select: (ownerId: Sql<unknown>) => Sql<unknown>;
  readonly refuse: () => never;
};

export async function requireOwnerGuard(
  tx: SqlTx,
  ownerId: string,
  guard: OwnerLockGuard
): Promise<void> {
  const lock = hasPostgresRowLocking(tx) ? sql`FOR UPDATE` : sql``;
  const rows = await tx.query(sql<{ readonly ok: number }>`
    ${guard.select(sql`${ownerId}`)} ${lock}`);
  if (rows.length !== 1) guard.refuse();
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
>(tx: SqlTx, ownerId: string, guard?: OwnerLockGuard): Promise<T[]> {
  // Correlate with the locked owner so the dependent row is always locked second.
  const proof =
    guard === undefined
      ? sql``
      : sql`, EXISTS (${guard.select(sql`o.id`)} FOR UPDATE) AS authorized`;
  // FOR UPDATE can return a newer owner after waiting for another join.
  // If that ticket is outside this snapshot, NULL forces a fresh lookup.
  const rows = await tx.query(sql<T & { readonly authorized?: boolean }>`
    WITH locked_owner AS (
      SELECT id, current_id, available FROM matchmaking_owners
      WHERE id = ${ownerId}
      FOR UPDATE
    )
    SELECT o.current_id, o.available,
      CASE WHEN o.current_id IS NULL THEN FALSE
           WHEN w.id IS NOT NULL THEN w.deleted_at IS NULL
      END AS current_waiting${proof}
    FROM locked_owner AS o
    LEFT JOIN matchmaking_waiting AS w ON w.id = o.current_id
      AND w.owner_id = o.id`);
  if (
    guard !== undefined &&
    rows[0] !== undefined &&
    rows[0].authorized !== true
  )
    guard.refuse();
  return rows;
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
