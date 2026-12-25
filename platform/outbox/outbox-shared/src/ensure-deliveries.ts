import { retryConflictingTransaction } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk, empty, join } from '@pkgs/sql-root-shared-ts/sql';
import { runSqlChunks } from '@pkgs/sql-root-shared-ts/sql-batches';
import {
  byDueTime,
  type ClaimRow,
  leaseDueDeliveries,
  releaseLeases,
} from './delivery-claim';
import type { DrainOutboxDeps, ObserveOutboxPhase } from './drain';

export const OUTBOX_RECONCILIATION_WINDOW_MS = 60 * 60_000;

const DELIVERIES_PER_CONSUMER_PER_PASS = 200;

export type DeliveryCandidate = {
  readonly event_id: string;
  readonly consumer_id: string;
  readonly available_at: string;
};

type ReconcileScope = Pick<
  DrainOutboxDeps,
  'clock' | 'registry' | 'eventIds' | 'causationIds' | 'reconcileSinceMs'
>;

export type OutboxScopeKind = 'window' | 'events' | 'causation' | 'both';

export function outboxScopeKind(
  eventIds: readonly string[] | undefined,
  causationIds: readonly string[] | undefined
): OutboxScopeKind {
  if (eventIds === undefined && causationIds === undefined) return 'window';
  if (eventIds !== undefined && causationIds !== undefined) return 'both';
  if (eventIds !== undefined) return 'events';
  return 'causation';
}

export function outboxScopePredicate(
  eventIds: readonly string[],
  causationIds: readonly string[],
  sinceIso: string,
  kind: OutboxScopeKind
) {
  const events = kind === 'events' || kind === 'both';
  const causes = kind === 'causation' || kind === 'both';
  if (
    (events && eventIds.length === 0) ||
    (causes && causationIds.length === 0)
  )
    return sql`AND 1 = 0`;
  return sql`${kind === 'window' ? sql`AND e.created_at >= ${sinceIso}` : empty}${events ? sql`AND e.id IN (${join(eventIds)})` : empty}${causes ? sql`AND e.causation_id IN (${join(causationIds)})` : empty}`;
}

export function reconciledEvents(scope: ReconcileScope) {
  const eventIds: readonly string[] = scope.eventIds ?? [];
  const causationIds: readonly string[] = scope.causationIds ?? [];
  const sinceIso = new Date(
    scope.reconcileSinceMs ??
      scope.clock.now() - OUTBOX_RECONCILIATION_WINDOW_MS
  ).toISOString();
  return outboxScopePredicate(
    eventIds,
    causationIds,
    sinceIso,
    outboxScopeKind(scope.eventIds, scope.causationIds)
  );
}

type RawDeliveryRow = {
  readonly event_id: string;
  readonly type: string;
  readonly available_at: string;
  readonly existing_consumer_id: string | null;
};

export function groupMissingFromRows(
  rows: readonly RawDeliveryRow[],
  registry: DrainOutboxDeps['registry'],
  limit: number
): DeliveryCandidate[] {
  const byEvent = new Map<
    string,
    {
      readonly type: string;
      readonly availableAt: string;
      readonly existing: Set<string>;
    }
  >();
  for (const row of rows) {
    let entry = byEvent.get(row.event_id);
    if (entry === undefined) {
      entry = {
        type: row.type,
        availableAt: row.available_at,
        existing: new Set<string>(),
      };
      byEvent.set(row.event_id, entry);
    }
    if (row.existing_consumer_id !== null) {
      entry.existing.add(row.existing_consumer_id);
    }
  }
  const missing: DeliveryCandidate[] = [];
  for (const [eventId, entry] of byEvent) {
    for (const consumer of registry.consumersForType(entry.type)) {
      if (entry.existing.has(consumer.id)) continue;
      missing.push({
        event_id: eventId,
        consumer_id: consumer.id,
        available_at: entry.availableAt,
      });
      if (missing.length >= limit) return missing;
    }
  }
  return missing;
}

export function matchingConsumerPredicate(
  registry: DrainOutboxDeps['registry'],
  types: readonly string[]
) {
  return join(
    types.map(
      (type) =>
        sql`(e.type = ${type} AND d.consumer_id IN (${join(
          registry.consumersForType(type).map((consumer) => consumer.id)
        )}))`
    ),
    ' OR '
  );
}

export function expectedCountCase(
  registry: DrainOutboxDeps['registry'],
  types: readonly string[]
) {
  return sql`CASE e.type ${join(
    types.map(
      (type) => sql`WHEN ${type} THEN ${registry.consumersForType(type).length}`
    ),
    ' '
  )} ELSE 0 END`;
}

async function findMissingDeliveries(
  db: SqlTx,
  deps: ReconcileScope,
  limit = DELIVERIES_PER_CONSUMER_PER_PASS * deps.registry.all().length
): Promise<readonly DeliveryCandidate[]> {
  const types: readonly string[] = deps.registry.messageTypes();
  if (types.length === 0 || limit <= 0) return [];
  const pairs = types.flatMap((type) =>
    deps.registry
      .consumersForType(type)
      .map((consumer) => ({ type, consumerId: consumer.id }))
  );
  if (pairs.length === 0) return [];
  const eventIds: readonly string[] = deps.eventIds ?? [];
  const causationIds: readonly string[] = deps.causationIds ?? [];
  const sinceIso = new Date(
    deps.reconcileSinceMs ?? deps.clock.now() - OUTBOX_RECONCILIATION_WINDOW_MS
  ).toISOString();
  const nowIso = new Date(deps.clock.now()).toISOString();
  return db.query(sql<DeliveryCandidate>`
    WITH raw_expected AS (
      ${join(
        pairs.map(
          (pair) =>
            sql`SELECT ${pair.type} AS type, ${pair.consumerId} AS consumer_id`
        ),
        ' UNION ALL '
      )}
    ),
    expected AS (
      SELECT type, consumer_id
        FROM raw_expected
       GROUP BY type, consumer_id
    )
    SELECT e.id AS event_id,
           c.consumer_id,
           COALESCE(e.available_at, ${nowIso}) AS available_at
      FROM outbox_events AS e
      INNER JOIN expected AS c ON c.type = e.type
     WHERE e.deleted_at IS NULL
       ${outboxScopePredicate(eventIds, causationIds, sinceIso, outboxScopeKind(deps.eventIds, deps.causationIds))}
       AND NOT EXISTS (
         SELECT 1
           FROM outbox_deliveries AS d
          WHERE d.event_id = e.id
            AND d.consumer_id = c.consumer_id
       )
     ORDER BY e.id, c.type, c.consumer_id
     LIMIT ${limit}
  `);
}

export async function hasMissingDeliveries(
  db: SqlTx,
  deps: ReconcileScope
): Promise<boolean> {
  return (await findMissingDeliveries(db, deps, 1)).length > 0;
}

async function insertDeliveries(
  tx: SqlTx,
  deps: Pick<DrainOutboxDeps, 'clock' | 'createId'>,
  candidates: readonly DeliveryCandidate[]
): Promise<void> {
  const nowIso = new Date(deps.clock.now()).toISOString();
  await runSqlChunks(candidates, 99, async (chunk) => {
    await tx.run(sql`
      INSERT INTO outbox_deliveries (
        id, event_id, consumer_id, attempts, available_at, processed_at,
        last_error, created_at, updated_at, deleted_at
      ) VALUES ${bulk(
        chunk.map((row) => [
          deps.createId(),
          row.event_id,
          row.consumer_id,
          0,
          row.available_at,
          null,
          null,
          nowIso,
          nowIso,
          null,
        ])
      )}
      ON CONFLICT (event_id, consumer_id) DO NOTHING
    `);
  });
}

export async function ensureDeliveries(
  tx: SqlTx,
  deps: DrainOutboxDeps
): Promise<void> {
  await insertDeliveries(tx, deps, await findMissingDeliveries(tx, deps));
}

type LeasePorts = {
  readonly check: () => Promise<readonly DeliveryCandidate[]>;
  readonly lease: (db: SqlTx, room: number) => Promise<readonly ClaimRow[]>;
  readonly writeThenLease: (
    missing: readonly DeliveryCandidate[],
    room: number
  ) => Promise<readonly ClaimRow[]>;
};

function leasePorts(
  deps: DrainOutboxDeps,
  observe: ObserveOutboxPhase
): LeasePorts {
  const claimScope = {
    clock: deps.clock,
    consumerIds: deps.registry.all().map((consumer) => consumer.id),
    ...(deps.eventIds === undefined ? {} : { eventIds: deps.eventIds }),
    ...(deps.causationIds === undefined
      ? {}
      : { causationIds: deps.causationIds }),
  };
  const lease = async (db: SqlTx, room: number) => {
    let claims: readonly ClaimRow[] = [];
    try {
      return await observe('outbox-claim', async () => {
        claims = await leaseDueDeliveries(db, { ...claimScope, limit: room });
        return claims;
      });
    } catch (error) {
      if (db === deps.db && claims.length > 0)
        await releaseLeases(deps.db, claims).catch(() => {
          deps.onLeaseReleaseFailed?.(claims);
        });
      throw error;
    }
  };
  return {
    check: () =>
      observe('outbox-materialize', () => findMissingDeliveries(deps.db, deps)),
    lease,
    writeThenLease: (missing, room) =>
      retryConflictingTransaction(
        deps.db,
        async (tx) => {
          await insertDeliveries(tx, deps, missing);
          return lease(tx, room);
        },
        'read-committed'
      ),
  };
}

async function claimWhileChecking(
  deps: Pick<DrainOutboxDeps, 'db' | 'onLeaseReleaseFailed'>,
  { check, lease, writeThenLease }: LeasePorts,
  limit: number
): Promise<readonly ClaimRow[]> {
  const [checked, leased] = await Promise.allSettled([
    check(),
    lease(deps.db, limit),
  ]);
  if (leased.status === 'rejected') throw leased.reason;
  const claims = leased.value;
  try {
    if (checked.status === 'rejected') throw checked.reason;
    if (checked.value.length === 0) return claims;
    const added = await writeThenLease(checked.value, limit - claims.length);
    return [...claims, ...added].sort(byDueTime);
  } catch (error) {
    if (claims.length > 0)
      await releaseLeases(deps.db, claims).catch(() => {
        deps.onLeaseReleaseFailed?.(claims);
      });
    throw error;
  }
}

export async function materializeClaims(
  deps: DrainOutboxDeps,
  observe: ObserveOutboxPhase,
  limit: number
): Promise<readonly ClaimRow[]> {
  const ports = leasePorts(deps, observe);
  const passesOnASave =
    deps.eventIds !== undefined || deps.causationIds !== undefined;
  if (passesOnASave) return claimWhileChecking(deps, ports, limit);
  const missing = await ports.check();
  return missing.length === 0
    ? ports.lease(deps.db, limit)
    : ports.writeThenLease(missing, limit);
}
