import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { queueLegacyExportCleanup } from '@product/account-privacy-server/export-cleanup';
import {
  exportPreparationConsumer,
  registerPrivacyConsumers,
} from '@product/account-privacy-server/privacy-consumers';
import {
  expireExport,
  prepareExport,
} from '@product/account-privacy-shared/messages';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import {
  ACCOUNT,
  ASKED,
  ask,
  MINUTE,
  NO_ROOMS,
} from './privacy-request.fixture';

async function openExportTestHarness() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  const objectStore = new ObjectStoreImplInMemory();
  await db.connect();
  await reconcileSqliteSchema(db, registerTables([...ACCOUNT_PRIVACY_TABLES]));
  await reconcileOutbox(db);
  let ids = 0;
  const createId = () => `id-${++ids}`;
  const state = { failSnapshot: true };
  const contribution: AccountPrivacyContribution = {
    name: 'notes',
    snapshot: async ({ tx }) => {
      await tx.query(
        sql<{ n: number }>`SELECT COUNT(*) AS n FROM profile_account_privacy`
      );
      if (state.failSnapshot) {
        await tx.run(
          sql`SELECT * FROM missing_privacy_table_for_savepoint_test`
        );
      }
      return { ok: true };
    },
    tables: ['notes'],
    withdrawalStatus: 'immediate',
    withdraw: async () => undefined,
    erase: async () => undefined,
  };
  const registry = new OutboxConsumerRegistry();
  registerPrivacyConsumers(registry, [contribution], NO_ROOMS, {
    judged: () => undefined,
  });
  await syncOutboxSubscriptions(db, {
    clock: { now: () => ASKED },
    registry,
  });
  return { db, objectStore, createId, state, registry };
}

async function seedReadyExportAndQueueExpiry(
  db: SqlClient,
  objectStore: ObjectStoreImplInMemory,
  createId: () => string
): Promise<void> {
  await db.run(
    sql`UPDATE profile_account_privacy SET export_status = ${'Ready'}, ready_at = ${new Date(ASKED).toISOString()}, export_detail = ${'{}'}, export_summary = ${'s'} WHERE owner_id = ${ACCOUNT}`
  );
  await objectStore.put(
    `privacy/exports/${ACCOUNT}.json`,
    new TextEncoder().encode('{}'),
    'application/json'
  );
  await new Outbox({
    tx: db,
    env: { now: () => new Date(ASKED), createId },
  }).send({
    id: createId(),
    message: expireExport({ accountId: ACCOUNT }),
  });
  await db.run(
    sql`UPDATE profile_account_privacy SET export_status = ${'Preparing'} WHERE owner_id = ${ACCOUNT}`
  );
}

test('export preparation rolls back SQL savepoints and leaves no object when snapshot fails, and expire checks Ready status', async () => {
  const { db, objectStore, createId, state, registry } =
    await openExportTestHarness();
  try {
    await ask(db, 'export', createId);
    await drainOutbox({
      db,
      clock: { now: () => ASKED + MINUTE },
      createId,
      registry,
      objectStore,
    });
    const failedRow = await db.query(
      sql<{
        export_status: string;
      }>`SELECT export_status FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}`
    );
    expect(failedRow[0]?.export_status).toBe('ExportFailed');
    expect(await objectStore.get(`privacy/exports/${ACCOUNT}.json`)).toBeNull();

    state.failSnapshot = false;
    await seedReadyExportAndQueueExpiry(db, objectStore, createId);
    await drainOutbox({
      db,
      clock: { now: () => ASKED + 8 * 86_400_000 },
      createId,
      registry,
      objectStore,
    });
    expect(
      await objectStore.get(`privacy/exports/${ACCOUNT}.json`)
    ).not.toBeNull();
  } finally {
    await db.disconnect();
  }
});
const DAY = 86_400_000;
const exportKey = `privacy/exports/${ACCOUNT}.json`;

async function replaceExport(
  h: Awaited<ReturnType<typeof openExportTestHarness>>,
  now: number
) {
  const { db, createId } = h;
  await db.run(
    sql`UPDATE profile_account_privacy SET export_status = ${'Preparing'}, requested_at = ${new Date(now).toISOString()}, ready_at = ${null}, export_detail = ${null}, export_summary = ${null} WHERE owner_id = ${ACCOUNT}`
  );
  await new Outbox({
    tx: db,
    env: { now: () => new Date(now), createId },
  }).send({
    id: createId(),
    message: prepareExport({ accountId: ACCOUNT }),
    availableAt: new Date(now + 1000),
  });
}

async function readyExport() {
  const h = await openExportTestHarness();
  const { db, objectStore, createId, state, registry } = h;
  const drain = (at: number) =>
    drainOutbox({
      db,
      clock: { now: () => at },
      createId,
      registry,
      objectStore,
    });
  state.failSnapshot = false;
  await ask(db, 'export', createId);
  await drain(ASKED + MINUTE);
  return { ...h, drain };
}

test('a failed replacement removes a legacy export object after a failed snapshot', async () => {
  const h = await readyExport();
  try {
    expect(await h.objectStore.get(exportKey)).toBeNull();
    await h.objectStore.put(
      exportKey,
      new TextEncoder().encode('{}'),
      'application/json'
    );
    const now = ASKED + 2 * MINUTE;
    await replaceExport(h, now);
    h.state.failSnapshot = true;
    await h.drain(now + MINUTE);
    await h.drain(now + 2 * MINUTE);
    const [row] = await h.db.query(
      sql<{
        export_status: string;
        export_detail: string | null;
      }>`SELECT export_status, export_detail FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}`
    );
    expect(row?.export_status).toBe('ExportFailed');
    expect(row?.export_detail).toBeNull();
    expect(await h.objectStore.get(exportKey)).toBeNull();
  } finally {
    await h.db.disconnect();
  }
});

test('an old expiry cannot remove a replacement before its own deadline', async () => {
  const h = await readyExport();
  try {
    expect(await h.objectStore.get(exportKey)).toBeNull();
    await replaceExport(h, ASKED + 5 * DAY);
    await h.drain(ASKED + 5 * DAY + MINUTE);
    await h.drain(ASKED + 8 * DAY);
    const [active] = await h.db.query(
      sql<{
        export_status: string;
        export_detail: string | null;
      }>`SELECT export_status, export_detail FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}`
    );
    expect(active?.export_status).toBe('Ready');
    expect(active?.export_detail).not.toBeNull();
    expect(await h.objectStore.get(exportKey)).toBeNull();
    await h.drain(ASKED + 12 * DAY + MINUTE);
    const [expired] = await h.db.query(
      sql<{
        export_status: string;
        export_detail: string | null;
      }>`SELECT export_status, export_detail FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}`
    );
    expect(expired?.export_status).toBe('Expired');
    expect(expired?.export_detail).toBeNull();
  } finally {
    await h.db.disconnect();
  }
});

test('cleanup retries a failed object deletion without losing the failed replacement status', async () => {
  const h = await readyExport();
  const now = ASKED + 2 * MINUTE;
  try {
    await h.objectStore.put(
      exportKey,
      new TextEncoder().encode('{}'),
      'application/json'
    );
    await replaceExport(h, now);
    h.state.failSnapshot = true;
    h.objectStore.armFault(new Error('Deletion temporarily unavailable'));
    await h.drain(now + MINUTE);
    await h.drain(now + MINUTE);
    expect(await h.objectStore.head(exportKey)).toBe(true);
    await h.drain(now + DAY);
    expect(await h.objectStore.head(exportKey)).toBe(false);
    const [row] = await h.db.query(
      sql<{
        export_status: string;
      }>`SELECT export_status FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}`
    );
    expect(row?.export_status).toBe('ExportFailed');
  } finally {
    await h.db.disconnect();
  }
});

for (const replaced of [false, true]) {
  test(
    'legacy cleanup rechecks the current export before deletion, replaced=' +
      String(replaced),
    async () => {
      const h = await readyExport();
      const now = ASKED + 2 * MINUTE;
      try {
        await h.objectStore.put(
          exportKey,
          new TextEncoder().encode('{}'),
          'application/json'
        );
        await h.db.run(
          sql`UPDATE profile_account_privacy SET export_status = ${'ExportFailed'}, ready_at = ${null}, export_detail = ${null}, export_summary = ${null} WHERE owner_id = ${ACCOUNT}`
        );
        const queue = () =>
          queueLegacyExportCleanup(h.db, {
            createId: h.createId,
            now: () => new Date(now + 3 * MINUTE),
          });
        await h.db.run(sql`DELETE FROM outbox_subscriptions`);
        expect(await queue()).toBe(false);
        await syncOutboxSubscriptions(h.db, {
          clock: { now: () => now },
          registry: h.registry,
        });
        expect(await queue()).toBe(true);
        if (replaced) {
          await replaceExport(h, now);
          await h.drain(now + MINUTE);
        }
        expect(await h.objectStore.head(exportKey)).toBe(true);
        await h.drain(now + 4 * MINUTE);
        expect(await h.objectStore.head(exportKey)).toBe(replaced);
      } finally {
        await h.db.disconnect();
      }
    }
  );
}

test('legacy cleanup requires a valid count and skips transactions when there is no work', async () => {
  const { db, createId } = await openExportTestHarness();
  try {
    const env = { createId, now: () => new Date(ASKED) };
    const transaction = async (): Promise<never> => {
      throw new Error('unexpected cleanup transaction');
    };
    await expect(
      queueLegacyExportCleanup({ query: async () => [], transaction }, env)
    ).rejects.toThrow('Invalid failed export count');
    expect(
      await queueLegacyExportCleanup(
        { query: db.query.bind(db), transaction },
        env
      )
    ).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('a partial count cannot cause unbounded cleanup when new failed exports arrive', async () => {
  const { db, createId } = await openExportTestHarness();
  try {
    await db.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status)
      VALUES ('first', 'first', 'ExportFailed')
    `);
    const env = { createId, now: () => new Date(ASKED) };
    const complete = await queueLegacyExportCleanup(
      {
        query: db.query.bind(db),
        async transaction(run) {
          for (let i = 1; i < 100; i++) {
            const id = 'later-' + String(i);
            await db.run(sql`
            INSERT INTO profile_account_privacy (id, owner_id, export_status)
            VALUES (${id}, ${id}, 'ExportFailed')
          `);
          }
          return db.transaction(run);
        },
      },
      env
    );
    expect(complete).toBe(false);
    const [count] = await db.query(
      sql<{ total: number }>`SELECT COUNT(*) AS total FROM outbox_events`
    );
    expect(count?.total).toBe(100);
    expect(await queueLegacyExportCleanup(db, env)).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('legacy cleanup commits bounded batches and enqueues every failed owner once', async () => {
  const { db, createId } = await openExportTestHarness();
  try {
    for (let i = 0; i < 205; i++) {
      const id = 'user-' + String(i);
      await db.run(sql`
        INSERT INTO profile_account_privacy (id, owner_id, export_status)
        VALUES (${id}, ${id}, ${'ExportFailed'})
      `);
    }
    const batches: number[] = [];
    const queued = await queueLegacyExportCleanup(
      {
        query: db.query.bind(db),
        async transaction(run) {
          const result = await db.transaction(run);
          const [row] = await db.query(sql<{ total: number }>`
            SELECT COUNT(*) AS total FROM outbox_events
          `);
          if (row) batches.push(row.total);
          return result;
        },
      },
      { createId, now: () => new Date(ASKED) }
    );
    expect(queued).toBe(true);
    expect(batches).toEqual([100, 200, 205]);
    const [row] = await db.query(sql<{ total: number }>`
      SELECT COUNT(DISTINCT payload) AS total FROM outbox_events
    `);
    expect(row?.total).toBe(205);
  } finally {
    await db.disconnect();
  }
});

test('an export must have a request time before any object can be prepared', async () => {
  const { db, objectStore, createId } = await openExportTestHarness();
  try {
    await db.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status)
      VALUES (${ACCOUNT}, ${ACCOUNT}, 'Preparing')
    `);
    const consumer = exportPreparationConsumer([], NO_ROOMS);
    await expect(
      consumer.handler(
        {
          tx: db,
          clock: { now: () => ASKED },
          createId,
          objectStore,
        },
        { accountId: ACCOUNT }
      )
    ).rejects.toThrow('Missing personal export request time');
    expect(await objectStore.head(exportKey)).toBe(false);
  } finally {
    await db.disconnect();
  }
});

test('duplicate personal data categories fail the export without overwriting user data', async () => {
  const { db, objectStore, createId } = await openExportTestHarness();
  try {
    const contribution: AccountPrivacyContribution = {
      name: 'notes',
      tables: ['notes'],
      snapshot: async () => ({ note: 'personal' }),
      withdrawalStatus: 'immediate',
      withdraw: async () => undefined,
      erase: async () => undefined,
    };
    const outcomes: boolean[] = [];
    const consumer = exportPreparationConsumer(
      [contribution, contribution],
      NO_ROOMS,
      (onTime) => outcomes.push(onTime)
    );
    await ask(db, 'export', createId);
    await consumer.handler(
      { tx: db, clock: { now: () => ASKED + MINUTE }, createId, objectStore },
      { accountId: ACCOUNT }
    );
    const [row] = await db.query(sql<{
      export_status: string;
      export_detail: string | null;
    }>`
      SELECT export_status, export_detail FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}
    `);
    expect(row).toEqual({ export_status: 'ExportFailed', export_detail: null });
    expect(await objectStore.head(exportKey)).toBe(false);
    expect(outcomes).toEqual([false]);
  } finally {
    await db.disconnect();
  }
});
