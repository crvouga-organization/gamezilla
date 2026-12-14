import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationFeedback,
  MutationFeedbackScope,
} from './mutation-status';
import type { SyncEngine, WatchSubscription } from './sync-engine-port';

export function watchMutationFeedback(
  watch: SyncEngine['watch'],
  clientId: string,
  mutationName: string,
  scope: MutationFeedbackScope = {}
): WatchSubscription<readonly MutationFeedback[]> {
  for (const key of Object.keys(scope)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))
      throw new Error('Mutation feedback scope must name an argument field');
  }
  const keys: readonly string[] = Object.keys(scope);
  return watch(sql<MutationFeedback>`
    WITH latest AS (
      SELECT id, client_id, deleted_at
      FROM sync_engine_mutations
      WHERE client_id = ${clientId} AND name = ${mutationName}
        AND ${
          keys.length === 0
            ? sql`1 = 1`
            : join(
                keys.map(
                  (key) =>
                    sql`json_extract(args, ${`$.${key}`}) = ${scope[key]}`
                ),
                ' AND '
              )
        }
      ORDER BY seq DESC, id DESC
      LIMIT 1
    )
    SELECT latest.id AS "mutationId",
      CASE WHEN latest.deleted_at IS NULL THEN 'pending'
        WHEN r.id IS NOT NULL THEN 'rejected' ELSE 'confirmed' END AS status,
      r.id AS "rejectionId", r.code, r.message
    FROM latest
    LEFT JOIN sync_engine_write_rejections AS r
      ON r.mutation_id = latest.id AND r.client_id = latest.client_id
      AND r.deleted_at IS NULL
    WHERE r.id IS NULL OR r.acknowledged = ${0}
  `);
}
