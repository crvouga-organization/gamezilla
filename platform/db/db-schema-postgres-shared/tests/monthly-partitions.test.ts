import { expect, test } from 'bun:test';
import {
  emitCreateMonthlyPartition,
  emitCreatePartitionedIndex,
  emitCreatePartitionedTable,
  emitDetachMonthlyPartition,
  emitDropDetachedMonthlyPartition,
  emitPartitionLockTimeout,
} from '@platform/db-schema-postgres-shared/emit';
import {
  addMonths,
  ensureMonthlyPartitions,
  findPartitionedTables,
  formatMonthPrefix,
  inspectMonthlyPartitionedTable,
  isMonthlyPartitionExpired,
  monthlyPartitionName,
  monthlyPartitionWindow,
  monthSlotFromMs,
  parseMonthlyPartitionName,
  parseRangeBoundExpr,
  plannedMonthlyPartitions,
  retireExpiredMonthlyPartitions,
} from '@platform/db-schema-postgres-shared/monthly-partitions';
import { createRecordingSqlClient } from '@platform/db-schema-shared/fake-sql-client';
import type { Sql } from '@platform/sql-shared/sql';
import { scriptedRows } from './notes-database';

test('calendar math rolls across year boundaries and leap years accurately in UTC', () => {
  expect(monthSlotFromMs(Date.parse('2026-12-31T23:59:59.999Z'))).toEqual({
    year: 2026,
    month: 12,
  });
  expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({
    year: 2027,
    month: 1,
  });
  expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({
    year: 2026,
    month: 12,
  });
  expect(addMonths({ year: 2026, month: 11 }, -13)).toEqual({
    year: 2025,
    month: 10,
  });
  expect(formatMonthPrefix({ year: 2027, month: 1 })).toBe('2027-01');

  const leapFeb = monthlyPartitionWindow(
    'sync_engine_observability_events',
    { year: 2028, month: 2 },
    'timestamp'
  );
  expect(leapFeb).toEqual({
    table: 'sync_engine_observability_events',
    partitionName: 'sync_engine_observability_events_p2028_02',
    year: 2028,
    month: 2,
    startMs: Date.UTC(2028, 1, 1),
    endMs: Date.UTC(2028, 2, 1),
    lowerBound: '2028-02-01T00:00:00.000Z',
    upperBound: '2028-03-01T00:00:00.000Z',
  });
  expect(leapFeb.endMs - leapFeb.startMs).toBe(29 * 86_400_000);
});

test('plans current month plus configured future runway', () => {
  const windows = plannedMonthlyPartitions(
    {
      table: 'outbox_events',
      column: 'created_at',
      strategy: 'timestamp',
      monthsAhead: 2,
    },
    Date.parse('2026-11-18T08:30:00.000Z')
  );
  expect(windows.map((w) => w.partitionName)).toEqual([
    'outbox_events_p2026_11',
    'outbox_events_p2026_12',
    'outbox_events_p2027_01',
  ]);
});

test('parses monthly partition names strictly for their parent table', () => {
  expect(
    monthlyPartitionName('sync_engine_known_mutations', {
      year: 2026,
      month: 3,
    })
  ).toBe('sync_engine_known_mutations_p2026_03');
  expect(
    parseMonthlyPartitionName(
      'sync_engine_known_mutations',
      'sync_engine_known_mutations_p2026_03'
    )
  ).toEqual({ year: 2026, month: 3 });
  expect(
    parseMonthlyPartitionName(
      'sync_engine_known_mutations',
      'sync_engine_known_mutations_default'
    )
  ).toBeNull();
  expect(
    parseMonthlyPartitionName(
      'sync_engine_known_mutations',
      'other_table_p2026_03'
    )
  ).toBeNull();
  expect(
    parseMonthlyPartitionName(
      'sync_engine_known_mutations',
      'sync_engine_known_mutations_p2026_13'
    )
  ).toBeNull();
});

test('evaluates exact expiration boundaries without dropping in-retention rows', () => {
  const novTs = monthlyPartitionWindow(
    'sync_engine_observability_events',
    { year: 2026, month: 11 },
    'timestamp'
  );
  expect(
    isMonthlyPartitionExpired(novTs, {
      strategy: 'timestamp',
      cutoffMs: Date.UTC(2026, 11, 1) - 1,
    })
  ).toBe(false);
  expect(
    isMonthlyPartitionExpired(novTs, {
      strategy: 'timestamp',
      cutoffMs: Date.UTC(2026, 11, 1),
    })
  ).toBe(true);

  const sepPrefix = monthlyPartitionWindow(
    'sync_engine_known_mutations',
    { year: 2025, month: 9 },
    'month_prefix'
  );
  const octPrefix = monthlyPartitionWindow(
    'sync_engine_known_mutations',
    { year: 2025, month: 10 },
    'month_prefix'
  );
  expect(
    isMonthlyPartitionExpired(sepPrefix, {
      strategy: 'month_prefix',
      cutoffPrefix: '2025-10',
    })
  ).toBe(true);
  expect(
    isMonthlyPartitionExpired(octPrefix, {
      strategy: 'month_prefix',
      cutoffPrefix: '2025-10',
    })
  ).toBe(false);
});

test('parses native PostgreSQL and ISO partition bound expressions', () => {
  expect(
    parseRangeBoundExpr(
      "FOR VALUES FROM ('2026-11-01 00:00:00+00') TO ('2026-12-01 00:00:00+00')"
    )
  ).toEqual({
    lower: '2026-11-01 00:00:00+00',
    upper: '2026-12-01 00:00:00+00',
  });
  expect(
    parseRangeBoundExpr("FOR VALUES FROM ('2026-11') TO ('2026-12')")
  ).toEqual({ lower: '2026-11', upper: '2026-12' });
  expect(parseRangeBoundExpr('DEFAULT')).toBeNull();
});

test('DDL emitter emits composite PK for timestamp partition key and single PK for id partition key', () => {
  const tsSql = emitCreatePartitionedTable({
    table: 'sync_engine_observability_events',
    partitionColumn: 'created_at',
    columns: [
      { name: 'id', type: 'text' },
      { name: 'created_at', type: 'timestamp' },
      { name: 'event_name', type: 'text' },
    ],
  }).sql;
  expect(tsSql).toBe(
    'CREATE TABLE sync_engine_observability_events (id text NOT NULL, created_at timestamptz NOT NULL, event_name text, PRIMARY KEY (id, created_at)) PARTITION BY RANGE (created_at)'
  );

  const idSql = emitCreatePartitionedTable({
    table: 'sync_engine_known_mutations',
    partitionColumn: 'id',
    columns: [
      { name: 'id', type: 'text' },
      { name: 'keys', type: 'text' },
    ],
  }).sql;
  expect(idSql).toBe(
    'CREATE TABLE sync_engine_known_mutations (id text NOT NULL, keys text, PRIMARY KEY (id)) PARTITION BY RANGE (id)'
  );
});

test('emits partitioned indexes with optional partial predicates', () => {
  expect(
    emitCreatePartitionedIndex({
      name: 'ix_sync_engine_observability_events_mut',
      table: 'sync_engine_observability_events',
      columns: ['mutation_id'],
    }).sql
  ).toBe(
    'CREATE INDEX IF NOT EXISTS ix_sync_engine_observability_events_mut ON sync_engine_observability_events (mutation_id)'
  );
  expect(
    emitCreatePartitionedIndex({
      name: 'ix_outbox_events_avail',
      table: 'outbox_events',
      columns: ['available_at'],
      whereNull: ['deleted_at'],
    }).sql
  ).toBe(
    'CREATE INDEX IF NOT EXISTS ix_outbox_events_avail ON outbox_events (available_at) WHERE deleted_at IS NULL'
  );
});

test('refuses arbitrary table names, parent names, or injection in detach/drop/create DDL', () => {
  expect(() =>
    emitDropDetachedMonthlyPartition({
      table: 'match_history',
      partitionName: 'match_history',
    })
  ).toThrow(/must belong to parent/);
  expect(() =>
    emitDropDetachedMonthlyPartition({
      table: 'outbox_events',
      partitionName: 'match_history_p2026_11',
    })
  ).toThrow(/must belong to parent/);
  expect(() =>
    emitDropDetachedMonthlyPartition({
      table: 'outbox_events',
      partitionName: 'outbox_events_default',
    })
  ).toThrow(/must belong to parent/);
  expect(() =>
    emitDetachMonthlyPartition({
      table: 'outbox_events',
      partitionName: 'outbox_events_p2026_11; DROP TABLE match_history',
    })
  ).toThrow(/valid snake_case/);
  expect(() =>
    emitCreateMonthlyPartition({
      table: 'outbox_events',
      partitionName: 'outbox_events_p2026_11',
      lowerBound: '2026-12-01T00:00:00.000Z',
      upperBound: '2026-11-01T00:00:00.000Z',
    })
  ).toThrow(/lowerBound must precede upperBound/);
  expect(() =>
    emitCreateMonthlyPartition({
      table: 'outbox_events',
      partitionName: 'outbox_events_p2026_11',
      lowerBound: "2026-11-01'); DROP TABLE users; --",
      upperBound: '2026-12-01T00:00:00.000Z',
    })
  ).toThrow(/UTC month start/);
  expect(() => emitPartitionLockTimeout(0)).toThrow(/between 100ms/);
});

test('maintenance treats unpartitioned tables and SQLite catalogs as safe no-ops', async () => {
  const unpartitioned = createRecordingSqlClient({
    async query<T extends Record<string, unknown>>(_q: Sql<T>) {
      return scriptedRows<T>([]);
    },
  });
  expect(
    await ensureMonthlyPartitions(
      unpartitioned,
      {
        table: 'outbox_events',
        column: 'created_at',
        strategy: 'timestamp',
      },
      { nowMs: Date.parse('2026-11-15T00:00:00.000Z') }
    )
  ).toEqual({ partitioned: false, created: [], existing: [] });
  expect(
    await retireExpiredMonthlyPartitions(
      unpartitioned,
      {
        table: 'outbox_events',
        column: 'created_at',
        strategy: 'timestamp',
      },
      { cutoffMs: Date.parse('2026-11-14T00:00:00.000Z') }
    )
  ).toEqual({ partitioned: false, retired: [], skipped: [] });
  expect(unpartitioned.runCalls).toEqual([]);

  const sqliteLike = createRecordingSqlClient({
    async query() {
      throw new Error('SQLiteError: no such table: pg_class');
    },
  });
  expect(await findPartitionedTables(sqliteLike, ['outbox_events'])).toEqual(
    new Set()
  );
  expect(
    await inspectMonthlyPartitionedTable(sqliteLike, {
      table: 'outbox_events',
      strategy: 'timestamp',
    })
  ).toEqual({ partitioned: false });
});

test('verifies native PostgreSQL timestamp bound format and skips DEFAULT partitions', async () => {
  const client = createRecordingSqlClient({
    async query<T extends Record<string, unknown>>(q: Sql<T>) {
      if (q.sql.includes('pg_get_partkeydef')) {
        return scriptedRows<T>([{ partkey: 'RANGE (created_at)' }]);
      }
      return scriptedRows<T>([
        {
          child: 'sync_engine_observability_events_p2026_10',
          bound:
            "FOR VALUES FROM ('2026-10-01 00:00:00+00') TO ('2026-11-01 00:00:00+00')",
        },
        {
          child: 'sync_engine_observability_events_default',
          bound: 'DEFAULT',
        },
      ]);
    },
  });

  const state = await inspectMonthlyPartitionedTable(client, {
    table: 'sync_engine_observability_events',
    strategy: 'timestamp',
  });
  expect(state.partitioned).toBe(true);
  if (!state.partitioned) throw new Error('expected partitioned state');
  expect(state.partitions[0]?.window?.partitionName).toBe(
    'sync_engine_observability_events_p2026_10'
  );
  expect(state.partitions[1]?.window).toBeNull();

  const retired = await retireExpiredMonthlyPartitions(
    client,
    {
      table: 'sync_engine_observability_events',
      column: 'created_at',
      strategy: 'timestamp',
    },
    { cutoffMs: Date.parse('2026-11-15T00:00:00.000Z') }
  );
  expect(retired).toEqual({
    partitioned: true,
    retired: ['sync_engine_observability_events_p2026_10'],
    skipped: [],
  });
  expect(client.runCalls.map((c) => c.sql)).toEqual([
    'ALTER TABLE sync_engine_observability_events DETACH PARTITION sync_engine_observability_events_p2026_10 CONCURRENTLY',
    'DROP TABLE IF EXISTS sync_engine_observability_events_p2026_10',
  ]);
});

test('falls back to lock-timeout transactional detach if CONCURRENTLY runs inside a transaction', async () => {
  let sawConcurrent = false;
  const client = createRecordingSqlClient({
    async query<T extends Record<string, unknown>>(q: Sql<T>) {
      if (q.sql.includes('pg_get_partkeydef')) {
        return scriptedRows<T>([{ partkey: 'RANGE (id)' }]);
      }
      return scriptedRows<T>([
        {
          child: 'sync_engine_known_mutations_p2025_09',
          bound: "FOR VALUES FROM ('2025-09') TO ('2025-10')",
        },
      ]);
    },
    async run(q) {
      if (q.sql.includes('CONCURRENTLY')) {
        sawConcurrent = true;
        const err = Object.assign(
          new Error(
            'ALTER TABLE ... DETACH CONCURRENTLY cannot run inside a transaction block'
          ),
          { code: '25001' }
        );
        throw err;
      }
      return { changes: 0, lastInsertRowid: 0 };
    },
  });

  const retired = await retireExpiredMonthlyPartitions(
    client,
    {
      table: 'sync_engine_known_mutations',
      column: 'id',
      strategy: 'month_prefix',
    },
    { cutoffPrefix: '2025-10', lockTimeoutMs: 2500 }
  );
  expect(sawConcurrent).toBe(true);
  expect(retired.retired).toEqual(['sync_engine_known_mutations_p2025_09']);
  expect(client.runCalls.map((c) => c.sql)).toEqual([
    'ALTER TABLE sync_engine_known_mutations DETACH PARTITION sync_engine_known_mutations_p2025_09 CONCURRENTLY',
    "SET LOCAL lock_timeout = '2500ms'",
    'ALTER TABLE sync_engine_known_mutations DETACH PARTITION sync_engine_known_mutations_p2025_09',
    'DROP TABLE IF EXISTS sync_engine_known_mutations_p2025_09',
  ]);
});
