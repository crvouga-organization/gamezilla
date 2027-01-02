import { assert } from '@platform/assert-shared/singleton';
import {
  ensureMonthlyPartitions,
  findPartitionedTables,
  isPartitionMaintenanceRecoverableError,
  type PartitionMaintenanceLogger,
  retireExpiredMonthlyPartitions,
} from '@platform/db-schema-postgres-shared/monthly-partitions';
import { OUTBOX_RETENTION_MS } from '@platform/outbox-shared/prune-settled';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident } from '@platform/sql-shared/sql';
import {
  MONTHS_KNOWN,
  monthsBefore,
} from '@platform/sync-engine-server/known-mutation-buckets';
import { OBSERVABILITY_EVENT_RETENTION_MS } from '@platform/sync-engine-server/prune-observability-events';
import {
  EPHEMERAL_MONTHLY_PARTITION_POLICIES,
  type EphemeralMonthlyPartitionTablePolicy,
} from '@product/infra-storage-shared/ephemeral-partitions';
import { ROOM_TICKET_LIFETIME_MS } from './room-ticket';

export const BOOKKEEPING_PARTITION_MINUTE = 0;
export const ROOM_TICKETS_PARTITION_MINUTE = 2;
export const SAVED_CHANGES_PARTITION_MINUTE = 5;

export type EphemeralPartitionTableName =
  EphemeralMonthlyPartitionTablePolicy['table'];

type ScheduledEphemeralPolicy = EphemeralMonthlyPartitionTablePolicy & {
  readonly atMinute: number;
};

const POLICY_MINUTES: Readonly<Record<EphemeralPartitionTableName, number>> = {
  sync_engine_observability_events: BOOKKEEPING_PARTITION_MINUTE,
  outbox_events: BOOKKEEPING_PARTITION_MINUTE,
  sync_engine_known_mutations: SAVED_CHANGES_PARTITION_MINUTE,
  auth_issued_room_tickets: ROOM_TICKETS_PARTITION_MINUTE,
  auth_consumed_room_tickets: ROOM_TICKETS_PARTITION_MINUTE,
};

export const SCHEDULED_EPHEMERAL_PARTITION_POLICIES: readonly ScheduledEphemeralPolicy[] =
  EPHEMERAL_MONTHLY_PARTITION_POLICIES.map((policy) => ({
    ...policy,
    atMinute: POLICY_MINUTES[policy.table],
  }));

export type PartitionMaintenanceOutcome = {
  readonly partitionedTables: ReadonlySet<string>;
  readonly created: readonly string[];
  readonly retired: readonly string[];
  readonly skipped: readonly string[];
};

async function canRetireOutboxEventsPartition(
  db: SqlClient,
  partitionName: string,
  cutoffIso: string
): Promise<boolean> {
  assert.ok(
    partitionName.startsWith('outbox_events_p'),
    'outbox partition safety guard requires an outbox_events monthly partition'
  );
  return db.transaction(async (tx) => {
    const blocked = await tx.query<{ blocked: number }>(sql`
      SELECT 1 AS blocked
        FROM ${ident(partitionName)} AS e
       WHERE (e.available_at IS NOT NULL AND e.available_at > ${cutoffIso})
          OR EXISTS (
            SELECT 1
              FROM outbox_deliveries AS d
             WHERE d.event_id = e.id
               AND d.deleted_at IS NULL
               AND (d.processed_at IS NULL OR d.processed_at > ${cutoffIso})
          )
       LIMIT 1
    `);
    if (blocked.length > 0) return false;
    await tx.run(sql`
      DELETE FROM outbox_deliveries
       WHERE outbox_deliveries.event_id IN (
         SELECT e.id FROM ${ident(partitionName)} AS e
       )
    `);
    return true;
  });
}

function retirementOptionsFor(
  db: SqlClient,
  policy: EphemeralMonthlyPartitionTablePolicy,
  args: { readonly nowMs: number; readonly reconcileSinceMs: number }
): Parameters<typeof retireExpiredMonthlyPartitions>[2] {
  switch (policy.table) {
    case 'sync_engine_observability_events':
      return {
        cutoffMs: args.nowMs - OBSERVABILITY_EVENT_RETENTION_MS,
      };
    case 'outbox_events': {
      const cutoffMs = Math.min(
        args.nowMs - OUTBOX_RETENTION_MS,
        args.reconcileSinceMs
      );
      const cutoffIso = new Date(cutoffMs).toISOString();
      return {
        cutoffMs,
        canRetirePartition: (partitionName) =>
          canRetireOutboxEventsPartition(db, partitionName, cutoffIso),
      };
    }
    case 'sync_engine_known_mutations':
      return {
        cutoffPrefix: monthsBefore(args.nowMs, MONTHS_KNOWN),
      };
    case 'auth_issued_room_tickets':
    case 'auth_consumed_room_tickets':
      return {
        cutoffMs: args.nowMs - ROOM_TICKET_LIFETIME_MS,
      };
  }
}

async function maintainSinglePolicy(
  policy: EphemeralMonthlyPartitionTablePolicy,
  args: {
    readonly db: SqlClient;
    readonly nowMs: number;
    readonly reconcileSinceMs: number;
    readonly schema?: string;
    readonly logger?: PartitionMaintenanceLogger;
  },
  totals: { created: string[]; retired: string[]; skipped: string[] }
): Promise<void> {
  const schemaOpt = args.schema === undefined ? {} : { schema: args.schema };
  try {
    const ensured = await ensureMonthlyPartitions(args.db, policy, {
      nowMs: args.nowMs,
      ...schemaOpt,
    });
    totals.created.push(...ensured.created);
    const retiredResult = await retireExpiredMonthlyPartitions(
      args.db,
      policy,
      {
        ...retirementOptionsFor(args.db, policy, {
          nowMs: args.nowMs,
          reconcileSinceMs: args.reconcileSinceMs,
        }),
        ...schemaOpt,
      }
    );
    totals.retired.push(...retiredResult.retired);
    totals.skipped.push(...retiredResult.skipped);
    if (ensured.created.length > 0 || retiredResult.retired.length > 0) {
      args.logger?.info('maintained monthly ephemeral partitions', {
        table: policy.table,
        created: ensured.created,
        retired: retiredResult.retired,
        skipped: retiredResult.skipped,
      });
    }
  } catch (error: unknown) {
    if (!isPartitionMaintenanceRecoverableError(error)) throw error;
    args.logger?.warn('deferred monthly partition maintenance', {
      table: policy.table,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function maintainEphemeralPartitionsForMinute(args: {
  readonly db: SqlClient;
  readonly minute: number;
  readonly nowMs: number;
  readonly reconcileSinceMs: number;
  readonly schema?: string;
  readonly logger?: PartitionMaintenanceLogger;
}): Promise<PartitionMaintenanceOutcome> {
  assert.number(args.nowMs, 'partition maintenance requires a valid timestamp');
  assert.ok(
    Number.isInteger(args.minute) && args.minute >= 0 && args.minute < 60,
    'partition maintenance minute must be 0..59'
  );
  const candidates = SCHEDULED_EPHEMERAL_PARTITION_POLICIES.filter(
    (policy) => policy.atMinute === args.minute
  );
  if (candidates.length === 0) {
    return {
      partitionedTables: new Set(),
      created: [],
      retired: [],
      skipped: [],
    };
  }
  const partitionedTables = await findPartitionedTables(
    args.db,
    candidates.map((policy) => policy.table),
    args.schema
  );
  if (partitionedTables.size === 0) {
    return { partitionedTables, created: [], retired: [], skipped: [] };
  }

  const totals = {
    created: [] as string[],
    retired: [] as string[],
    skipped: [] as string[],
  };
  for (const policy of candidates) {
    if (!partitionedTables.has(policy.table)) continue;
    await maintainSinglePolicy(policy, args, totals);
  }
  return { partitionedTables, ...totals };
}
