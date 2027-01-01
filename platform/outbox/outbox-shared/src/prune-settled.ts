import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';

// Safe at 24h: only fully processed, reconciled events past available_at are
// removed (unprocessed/errored/future rows stay indefinitely). 24h is 24x the
// 60m reconciliation window and 288x the longest recurring slot period (5m).
export const OUTBOX_RETENTION_MS = 86_400_000;

export async function pruneSettledOutbox(
  db: SqlClient,
  args: {
    readonly nowMs: number;
    readonly reconciledMs: number;
    readonly limit: number;
  }
): Promise<number> {
  assert.positiveInteger(args.limit, 'outbox prune limit must be positive');
  const cutoff = new Date(
    Math.min(args.nowMs - OUTBOX_RETENTION_MS, args.reconciledMs)
  ).toISOString();
  return db.transaction(async (tx) => {
    const pruned = await tx.query(sql<{ id: string }>`
      DELETE FROM outbox_events
       WHERE outbox_events.id IN (
         SELECT e.id
           FROM outbox_events AS e
          WHERE e.created_at <= ${cutoff}
            AND (e.available_at IS NULL OR e.available_at <= ${cutoff})
            AND NOT EXISTS (
              SELECT 1
                FROM outbox_deliveries AS d
               WHERE d.event_id = e.id
                 AND d.deleted_at IS NULL
                 AND (d.processed_at IS NULL OR d.processed_at > ${cutoff})
            )
          ORDER BY e.created_at, e.id
          LIMIT ${args.limit}
       )
      RETURNING outbox_events.id
    `);
    const ids: readonly string[] = pruned.map((row) => row.id);
    if (ids.length > 0)
      await tx.run(
        sql`DELETE FROM outbox_deliveries WHERE outbox_deliveries.event_id IN (${join(ids)})`
      );
    return ids.length;
  });
}
