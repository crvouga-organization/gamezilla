import { expect, test } from 'bun:test';
import { readPostgresCatalogForTables } from '@platform/db-schema-postgres-shared/catalog';
import {
  createMonthlyPartitionedTable,
  ensureMonthlyPartitionsForPolicies,
  inspectMonthlyPartitionedTable,
} from '@platform/db-schema-postgres-shared/monthly-partitions';
import { reconcileOutboxPostgres } from '@platform/outbox-shared/reconcile';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { reconcileSyncEnginePostgres } from '@platform/sync-engine-shared/reconcile-sync-engine-postgres';
import { maintainEphemeralPartitionsForMinute } from '@product/app-root-server/ephemeral-partitions';
import { HistoryPruner } from '@product/app-root-server/history-pruning';
import { EPHEMERAL_MONTHLY_PARTITION_POLICIES } from '@product/infra-storage-shared/ephemeral-partitions';

function trackDeletes(db: SqlClient): {
  readonly client: SqlClient;
  readonly deleteSqls: string[];
} {
  const deleteSqls: string[] = [];
  const wrap = (inner: SqlClient): SqlClient =>
    new Proxy(inner, {
      get(target, key) {
        if (key === 'query') {
          return async (q: Sql<Record<string, unknown>>) => {
            if (/^\s*DELETE\b/i.test(q.sql)) deleteSqls.push(q.sql);
            return target.query(q);
          };
        }
        if (key === 'run') {
          return async (q: Sql<unknown>) => {
            if (/^\s*DELETE\b/i.test(q.sql)) deleteSqls.push(q.sql);
            return target.run(q);
          };
        }
        if (key === 'transaction') {
          return (fn: (tx: SqlClient) => Promise<unknown>) =>
            target.transaction((tx) => fn(wrap(tx)));
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  return { client: wrap(db), deleteSqls };
}

test('unpartitioned tables stay untouched by partition maintenance and use existing row-by-row DELETE', async () => {
  const nowMs = Date.parse('2026-12-15T12:00:00.000Z');
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 11,
    now: () => new Date(nowMs),
  });
  await db.connect();
  try {
    await reconcileSyncEnginePostgres(db, {
      dbScope: db.dbScope,
      alreadyInTransaction: false,
    });
    await reconcileOutboxPostgres(db, {
      dbScope: db.dbScope,
      alreadyInTransaction: false,
    });
    const ensured = await ensureMonthlyPartitionsForPolicies(
      db,
      EPHEMERAL_MONTHLY_PARTITION_POLICIES,
      { nowMs, schema: db.dbScope.schema }
    );
    expect(ensured.partitionedTables.size).toBe(0);
    expect(ensured.created).toEqual([]);

    const outcome = await maintainEphemeralPartitionsForMinute({
      db,
      minute: 0,
      nowMs,
      reconcileSinceMs: nowMs,
    });
    expect(outcome.partitionedTables.size).toBe(0);
    expect(outcome.retired).toEqual([]);
    expect(outcome.created).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

async function setupPartitionedObservabilityEvents(
  db: SqlClientImplEmulatesPostgres,
  seedMs: number
): Promise<void> {
  await createMonthlyPartitionedTable(
    db,
    {
      table: 'sync_engine_observability_events',
      partitionColumn: 'created_at',
      strategy: 'timestamp',
      columns: [
        { name: 'id', type: 'text' },
        { name: 'created_at', type: 'timestamp' },
        { name: 'updated_at', type: 'timestamp' },
        { name: 'deleted_at', type: 'timestamp' },
        { name: 'event_name', type: 'text' },
        { name: 'mutation_id', type: 'text' },
      ],
      indexes: [
        {
          name: 'ix_sync_engine_observability_events_mut_part',
          columns: ['mutation_id'],
        },
      ],
    },
    { nowMs: seedMs, monthsBehind: 0, monthsAhead: 2 }
  );
  for (const [id, iso] of [
    ['oct-1', '2026-10-05T10:00:00.000Z'],
    ['oct-2', '2026-10-31T23:59:59.000Z'],
    ['nov-1', '2026-11-01T00:00:00.000Z'],
    ['nov-2', '2026-11-20T12:00:00.000Z'],
    ['dec-1', '2026-12-10T12:00:00.000Z'],
  ] as const) {
    await db.run(sql`
      INSERT INTO sync_engine_observability_events (id, created_at, updated_at, deleted_at, event_name, mutation_id)
      VALUES (${id}, ${iso}, ${iso}, ${null}, ${'app.mutation.persisted'}, ${`m-${id}`})
    `);
  }
}

test('partitioned sync_engine_observability_events drops expired whole months after 30d retention with zero DELETEs and pre-creates upcoming months', async () => {
  const seedMs = Date.parse('2026-10-15T12:00:00.000Z');
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 12,
    now: () => new Date(seedMs),
  });
  await db.connect();
  try {
    await setupPartitionedObservabilityEvents(db, seedMs);

    const dec15 = Date.parse('2026-12-15T12:00:00.000Z');
    const tracked = trackDeletes(db);
    await new HistoryPruner({
      db: tracked.client,
      clock: { now: () => dec15 },
      reconcileSinceMs: dec15,
      shouldYield: () => false,
    }).workUntil(dec15 + 10_000);

    expect(
      tracked.deleteSqls.filter((s) =>
        s.includes('sync_engine_observability_events')
      )
    ).toEqual([]);
    const keptAfterDec15 = await db.query<{ id: string }>(sql`
      SELECT id FROM sync_engine_observability_events ORDER BY id
    `);
    expect(keptAfterDec15.map((r) => r.id)).toEqual([
      'dec-1',
      'nov-1',
      'nov-2',
    ]);

    const stateAfterDec15 = await inspectMonthlyPartitionedTable(db, {
      table: 'sync_engine_observability_events',
      strategy: 'timestamp',
    });
    expect(stateAfterDec15.partitioned).toBe(true);
    if (!stateAfterDec15.partitioned) throw new Error('expected partitioned');
    expect(stateAfterDec15.partitions.map((p) => p.partitionName)).toEqual([
      'sync_engine_observability_events_p2026_11',
      'sync_engine_observability_events_p2026_12',
      'sync_engine_observability_events_p2027_01',
      'sync_engine_observability_events_p2027_02',
    ]);

    // 30d retention boundary: Dec 30 cutoff (Nov 30 < Dec 1) MUST NOT drop p2026_11
    const dec30 = Date.parse('2026-12-30T12:00:00.000Z');
    expect(
      (
        await maintainEphemeralPartitionsForMinute({
          db,
          minute: 0,
          nowMs: dec30,
          reconcileSinceMs: dec30,
        })
      ).retired
    ).toEqual([]);

    // Dec 31 00:00Z cutoff (Dec 1) drops p2026_11 cleanly
    const dec31 = Date.parse('2026-12-31T00:00:00.000Z');
    expect(
      (
        await maintainEphemeralPartitionsForMinute({
          db,
          minute: 0,
          nowMs: dec31,
          reconcileSinceMs: dec31,
        })
      ).retired
    ).toEqual(['sync_engine_observability_events_p2026_11']);
    expect(
      (
        await db.query<{ id: string }>(
          sql`SELECT id FROM sync_engine_observability_events ORDER BY id`
        )
      ).map((r) => r.id)
    ).toEqual(['dec-1']);
  } finally {
    await db.disconnect();
  }
});

test('partitioned sync_engine_known_mutations drops exact expired month_prefix partitions with single-column PK and catalog compatibility', async () => {
  const seedMs = Date.parse('2025-09-15T12:00:00.000Z');
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 13,
    now: () => new Date(seedMs),
  });
  await db.connect();
  try {
    await createMonthlyPartitionedTable(
      db,
      {
        table: 'sync_engine_known_mutations',
        partitionColumn: 'id',
        strategy: 'month_prefix',
        columns: [
          { name: 'id', type: 'text' },
          { name: 'created_at', type: 'timestamp' },
          { name: 'updated_at', type: 'timestamp' },
          { name: 'deleted_at', type: 'timestamp' },
          { name: 'keys', type: 'text' },
        ],
      },
      { nowMs: seedMs, monthsBehind: 0, monthsAhead: 15 }
    );

    // Verify db-schema catalog recognizes parent table and excludes child partitions from allTableNames
    const catalog = await readPostgresCatalogForTables(
      { query: (q) => db.query(q), dbScope: db.dbScope },
      ['sync_engine_known_mutations']
    );
    expect(catalog.allTableNames.has('sync_engine_known_mutations')).toBe(true);
    expect(
      catalog.allTableNames.has('sync_engine_known_mutations_p2025_09')
    ).toBe(false);
    expect(catalog.tables.has('sync_engine_known_mutations')).toBe(true);

    const ts = '2026-11-01T00:00:00.000Z';
    for (const id of [
      '2025-09:phone',
      '2025-10:phone',
      '2026-11:phone',
    ] as const) {
      await db.run(sql`
        INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
        VALUES (${id}, ${'0123456789ab'}, ${ts}, ${ts}, ${null})
      `);
    }

    // At 2026-11-15 minute 5 (SAVED_CHANGES_AT_MINUTE):
    // MONTHS_KNOWN = 13 -> oldestKept = '2025-10' -> p2025_09 expires, p2025_10 stays!
    const nov15Min5 = Date.parse('2026-11-15T12:05:00.000Z');
    const tracked = trackDeletes(db);
    const pruner = new HistoryPruner({
      db: tracked.client,
      clock: { now: () => nov15Min5 },
      reconcileSinceMs: nov15Min5,
      shouldYield: () => false,
    });
    await pruner.workUntil(nov15Min5 + 10_000);

    expect(
      tracked.deleteSqls.filter((s) =>
        s.includes('sync_engine_known_mutations')
      )
    ).toEqual([]);

    const kept = await db.query<{ id: string }>(sql`
      SELECT id FROM sync_engine_known_mutations ORDER BY id
    `);
    expect(kept.map((r) => r.id)).toEqual(['2025-10:phone', '2026-11:phone']);

    const state = await inspectMonthlyPartitionedTable(db, {
      table: 'sync_engine_known_mutations',
      strategy: 'month_prefix',
    });
    expect(state.partitioned).toBe(true);
    if (!state.partitioned) throw new Error('expected partitioned');
    expect(
      state.partitions.some(
        (p) => p.partitionName === 'sync_engine_known_mutations_p2025_09'
      )
    ).toBe(false);
    expect(
      state.partitions.some(
        (p) => p.partitionName === 'sync_engine_known_mutations_p2027_01'
      )
    ).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('partitioned outbox_events refuses to drop an expired month while any delivery is unsettled, then drops once settled', async () => {
  const seedMs = Date.parse('2026-10-15T12:00:00.000Z');
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 14,
    now: () => new Date(seedMs),
  });
  await db.connect();
  try {
    await createMonthlyPartitionedTable(
      db,
      {
        table: 'outbox_events',
        partitionColumn: 'created_at',
        strategy: 'timestamp',
        columns: [
          { name: 'id', type: 'text' },
          { name: 'created_at', type: 'timestamp' },
          { name: 'updated_at', type: 'timestamp' },
          { name: 'deleted_at', type: 'timestamp' },
          { name: 'type', type: 'text' },
          { name: 'payload', type: 'json' },
          { name: 'available_at', type: 'timestamp' },
          { name: 'causation_id', type: 'text' },
        ],
      },
      { nowMs: seedMs, monthsBehind: 0, monthsAhead: 2 }
    );
    await db.run(sql`
      CREATE TABLE outbox_deliveries (
        id text PRIMARY KEY,
        created_at timestamptz,
        updated_at timestamptz,
        deleted_at timestamptz,
        event_id text,
        consumer_id text,
        attempts integer,
        available_at timestamptz,
        processed_at timestamptz,
        last_error text,
        claimed_until timestamptz
      )
    `);

    const octAt = '2026-10-15T12:00:00.000Z';
    const decAt = '2026-12-10T12:00:00.000Z';
    await db.run(sql`
      INSERT INTO outbox_events (id, created_at, updated_at, deleted_at, type, payload, available_at, causation_id)
      VALUES
        (${'ev-oct'}, ${octAt}, ${octAt}, ${null}, ${'test'}, ${'{}'}, ${octAt}, ${null}),
        (${'ev-dec'}, ${decAt}, ${decAt}, ${null}, ${'test'}, ${'{}'}, ${decAt}, ${null})
    `);
    await db.run(sql`
      INSERT INTO outbox_deliveries (id, created_at, updated_at, deleted_at, event_id, consumer_id, attempts, available_at, processed_at)
      VALUES (${'del-oct'}, ${octAt}, ${octAt}, ${null}, ${'ev-oct'}, ${'worker'}, ${0}, ${octAt}, ${null})
    `);

    // 1. Unsettled delivery blocks dropping outbox_events_p2026_10 while empty expired p2026_11 is dropped cleanly
    const dec15 = Date.parse('2026-12-15T12:00:00.000Z');
    const blocked = await maintainEphemeralPartitionsForMinute({
      db,
      minute: 0,
      nowMs: dec15,
      reconcileSinceMs: dec15,
    });
    expect(blocked.retired).toEqual(['outbox_events_p2026_11']);
    expect(blocked.skipped).toEqual(['outbox_events_p2026_10']);

    // 2. Once delivery is processed before cutoff, partition is cleanly dropped and its settled deliveries cleaned up!
    await db.run(sql`
      UPDATE outbox_deliveries
         SET processed_at = ${'2026-10-15T12:05:00.000Z'}
       WHERE id = ${'del-oct'}
    `);
    const cleared = await maintainEphemeralPartitionsForMinute({
      db,
      minute: 0,
      nowMs: dec15,
      reconcileSinceMs: dec15,
    });
    expect(cleared.retired).toEqual(['outbox_events_p2026_10']);
    expect(cleared.skipped).toEqual([]);

    const remainingEvents = await db.query<{ id: string }>(sql`
      SELECT id FROM outbox_events ORDER BY id
    `);
    expect(remainingEvents.map((r) => r.id)).toEqual(['ev-dec']);
    const remainingDeliveries = await db.query<{ id: string }>(sql`
      SELECT id FROM outbox_deliveries
    `);
    expect(remainingDeliveries).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('partitioned auth room ticket tables drop expired months at minute 2 with zero DELETEs', async () => {
  const seedMs = Date.parse('2026-10-15T12:00:00.000Z');
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 15,
    now: () => new Date(seedMs),
  });
  await db.connect();
  try {
    await createMonthlyPartitionedTable(
      db,
      {
        table: 'auth_issued_room_tickets',
        partitionColumn: 'expires_at',
        strategy: 'timestamp',
        columns: [
          { name: 'id', type: 'text' },
          { name: 'created_at', type: 'timestamp' },
          { name: 'updated_at', type: 'timestamp' },
          { name: 'deleted_at', type: 'timestamp' },
          { name: 'device_id', type: 'text' },
          { name: 'expires_at', type: 'timestamp' },
        ],
      },
      { nowMs: seedMs, monthsBehind: 0, monthsAhead: 2 }
    );
    await db.run(sql`
      INSERT INTO auth_issued_room_tickets (id, device_id, expires_at, created_at, updated_at, deleted_at)
      VALUES
        (${'t-oct'}, ${'d1'}, ${'2026-10-20T00:00:00.000Z'}, ${'2026-10-20T00:00:00.000Z'}, ${'2026-10-20T00:00:00.000Z'}, ${null}),
        (${'t-dec'}, ${'d1'}, ${'2026-12-10T00:00:00.000Z'}, ${'2026-12-10T00:00:00.000Z'}, ${'2026-12-10T00:00:00.000Z'}, ${null})
    `);

    const dec15Min2 = Date.parse('2026-12-15T12:02:00.000Z');
    const tracked = trackDeletes(db);
    const pruner = new HistoryPruner({
      db: tracked.client,
      clock: { now: () => dec15Min2 },
      reconcileSinceMs: dec15Min2,
      shouldYield: () => false,
    });
    await pruner.workUntil(dec15Min2 + 10_000);

    expect(
      tracked.deleteSqls.filter((s) => s.includes('auth_issued_room_tickets'))
    ).toEqual([]);
    const kept = await db.query<{ id: string }>(sql`
      SELECT id FROM auth_issued_room_tickets ORDER BY id
    `);
    expect(kept.map((r) => r.id)).toEqual(['t-dec']);
  } finally {
    await db.disconnect();
  }
});
