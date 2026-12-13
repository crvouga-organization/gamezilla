import sql, { empty, join } from '@pkgs/sql-root-shared-ts/sql';
import { unleased } from './delivery-claim';
import type { DrainOutboxDeps } from './drain';
import {
  expectedCountCase,
  matchingConsumerPredicate,
  OUTBOX_RECONCILIATION_WINDOW_MS,
  outboxScopeKind,
  outboxScopePredicate,
} from './ensure-deliveries';

export async function hasDueOutboxWork(
  args: Pick<
    DrainOutboxDeps,
    | 'db'
    | 'clock'
    | 'registry'
    | 'eventIds'
    | 'causationIds'
    | 'reconcileSinceMs'
  >
): Promise<boolean> {
  const consumers = args.registry.all();
  const types: readonly string[] = args.registry.messageTypes();
  if (
    consumers.length === 0 ||
    types.length === 0 ||
    args.eventIds?.length === 0 ||
    args.causationIds?.length === 0
  )
    return false;
  const consumerIds: readonly string[] = consumers.map(
    (consumer) => consumer.id
  );
  const eventIds: readonly string[] = args.eventIds ?? [];
  const causationIds: readonly string[] = args.causationIds ?? [];
  const sinceIso = new Date(
    args.reconcileSinceMs ?? args.clock.now() - OUTBOX_RECONCILIATION_WINDOW_MS
  ).toISOString();
  const nowIso = new Date(args.clock.now()).toISOString();
  const rows = await args.db.query(sql<{ due_work: number }>`
    SELECT 1 AS due_work FROM outbox_deliveries AS d
    WHERE d.processed_at IS NULL AND d.deleted_at IS NULL
      AND d.available_at <= ${nowIso}
      AND ${unleased(nowIso)}
      AND d.consumer_id IN (${join(consumerIds)})
      ${args.eventIds === undefined ? empty : sql`AND d.event_id IN (${join(eventIds)})`}
      ${args.causationIds === undefined ? empty : sql`AND d.event_id IN (SELECT id FROM outbox_events WHERE causation_id IN (${join(causationIds)}))`}
    UNION ALL
    SELECT 1 AS due_work FROM outbox_events AS e
    WHERE e.deleted_at IS NULL
      AND e.type IN (${join(types)})
      AND (e.available_at IS NULL OR e.available_at <= ${nowIso})
      ${outboxScopePredicate(eventIds, causationIds, sinceIso, outboxScopeKind(args.eventIds, args.causationIds))}
      AND (
        SELECT COUNT(*)
          FROM outbox_deliveries AS d
         WHERE d.event_id = e.id
           AND d.deleted_at IS NULL
           AND (${matchingConsumerPredicate(args.registry, types)})
      ) < ${expectedCountCase(args.registry, types)}
    LIMIT 1
  `);
  return rows.length > 0;
}
