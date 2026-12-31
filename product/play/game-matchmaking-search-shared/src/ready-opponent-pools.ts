import { deleteWaitingIdsQuery } from '@platform/matchmaking-sql-shared/matchmaker-queries';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { MONITOR_SIGNATURE_PATTERN } from './pool-names';

const MONITOR_WAIT_MS = 120_000;

const monitorIdentity = sql`a.provider = 'idp' AND a.external_id LIKE 'synthetic-monitor:%'
  AND a.deleted_at IS NULL`;

export async function isMonitorAccount(
  tx: SqlTx,
  ownerId: string
): Promise<boolean> {
  const rows = await tx.query(sql<{ user_id: string }>`
    SELECT a.user_id FROM auth_external_accounts AS a
    WHERE a.user_id = ${ownerId} AND ${monitorIdentity}`);
  return rows.length > 0;
}

export async function readyOpponentPools(
  tx: SqlTx,
  sizes: readonly number[],
  nowMs: number,
  endedOwners: string[]
): Promise<ReadonlySet<string>> {
  if (sizes.length === 0) return new Set();
  const rows = await tx.query(sql<{
    partition_signature: string;
    obsolete: string | null;
  }>`
    WITH waits AS (
      SELECT w.partition_signature, w.group_size,
        CASE WHEN s.id IS NULL OR s.lease_until_ms IS NULL OR s.lease_until_ms <= ${nowMs}
          OR (s.space_id IS NOT NULL AND room.id IS NULL) THEN w.id
          -- End pre-split tickets on deploy so a renewed legacy search cannot wait forever.
          WHEN w.partition_signature NOT LIKE '%,"casual"]' AND w.partition_signature NOT LIKE '%,"rated"]' THEN w.id
          WHEN w.partition_signature LIKE ${MONITOR_SIGNATURE_PATTERN}
          THEN CASE WHEN a.user_id IS NULL OR w.joined_at <= ${nowMs - MONITOR_WAIT_MS} THEN w.id END
          WHEN a.user_id IS NOT NULL THEN w.id END AS obsolete
      FROM matchmaking_waiting AS w
      JOIN matchmaking_owners AS o ON o.id = w.owner_id
      LEFT JOIN chess_opponent_searches AS s ON s.owner_id = w.owner_id AND s.search_id = w.id
        AND s.standing = 'waiting' AND s.deleted_at IS NULL
      LEFT JOIN spaces AS room ON room.id = s.space_id AND room.host_member_id = w.owner_id
        AND room.stopped_at IS NULL AND room.ended_at IS NULL AND room.deleted_at IS NULL
      LEFT JOIN auth_external_accounts AS a ON a.user_id = w.owner_id
        AND ${monitorIdentity}
      WHERE w.group_size IN (${join(sizes)}) AND w.deleted_at IS NULL
        AND o.available = ${true} AND o.current_id = w.id
    )
    SELECT partition_signature, obsolete FROM waits
    GROUP BY partition_signature, group_size, obsolete
    HAVING obsolete IS NOT NULL OR COUNT(*) >= group_size`);
  const ready = new Set<string>();
  const obsolete: string[] = [];
  for (const row of rows) {
    if (row.obsolete === null) ready.add(row.partition_signature);
    else obsolete.push(row.obsolete);
  }
  if (obsolete.length > 0) {
    const nowIso = new Date(nowMs).toISOString();
    const ended = await tx.query(
      deleteWaitingIdsQuery({ ids: obsolete, nowMs, nowIso })
    );
    if (ended.length > 0) {
      const owners = await tx.query(sql<{
        owner_id: string;
      }>`UPDATE chess_opponent_searches
        SET standing = 'ended', observed_at_ms = ${nowMs}, updated_at = ${nowIso}
        WHERE search_id IN (${join(ended.map((row) => row.id))})
          AND standing = 'waiting' AND deleted_at IS NULL RETURNING owner_id`);
      endedOwners.push(...owners.map((row) => row.owner_id));
    }
  }
  return ready;
}
