import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql, { empty, join } from '@platform/sql-shared/sql';

export type ClaimRow = {
  readonly id: string;
  readonly event_id: string;
  readonly consumer_id: string;
  readonly attempts: number;
  readonly available_at: string;
  readonly claimed_until: string;
  readonly event?: PendingEventRow;
};

export type PendingEventRow = {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
  readonly causation_id: string | null;
  readonly available_at: string | null;
};

type LeasedRow = Omit<ClaimRow, 'claimed_until' | 'event'> & {
  readonly event_type: string | null;
  readonly event_payload: unknown;
  readonly event_causation_id: string | null;
  readonly event_available_at: string | null;
};

function leasedClaim(row: LeasedRow, claimedUntil: string): ClaimRow {
  const {
    event_type: type,
    event_payload: payload,
    event_causation_id,
    event_available_at,
    ...claim
  } = row;
  const leased = { ...claim, claimed_until: claimedUntil };
  if (type === null) return leased;
  return {
    ...leased,
    event: {
      id: claim.event_id,
      type,
      payload,
      causation_id: event_causation_id,
      available_at: event_available_at,
    },
  };
}

export const OUTBOX_DELIVERY_LEASE_MS = 5 * 60_000;

export type ClaimScope = {
  readonly clock: Clock;
  readonly limit: number;
  readonly consumerIds: readonly string[];
  readonly eventIds?: readonly string[];
  readonly causationIds?: readonly string[];
  readonly skipEventPairs?: readonly (readonly [string, string])[];
};

export const unleased = (nowIso: string) =>
  sql`(claimed_until IS NULL OR claimed_until <= ${nowIso})`;

function eventProjection(
  event: ReturnType<typeof sql>,
  skipEventPairs: readonly (readonly [string, string])[]
) {
  if (skipEventPairs.length === 0) {
    return sql`(SELECT type ${event}) AS event_type,
              (SELECT payload ${event}) AS event_payload,
              (SELECT causation_id ${event}) AS event_causation_id,
              (SELECT available_at ${event}) AS event_available_at`;
  }
  const skipEventIds: readonly string[] = [
    ...new Set(skipEventPairs.map(([eventId]) => eventId)),
  ];
  const skipConsumerIds: readonly string[] = [
    ...new Set(skipEventPairs.map(([, consumerId]) => consumerId)),
  ];
  const skipped = sql`(outbox_deliveries.event_id IN (${join(skipEventIds)}) AND outbox_deliveries.consumer_id IN (${join(skipConsumerIds)}))`;
  return sql`CASE WHEN ${skipped} THEN NULL ELSE (SELECT type ${event}) END AS event_type,
              CASE WHEN ${skipped} THEN NULL ELSE (SELECT payload ${event}) END AS event_payload,
              CASE WHEN ${skipped} THEN NULL ELSE (SELECT causation_id ${event}) END AS event_causation_id,
              CASE WHEN ${skipped} THEN NULL ELSE (SELECT available_at ${event}) END AS event_available_at`;
}

export async function leaseDueDeliveries(
  tx: SqlTx,
  scope: ClaimScope
): Promise<readonly ClaimRow[]> {
  const { clock, limit } = scope;
  const consumerIds: readonly string[] = scope.consumerIds;
  const eventIds: readonly string[] = scope.eventIds ?? [];
  const causationIds: readonly string[] = scope.causationIds ?? [];
  const skipEventPairs = scope.skipEventPairs ?? [];
  if (
    consumerIds.length === 0 ||
    scope.eventIds?.length === 0 ||
    scope.causationIds?.length === 0 ||
    limit <= 0
  )
    return [];
  const now = clock.now();
  const nowIso = new Date(now).toISOString();
  const claimedUntil = new Date(now + OUTBOX_DELIVERY_LEASE_MS).toISOString();
  const event = sql`FROM outbox_events WHERE id = outbox_deliveries.event_id AND deleted_at IS NULL`;
  const rows = await tx.query(sql<LeasedRow>`
    UPDATE outbox_deliveries
       SET claimed_until = ${claimedUntil}
     WHERE ${unleased(nowIso)}
       AND id IN (
         SELECT id
           FROM outbox_deliveries
          WHERE processed_at IS NULL
            AND deleted_at IS NULL
            AND available_at <= ${nowIso}
            AND ${unleased(nowIso)}
            AND consumer_id IN (${join(consumerIds)})
            ${scope.eventIds === undefined ? empty : sql`AND event_id IN (${join(eventIds)})`}
            ${scope.causationIds === undefined ? empty : sql`AND event_id IN (SELECT id FROM outbox_events WHERE causation_id IN (${join(causationIds)}))`}
          ORDER BY available_at ASC, id ASC
          LIMIT ${limit}
       )
    RETURNING id, event_id, consumer_id, attempts, available_at,
              ${eventProjection(event, skipEventPairs)}
  `);
  return rows.map((row) => leasedClaim(row, claimedUntil)).sort(byDueTime);
}

export function byDueTime(a: ClaimRow, b: ClaimRow): number {
  return (
    new Date(a.available_at).getTime() - new Date(b.available_at).getTime() ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export async function releaseLeases(
  db: SqlClient,
  claims: readonly ClaimRow[]
): Promise<void> {
  if (claims.length === 0) return;
  const groups = Array.from(
    Map.groupBy(claims, (claim) => claim.claimed_until),
    ([token, rows]) => ({ token, rows })
  );
  const held = groups.map(
    (group) =>
      sql`(id IN (${join(group.rows.map((claim) => claim.id))}) AND claimed_until = ${group.token})`
  );
  await db.run(sql`
    UPDATE outbox_deliveries
       SET claimed_until = ${null}
     WHERE (${join(held, ' OR ')})
       AND processed_at IS NULL
  `);
}

export function heldClaim(claim: ClaimRow, nowIso: string) {
  return sql`id = ${claim.id}
      AND attempts = ${claim.attempts} AND (processed_at IS NULL) IS TRUE
      AND deleted_at IS NULL
      AND claimed_until = ${claim.claimed_until}
      AND (available_at <= ${nowIso}) IS TRUE`;
}

export function deliveryLock(claim: ClaimRow, nowIso: string) {
  return sql`
    UPDATE outbox_deliveries SET updated_at = updated_at
    WHERE ${heldClaim(claim, nowIso)}
  `;
}

export async function lockDeliveryClaim(
  tx: SqlTx,
  claim: ClaimRow,
  nowIso: string
): Promise<boolean> {
  const locked = await tx.run(deliveryLock(claim, nowIso));
  return locked.changes > 0;
}

export async function completeHeldClaim(
  db: SqlTx,
  claim: ClaimRow,
  clock: Clock
): Promise<boolean> {
  const nowIso = new Date(clock.now()).toISOString();
  const completed = await db.run(sql`
    UPDATE outbox_deliveries
       SET processed_at = ${nowIso},
           claimed_until = ${null},
           last_error = ${null}
     WHERE ${heldClaim(claim, nowIso)}
  `);
  return completed.changes > 0;
}

export async function markDeliveryProcessed(
  tx: SqlTx,
  claim: ClaimRow,
  clock: Clock
): Promise<void> {
  const nowIso = new Date(clock.now()).toISOString();
  await tx.run(sql`
    UPDATE outbox_deliveries
       SET processed_at = ${nowIso},
           claimed_until = ${null},
           last_error = ${null}
     WHERE event_id = ${claim.event_id}
       AND consumer_id = ${claim.consumer_id}
  `);
}
