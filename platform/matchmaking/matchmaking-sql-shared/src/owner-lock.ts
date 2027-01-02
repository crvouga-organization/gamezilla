import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';

export function hasPostgresRowLocking(tx: SqlTx): boolean {
  return 'dbScope' in tx && tx.dbScope !== undefined;
}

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
  const proof =
    guard === undefined
      ? sql``
      : sql`, EXISTS (${guard.select(sql`o.id`)} FOR UPDATE) AS authorized`;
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

export type PartitionAndOwnerLockRow = {
  readonly accepted_count: string | null;
  readonly owner_id: string | null;
  readonly current_id: string | null;
  readonly available: boolean | number | null;
  readonly current_waiting: boolean | number | null;
  readonly authorized?: boolean | null;
};

export async function lockPartitionAndOwnerRowForBegin(
  tx: SqlTx,
  args: {
    readonly partitionId: string;
    readonly signature: string;
    readonly groupSize: number;
    readonly nowMs: number;
    readonly ownerId: string;
    readonly guard?: OwnerLockGuard | undefined;
  }
): Promise<PartitionAndOwnerLockRow | undefined> {
  const iso = new Date(args.nowMs).toISOString();
  const proof =
    args.guard === undefined
      ? sql``
      : sql`, (SELECT EXISTS (${args.guard.select(sql`o.id`)} FOR UPDATE) FROM locked_owner AS o) AS authorized`;
  const [row] = await tx.query(sql<PartitionAndOwnerLockRow>`
    WITH existing_partition AS MATERIALIZED (
      SELECT accepted_count FROM matchmaking_active_partitions
      WHERE id = ${args.partitionId} FOR UPDATE
    ), created_partition AS (
      INSERT INTO matchmaking_active_partitions
        (id, partition_signature, group_size, first_seen_at, accepted_count, created_at, updated_at, deleted_at)
      SELECT ${args.partitionId}, ${args.signature}, ${args.groupSize}, ${args.nowMs}, ${0}, ${iso}, ${iso}, ${null}
      WHERE NOT EXISTS (SELECT 1 FROM existing_partition)
      ON CONFLICT (id) DO NOTHING RETURNING accepted_count
    ), locked_owner AS MATERIALIZED (
      SELECT id, current_id, available FROM matchmaking_owners
      WHERE id = ${args.ownerId} FOR UPDATE
    )
    SELECT
      (SELECT CAST(accepted_count AS text) FROM existing_partition
       UNION ALL SELECT CAST(accepted_count AS text) FROM created_partition
       LIMIT 1) AS accepted_count,
      (SELECT id FROM locked_owner) AS owner_id,
      (SELECT current_id FROM locked_owner) AS current_id,
      (SELECT available FROM locked_owner) AS available,
      (SELECT CASE WHEN o.current_id IS NULL THEN FALSE
                   WHEN w.id IS NOT NULL THEN w.deleted_at IS NULL
              END
       FROM locked_owner AS o
       LEFT JOIN matchmaking_waiting AS w ON w.id = o.current_id AND w.owner_id = o.id) AS current_waiting${proof}`);
  if (
    args.guard !== undefined &&
    row !== undefined &&
    row.owner_id !== null &&
    row.authorized !== true
  )
    args.guard.refuse();
  return row;
}

export type LockedPartitionPass = {
  readonly partition_found: number | string;
  readonly waiting: unknown;
  readonly restrictions: unknown;
  readonly scanned: unknown;
};

export async function readLockedPartitionPass(
  tx: SqlTx,
  args: {
    readonly partitionId: string;
    readonly partitionSignature: string;
    readonly groupSize: number;
    readonly restrictionScanQuery: Sql<{
      readonly owner_a: string;
      readonly owner_b: string;
    }>;
  }
): Promise<LockedPartitionPass | undefined> {
  const [combined] = await tx.query(sql<LockedPartitionPass>`
      WITH locked_partition AS MATERIALIZED (
        SELECT id FROM matchmaking_active_partitions
        WHERE id = ${args.partitionId} FOR UPDATE
      ), waiting AS MATERIALIZED (
        SELECT w.id, w.owner_id, w.joined_at, w.data, w.formulas, w.metadata
        FROM matchmaking_waiting AS w JOIN matchmaking_owners AS o ON o.id = w.owner_id
        WHERE w.partition_signature = ${args.partitionSignature} AND w.group_size = ${args.groupSize}
          AND w.deleted_at IS NULL AND o.available = ${true} AND o.current_id = w.id
        ORDER BY w.accepted_order ASC
      ), restrictions AS MATERIALIZED (
        SELECT r.owner_a, r.owner_b FROM matchmaking_restrictions AS r
        JOIN matchmaking_waiting AS a ON a.owner_id = r.owner_a AND a.deleted_at IS NULL
        JOIN matchmaking_waiting AS b ON b.owner_id = r.owner_b AND b.deleted_at IS NULL
        WHERE r.restricted = ${true} AND r.deleted_at IS NULL
          AND a.partition_signature = ${args.partitionSignature} AND a.group_size = ${args.groupSize}
          AND b.partition_signature = ${args.partitionSignature} AND b.group_size = ${args.groupSize}
      ), scanned AS MATERIALIZED (${args.restrictionScanQuery})
      SELECT
        (SELECT count(*) FROM locked_partition) AS partition_found,
        (SELECT json_agg(_w) FROM waiting AS _w) AS waiting,
        (SELECT json_agg(_r) FROM restrictions AS _r) AS restrictions,
        (SELECT json_agg(_s) FROM scanned AS _s) AS scanned`);
  return combined;
}
