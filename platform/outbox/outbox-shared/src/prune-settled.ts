import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';

export const OUTBOX_RETENTION_MS = 30 * 86_400_000;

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
            AND COALESCE(e.available_at, e.created_at) <= ${cutoff}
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
