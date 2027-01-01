import { expect, test } from 'bun:test';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { REQUESTS_KEPT_MS } from '@platform/matchmaking-sql-shared/earlier-searches';
import { matchmakingRequests } from '@platform/matchmaking-sql-shared/tables';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutboxPostgres } from '@platform/outbox-shared/reconcile';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import sql, { bulk, type Sql } from '@platform/sql-shared/sql';
import {
  CHANGES_KNOWN_PER_MONTH,
  forgetSettledReceipts,
  isSettledMutation,
} from '@platform/sync-engine-server/known-mutations';
import { reconcileSyncEnginePostgres } from '@platform/sync-engine-shared/reconcile-sync-engine-postgres';
import { runScheduledOutboxRound } from '@product/app-root-server/scheduled-outbox-round';
import { PERMISSIONS_TABLES } from '@product/permissions-shared/tables';

type OutboxEnv = ConstructorParameters<typeof Outbox>[0]['env'];

const DAY_MS = 86_400_000;
const TRAIL_DAYS = 30;
const WORK_DAYS = 1;
const RECEIPT_DAYS = 7;
const ALLOWANCE_DAYS = 100;
const START = Date.parse('2026-11-29T12:00:00.000Z');

const Saved = createMessageNamespace('outbox', 'history-retention')(
  'saved',
  (value): value is { day: number } =>
    isPlainRecord(value) && typeof value['day'] === 'number'
);

function countDeletes(
  client: SqlClient,
  onDelete: (rows: number) => void,
  refuses: (statement: string) => boolean
): SqlClient {
  const counted = (target: SqlClient): SqlClient =>
    new Proxy(target, {
      get(inner, key) {
        if (key === 'query') {
          return async (query: Sql<Record<string, unknown>>) => {
            if (refuses(query.sql)) throw new Error('the disk is full');
            const rows = await inner.query(query);
            if (/^\s*DELETE\b/i.test(query.sql)) onDelete(rows.length);
            return rows;
          };
        }
        if (key === 'transaction') {
          return (
            fn: (tx: SqlClient) => Promise<unknown>,
            mode?: SqlTransactionMode
          ) => inner.transaction((tx) => fn(counted(tx)), mode);
        }
        const value: unknown = Reflect.get(inner, key, inner);
        return typeof value === 'function' ? value.bind(inner) : value;
      },
    });
  return counted(client);
}

function historyWriter(db: SqlClient, env: OutboxEnv) {
  const save = async (day: number) => {
    const at = env.now().toISOString();
    await new Outbox({ tx: db, env }).send({
      id: `saved-${String(day)}`,
      message: Saved({ day }),
    });
    await db.run(sql`
      INSERT INTO sync_engine_observability_events (id, event_name, mutation_id, created_at, updated_at, deleted_at)
      VALUES (${`trail-${String(day)}`}, ${'app.mutation.persisted'}, ${`mutation-${String(day)}`}, ${at}, ${at}, ${null})
    `);
  };
  const saveTrail = (rows: number) => {
    const at = new Date(START).toISOString();
    const backlog = Array.from({ length: rows }, (_, row) => String(row));
    return db.run(sql`
      INSERT INTO sync_engine_observability_events (id, event_name, mutation_id, created_at, updated_at, deleted_at)
      VALUES ${bulk(
        backlog.map((row) => [
          `backlog-${row}`,
          'app.mutation.persisted',
          `backlog-mutation-${row}`,
          at,
          at,
          null,
        ])
      )}
    `);
  };
  const stored = async () => {
    const [row] = await db.query(sql<{
      events: number;
      deliveries: number;
      trail: number;
    }>`
      SELECT (SELECT COUNT(*) FROM outbox_events) AS events,
             (SELECT COUNT(*) FROM outbox_deliveries) AS deliveries,
             (SELECT COUNT(*) FROM sync_engine_observability_events) AS trail
    `);
    return [row?.events, row?.deliveries, row?.trail].map(Number);
  };
  return { save, saveTrail, stored };
}

function deletionLog() {
  const perStatement: number[] = [];
  let takesMs = 0;
  let refused: RegExp | null = null;
  return {
    perStatement,
    takesMs: () => takesMs,
    refuses: (statement: string) => refused?.test(statement) ?? false,
    deletesTake: (ms: number) => {
      takesMs = ms;
    },
    refuse: (statements: RegExp) => {
      refused = statements;
    },
  };
}

function deliveryLog(onDelivery: () => number) {
  const deliveredAt: number[] = [];
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'work',
    on: Saved,
    handler: async () => {
      deliveredAt.push(onDelivery());
    },
  });
  return { deliveredAt, registry };
}

async function openHistory() {
  let now = START;
  let ids = 0;
  const createId = () => `id-${String(++ids)}`;
  const env = { now: () => new Date(now), createId };
  const db = SqlClientImplEmulatesPostgres.open({ seed: 7, now: env.now });
  await db.connect();
  const options = { dbScope: db.dbScope, alreadyInTransaction: false };
  await reconcileOutboxPostgres(db, options);
  await reconcileSyncEnginePostgres(db, options);
  const deliveries = deliveryLog(() => now - START);
  const deletions = deletionLog();
  const counted = countDeletes(
    db,
    (rows) => {
      deletions.perStatement.push(rows);
      now += deletions.takesMs();
    },
    deletions.refuses
  );
  const round = (shouldYield?: () => boolean) =>
    runScheduledOutboxRound({
      db: counted,
      ...(shouldYield === undefined ? {} : { shouldYield }),
      clock: { now: () => now },
      createId,
      consumerRegistry: deliveries.registry,
      objectStore: new ObjectStoreImplInMemory(),
      pubsub: null,
      pause: async (ms) => {
        now += deletions.takesMs() === 0 ? 0 : ms;
      },
    });
  return {
    db,
    round,
    ...historyWriter(db, env),
    deletedPerStatement: deletions.perStatement,
    deliveredAt: deliveries.deliveredAt,
    deletesTake: deletions.deletesTake,
    refuse: deletions.refuse,
    at: (ms: number) => {
      now = START + ms;
    },
  };
}

// regression: bookkeeping-tables-grew-forever
test('steady use for two months stores settled work bounded by 24h retention and a month of the trail', async () => {
  const h = await openHistory();
  try {
    await h.round();
    const stored: (readonly number[])[] = [];
    for (let day = 0; day < 2 * TRAIL_DAYS; day++) {
      h.at(day * DAY_MS);
      await h.save(day);
      await h.round();
      stored.push(await h.stored());
    }
    expect(stored[TRAIL_DAYS - 1]).toEqual([
      WORK_DAYS + 1,
      WORK_DAYS + 1,
      TRAIL_DAYS,
    ]);
    expect(stored.at(-1)).toEqual([WORK_DAYS + 1, WORK_DAYS + 1, TRAIL_DAYS]);
  } finally {
    await h.db.disconnect();
  }
});

test('expired bookkeeping waits for the ten-minute mark, and a backlog clears in one round', async () => {
  const h = await openHistory();
  try {
    await h.round();
    await h.saveTrail(501);
    h.at((TRAIL_DAYS + 1) * DAY_MS + 60_000);
    await h.round();
    expect((await h.stored())[2]).toBe(501);
    h.at((TRAIL_DAYS + 1) * DAY_MS + 10 * 60_000);
    await h.round();
    expect((await h.stored())[2]).toBe(0);
  } finally {
    await h.db.disconnect();
  }
});

// regression: storage-answers-quickly-pruned-in-slow-batches
test('a backlog is deleted in statements small enough to answer within 15 ms', async () => {
  const h = await openHistory();
  try {
    await h.round();
    const rows = 600;
    await h.saveTrail(rows);
    h.at((TRAIL_DAYS + 1) * DAY_MS + 10 * 60_000);
    await h.round();
    expect((await h.stored())[2]).toBe(0);
    expect(h.deletedPerStatement.reduce((sum, count) => sum + count, 0)).toBe(
      rows
    );
    expect(Math.max(...h.deletedPerStatement)).toBeLessThanOrEqual(25);
  } finally {
    await h.db.disconnect();
  }
});

test('a backlog that one round cannot clear goes on at the next mark', async () => {
  const h = await openHistory();
  try {
    await h.round();
    await h.saveTrail(100);
    h.at((TRAIL_DAYS + 1) * DAY_MS);
    await h.round(() => h.deletedPerStatement.length >= 6);
    const left = (await h.stored())[2] ?? 0;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(100);
    h.at((TRAIL_DAYS + 1) * DAY_MS + 10 * 60_000);
    await h.round();
    expect((await h.stored())[2]).toBe(0);
  } finally {
    await h.db.disconnect();
  }
});

test('a backlog keeps no work waiting that falls due meanwhile', async () => {
  const h = await openHistory();
  try {
    await h.round();
    await h.saveTrail(1_000);
    const start = (TRAIL_DAYS + 1) * DAY_MS;
    h.at(start + 15_000);
    await h.save(1);
    h.at(start);
    h.deletesTake(2_000);
    await h.round();
    expect(h.deliveredAt).toHaveLength(1);
    expect((h.deliveredAt[0] ?? 0) - start).toBeLessThan(15_000 + 2 * 2_000);
    expect((await h.stored())[2]).toBeGreaterThan(0);
  } finally {
    await h.db.disconnect();
  }
});

test('a kind of record that cannot be deleted leaves the others their turn', async () => {
  const h = await openHistory();
  try {
    await h.round();
    await h.save(1);
    h.refuse(/^\s*DELETE\s+FROM\s+outbox_/i);
    await h.saveTrail(60);
    h.at((TRAIL_DAYS + 1) * DAY_MS);
    await h.round();
    expect(await h.stored()).toEqual([1, 1, 0]);
  } finally {
    await h.db.disconnect();
  }
});

test('receipts of saved changes shrink to a mark each after a week', async () => {
  const h = await openHistory();
  try {
    await h.round();
    const at = new Date(START).toISOString();
    const receipts = [
      ['one', 'phone', 'applied'],
      ['two', 'phone', 'applied'],
      ['three', 'tablet', 'applied'],
      ['four', 'phone', 'rejected'],
    ] as const;
    await h.db.run(sql`
      INSERT INTO sync_engine_mutations_applied (id, mutation_id, client_id, seq, status, created_at, updated_at, deleted_at)
      VALUES ${bulk(receipts.map(([id, device, status], seq) => [id, id, device, seq, status, at, at, null]))}
    `);
    await h.db.run(sql`
      INSERT INTO sync_engine_write_rejections (id, mutation_id, client_id, code, message, created_at, updated_at, deleted_at, acknowledged)
      VALUES (${'refusal'}, ${'four'}, ${'phone'}, ${'not_granted'}, ${'No.'}, ${at}, ${at}, ${null}, ${0})
    `);
    h.at(RECEIPT_DAYS * DAY_MS + 5 * 60_000);
    await h.round();
    const kept = await h.db.query(sql<{ rows: number }>`
      SELECT (SELECT COUNT(*) FROM sync_engine_mutations_applied)
           + (SELECT COUNT(*) FROM sync_engine_write_rejections) AS rows
    `);
    expect(Number(kept[0]?.rows)).toBe(0);
    const marks = await h.db.query(sql<{ id: string; marks: number }>`
      SELECT id, LENGTH(keys) / 12 AS marks
        FROM sync_engine_known_mutations ORDER BY id
    `);
    expect(marks.map((row) => [row.id, Number(row.marks)])).toEqual([
      ['2026-11:phone', 2],
      ['2026-11:tablet', 1],
    ]);
    const known = (id: string, clientId: string) =>
      isSettledMutation(h.db, { id, clientId }, START + RECEIPT_DAYS * DAY_MS);
    expect(await known('two', 'phone')).toBe(true);
    expect(await known('three', 'tablet')).toBe(true);
    expect(await known('four', 'phone')).toBe(false);
  } finally {
    await h.db.disconnect();
  }
});

test('the expiry round forgets preparations and withdrawals without a later search', async () => {
  const h = await openHistory();
  try {
    const schema = registerTables([matchmakingRequests]);
    await reconcilePostgresSchema(h.db, schema, h.db.dbScope);
    const now = START + REQUESTS_KEPT_MS + 7 * 60_000;
    const old = new Date(START).toISOString();
    const live = new Date(now - 1).toISOString();
    const searchId = (id: string) => JSON.stringify(['alice', id]);
    const row = (id: string, kind: string, result: unknown = {}, at = old) => ({
      id,
      kind,
      data: JSON.stringify(result),
      at,
    });
    const receipts = [
      ...Array.from({ length: 25 }, (_, i) =>
        row(`abandoned-${String(i)}`, 'prepare')
      ),
      row('spent', 'prepare'),
      row('started', 'begin', {
        outcome: 'started',
        participantId: searchId('started'),
      }),
      row('withdraw-started', 'withdraw', { searchId: searchId('started') }),
      row('cancelled', 'cancel'),
      row('stopped', 'stop'),
      row('live', 'prepare', {}, live),
    ];
    const blocked = { outcome: 'unavailable', participantId: null };
    for (let i = 0; i < 13; i++) {
      const id = `pending-${String(i)}`;
      receipts.push(
        row(id, 'begin', blocked),
        row(`withdraw-${id}`, 'withdraw', { searchId: searchId(id) })
      );
    }
    await h.db.run(sql`
      INSERT INTO matchmaking_requests (id, owner_id, request_id, kind, result, created_at, updated_at, deleted_at)
      VALUES ${bulk(receipts.map(({ id, kind, data, at }) => [searchId(id), 'alice', id, kind, data, at, at, null]))}
    `);
    const kept = async () => {
      const rows = await h.db.query(sql<{ request_id: string }>`
        SELECT request_id FROM matchmaking_requests ORDER BY request_id
      `);
      return rows.map((r) => r.request_id);
    };
    h.at(now - START - 1);
    await h.round();
    expect(await kept()).toHaveLength(receipts.length);
    h.at(now - START);
    await h.round();
    expect(await kept()).toEqual(['cancelled', 'live', 'started', 'stopped']);
    expect(h.deletedPerStatement.filter((n) => n > 0)).toEqual([25, 24, 1, 3]);
  } finally {
    await h.db.disconnect();
  }
});

test('used allowances are forgotten after a hundred days', async () => {
  const h = await openHistory();
  try {
    await reconcilePostgresSchema(
      h.db,
      registerTables(PERMISSIONS_TABLES),
      h.db.dbScope
    );
    await h.round();
    const uses = Array.from({ length: 30 }, (_, day) => ({
      id: `use-${String(day)}`,
      at: new Date(START + day * DAY_MS).toISOString(),
    }));
    await h.db.run(sql`
      INSERT INTO permissions_quota_ledger (id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version, created_at, updated_at, deleted_at)
      VALUES ${bulk(uses.map(({ id, at }) => [id, 'alice', 'puzzle.rated.solve', id, 1, at, 'seeded', at, at, null]))}
    `);
    const kept = async () => {
      const rows = await h.db.query(sql<{ id: string }>`
        SELECT id FROM permissions_quota_ledger ORDER BY consumed_at, id
      `);
      return rows.map((row) => row.id);
    };
    h.at(ALLOWANCE_DAYS * DAY_MS - 5 * 60_000);
    await h.round();
    expect(await kept()).toHaveLength(uses.length);
    h.at((ALLOWANCE_DAYS + 27) * DAY_MS + 5 * 60_000);
    await h.round();
    expect(await kept()).toEqual(['use-28', 'use-29']);
  } finally {
    await h.db.disconnect();
  }
});

test.each(['distinct', 'collision', 'unicode'])(
  'a full replay bucket preserves both receipt IDs with %s return tokens',
  async (kind) => {
    const account = 'a'.repeat(36);
    const first = '1'.repeat(36);
    const tail = '3'.repeat(36);
    const fullDevice =
      kind === 'collision'
        ? first.slice(0, 35) + '9'
        : kind === 'unicode'
          ? '🦊'.repeat(20)
          : '2'.repeat(36);
    const h = await openHistory();
    try {
      const at = new Date(START).toISOString();
      const nowMs = START + (RECEIPT_DAYS + 1) * DAY_MS;
      const full = '0123456789ab'.repeat(CHANGES_KNOWN_PER_MONTH);
      await h.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at)
      VALUES ${bulk(['', '#1', '#2', '#3'].map((suffix) => ['2026-11:' + fullDevice + suffix, full, at, at]))}
    `);
      await h.db.run(sql`
      INSERT INTO sync_engine_mutations_applied (id, mutation_id, client_id, account_id, seq, status, created_at, updated_at)
      VALUES ${bulk(['first', 'middle', 'old', 'tail'].map((id, seq) => [id, id === 'old' ? 'legacy-id' : id, seq === 0 ? first : seq === 3 ? tail : fullDevice, account, seq, 'applied', at, at]))}
    `);
      expect(await forgetSettledReceipts(h.db, { nowMs, limit: 25 })).toBe(2);
      expect(
        await h.db.query(
          sql<{
            id: string;
            mutation_id: string;
          }>`SELECT id, mutation_id FROM sync_engine_mutations_applied ORDER BY id`
        )
      ).toEqual([
        { id: 'middle', mutation_id: 'middle' },
        { id: 'old', mutation_id: 'legacy-id' },
      ]);
      for (const id of ['first', 'tail']) {
        expect(
          await isSettledMutation(
            h.db,
            { id, clientId: id === 'first' ? first : tail },
            nowMs
          )
        ).toBe(true);
        expect(
          await isSettledMutation(
            h.db,
            { id, clientId: 'other', accountId: account },
            nowMs
          )
        ).toBe(true);
      }
    } finally {
      await h.db.disconnect();
    }
  }
);
