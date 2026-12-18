import sql, { empty, join } from '@pkgs/sql-root-shared-ts/sql';
import { unleased } from './delivery-claim';
import type { DrainOutboxDeps } from './drain';
import {
  OUTBOX_RECONCILIATION_WINDOW_MS,
  outboxScopeKind,
  outboxScopePredicate,
} from './ensure-deliveries';

function expectedPairs(
  registry: DrainOutboxDeps['registry'],
  types: readonly string[]
) {
  return types.flatMap((type) =>
    registry
      .consumersForType(type)
      .map((consumer) => ({ type, consumerId: consumer.id }))
  );
}

function dueWorkQuery(args: {
  readonly pairs: readonly {
    readonly type: string;
    readonly consumerId: string;
  }[];
  readonly consumerIds: readonly string[];
  readonly eventIds: readonly string[];
  readonly causationIds: readonly string[];
  readonly hasEventIds: boolean;
  readonly hasCausationIds: boolean;
  readonly sinceIso: string;
  readonly nowIso: string;
  readonly scopeKind: ReturnType<typeof outboxScopeKind>;
}) {
  const consumerIds: readonly string[] = args.consumerIds;
  const eventIds: readonly string[] = args.eventIds;
  const causationIds: readonly string[] = args.causationIds;
  return sql<{ due_work: number }>`
    WITH expected AS (
      ${join(
        args.pairs.map(
          (pair) =>
            sql`SELECT ${pair.type} AS type, ${pair.consumerId} AS consumer_id`
        ),
        ' UNION ALL '
      )}
    )
    SELECT 1 AS due_work FROM outbox_deliveries AS d
    WHERE d.processed_at IS NULL AND d.deleted_at IS NULL
      AND d.available_at <= ${args.nowIso}
      AND ${unleased(args.nowIso)}
      AND d.consumer_id IN (${join(consumerIds)})
      ${args.hasEventIds ? sql`AND d.event_id IN (${join(eventIds)})` : empty}
      ${args.hasCausationIds ? sql`AND d.event_id IN (SELECT id FROM outbox_events WHERE causation_id IN (${join(causationIds)}))` : empty}
    UNION ALL
    SELECT 1 AS due_work
      FROM outbox_events AS e
      INNER JOIN expected AS c ON c.type = e.type
    WHERE e.deleted_at IS NULL
      AND (e.available_at IS NULL OR e.available_at <= ${args.nowIso})
      ${outboxScopePredicate(eventIds, causationIds, args.sinceIso, args.scopeKind)}
      AND NOT EXISTS (
        SELECT 1
          FROM outbox_deliveries AS d
         WHERE d.event_id = e.id
           AND d.consumer_id = c.consumer_id
           AND d.deleted_at IS NULL
      )
    LIMIT 1
  `;
}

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
  const rows = await args.db.query(
    dueWorkQuery({
      pairs: expectedPairs(args.registry, types),
      consumerIds: consumers.map((c) => c.id),
      eventIds: args.eventIds ?? [],
      causationIds: args.causationIds ?? [],
      hasEventIds: args.eventIds !== undefined,
      hasCausationIds: args.causationIds !== undefined,
      sinceIso: new Date(
        args.reconcileSinceMs ??
          args.clock.now() - OUTBOX_RECONCILIATION_WINDOW_MS
      ).toISOString(),
      nowIso: new Date(args.clock.now()).toISOString(),
      scopeKind: outboxScopeKind(args.eventIds, args.causationIds),
    })
  );
  return rows.length > 0;
}
