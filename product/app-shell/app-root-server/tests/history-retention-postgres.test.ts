import { expect, test } from 'bun:test';
import { runScheduledOutboxRound } from '@libs/app-root-server-ts/scheduled-outbox-round';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { reconcileSyncEnginePostgres } from '@pkgs/sync-engine-shared-ts/reconcile-sync-engine-postgres';

const DAY_MS = 86_400_000;
const RETENTION_DAYS = 30;
const START = Date.parse('2026-11-29T12:00:00.000Z');

const Saved = createMessageNamespace('outbox', 'history-retention')(
  'saved',
  (value): value is { day: number } =>
    isPlainRecord(value) && typeof value['day'] === 'number'
);

function countDeletes(client: SqlClient, deleted: number[]): SqlClient {
  const counted = (target: SqlClient): SqlClient =>
    new Proxy(target, {
      get(inner, key) {
        if (key === 'query') {
          return async (query: Sql<Record<string, unknown>>) => {
            const rows = await inner.query(query);
            if (/^\s*DELETE\b/i.test(query.sql)) deleted.push(rows.length);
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
  const registry = new OutboxConsumerRegistry();
  registry.register({ id: 'work', on: Saved, handler: async () => {} });
  const deletedPerStatement: number[] = [];
  const counted = countDeletes(db, deletedPerStatement);
  const round = () =>
    runScheduledOutboxRound({
      db: counted,
      clock: { now: () => now },
      createId,
      consumerRegistry: registry,
      objectStore: new ObjectStoreImplInMemory(),
      pubsub: null,
      pause: async () => {},
    });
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
  return {
    db,
    round,
    save,
    deletedPerStatement,
    stored,
    at: (ms: number) => {
      now = START + ms;
    },
  };
}

// regression: bookkeeping-tables-grew-forever
test('steady use for two months stores one month of bookkeeping', async () => {
  const h = await openHistory();
  try {
    await h.round();
    const stored: (readonly number[])[] = [];
    for (let day = 0; day < 2 * RETENTION_DAYS; day++) {
      h.at(day * DAY_MS);
      await h.save(day);
      await h.round();
      stored.push(await h.stored());
    }
    expect(stored[RETENTION_DAYS - 1]).toEqual([30, 30, 30]);
    expect(stored.at(-1)).toEqual([30, 30, 30]);
  } finally {
    await h.db.disconnect();
  }
});

test('expired bookkeeping waits for the ten-minute mark, and a backlog clears in one round', async () => {
  const h = await openHistory();
  try {
    await h.round();
    const at = new Date(START).toISOString();
    await h.db.run(sql`
      INSERT INTO sync_engine_observability_events (id, event_name, mutation_id, created_at, updated_at, deleted_at)
      VALUES ${bulk(
        Array.from({ length: 501 }, (_, row) => row).map((row) => [
          `trail-${String(row)}`,
          'app.mutation.persisted',
          `mutation-${String(row)}`,
          at,
          at,
          null,
        ])
      )}
    `);
    h.at((RETENTION_DAYS + 1) * DAY_MS + 60_000);
    await h.round();
    expect((await h.stored())[2]).toBe(501);
    h.at((RETENTION_DAYS + 1) * DAY_MS + 10 * 60_000);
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
    const at = new Date(START).toISOString();
    const rows = 600;
    await h.db.run(sql`
      INSERT INTO sync_engine_observability_events (id, event_name, mutation_id, created_at, updated_at, deleted_at)
      VALUES ${bulk(
        Array.from({ length: rows }, (_, row) => row).map((row) => [
          `trail-${String(row)}`,
          'app.mutation.persisted',
          `mutation-${String(row)}`,
          at,
          at,
          null,
        ])
      )}
    `);
    h.at((RETENTION_DAYS + 1) * DAY_MS + 10 * 60_000);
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
