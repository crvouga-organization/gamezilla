import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

export const OBSERVABILITY_EVENT_RETENTION_MS = 30 * 86_400_000;

export async function pruneObservabilityEvents(
  db: Pick<SqlClient, 'query'>,
  args: { readonly nowMs: number; readonly limit: number }
): Promise<number> {
  assert.positiveInteger(args.limit, 'event prune limit must be positive');
  const cutoff = new Date(
    args.nowMs - OBSERVABILITY_EVENT_RETENTION_MS
  ).toISOString();
  const pruned = await db.query(sql<{ ok: number }>`
    DELETE FROM sync_engine_observability_events
     WHERE sync_engine_observability_events.id IN (
       SELECT e.id
         FROM sync_engine_observability_events AS e
        WHERE e.created_at <= ${cutoff}
        ORDER BY e.created_at, e.id
        LIMIT ${args.limit}
     )
    RETURNING 1 AS ok
  `);
  return pruned.length;
}
