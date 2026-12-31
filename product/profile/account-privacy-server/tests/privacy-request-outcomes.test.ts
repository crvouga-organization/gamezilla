import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { interceptSql } from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { queueLegacyExportCleanup } from '@product/account-privacy-server/export-cleanup';
import {
  exportPreparationConsumer,
  registerPrivacyConsumers,
} from '@product/account-privacy-server/privacy-consumers';
import {
  eraseAccount,
  prepareExport,
} from '@product/account-privacy-shared/messages';
import {
  ERASE_AHEAD_OF_DEADLINE_MS,
  ERASE_WITHIN_MS,
  EXPORT_READY_WITHIN_MS,
  schedulePrivacyRequestDue,
} from '@product/account-privacy-shared/privacy-deadlines';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';

const ASKED = Date.parse('2026-10-01T00:00:00.000Z');
const MINUTE = 60_000;
const ACCOUNT = 'alice';

const roomsNotUsed = async (): Promise<never> => {
  throw new Error('these tests never reach a room');
};
const NO_ROOMS: RoomServicePort = {
  read: roomsNotUsed,
  hasAuthority: roomsNotUsed,
  setAvailability: roomsNotUsed,
  send: roomsNotUsed,
  disconnect: roomsNotUsed,
  sendAndDisconnect: roomsNotUsed,
  eraseIdentity: roomsNotUsed,
};

type Scenario = {
  readonly request: 'deletion' | 'export';
  readonly rounds: readonly number[];
  readonly erasing?: 'works' | 'fails';
  readonly storage?: 'works' | 'missing';
  readonly preparation?: 'automatic' | 'on-demand';
};

async function judged(scenario: Scenario): Promise<boolean[]> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...ACCOUNT_PRIVACY_TABLES])
    );
    await reconcileOutbox(db);
    const outcomes: boolean[] = [];
    const erase: AccountPrivacyContribution['erase'] = async () => {
      if (scenario.erasing === 'fails') throw new Error('storage offline');
    };
    const contribution: AccountPrivacyContribution = {
      name: 'notes',
      snapshot: async () => ({}),
      tables: ['notes'],
      withdrawalStatus: 'immediate',
      withdraw: async () => undefined,
      erase,
    };
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(registry, [contribution], NO_ROOMS, {
      exportPreparation: scenario.preparation ?? 'automatic',
      judged: (onTime) => outcomes.push(onTime),
    });
    let ids = 0;
    const createId = () => `id-${++ids}`;
    await syncOutboxSubscriptions(db, {
      clock: { now: () => ASKED },
      registry,
    });
    await ask(db, scenario.request, createId);
    for (const at of scenario.rounds)
      await drainOutbox({
        db,
        clock: { now: () => at },
        createId,
        registry,
        ...(scenario.storage === 'missing'
          ? {}
          : { objectStore: new ObjectStoreImplInMemory() }),
      });
    return outcomes;
  } finally {
    await db.disconnect();
  }
}

async function ask(
  db: SqlClient,
  request: 'deletion' | 'export',
  createId: () => string
): Promise<void> {
  const asked = new Date(ASKED).toISOString();
  const ctx = { tx: db, env: { now: () => new Date(ASKED), createId } };
  const outbox = new Outbox(ctx);
  if (request === 'export') {
    await db.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status, requested_at)
      VALUES (${ACCOUNT}, ${ACCOUNT}, ${'Preparing'}, ${asked})
    `);
    await outbox.send({
      id: createId(),
      message: prepareExport({ accountId: ACCOUNT }),
      availableAt: new Date(ASKED + 1_000),
    });
    await schedulePrivacyRequestDue(ctx, {
      accountId: ACCOUNT,
      request: 'export',
      deadlineAtMs: ASKED + EXPORT_READY_WITHIN_MS,
    });
    return;
  }
  const eraseBy = ASKED + ERASE_WITHIN_MS;
  await db.run(sql`
    INSERT INTO profile_account_privacy (id, owner_id, deletion_at, erase_by, export_status, cancellation_status)
    VALUES (${ACCOUNT}, ${ACCOUNT}, ${asked}, ${new Date(eraseBy).toISOString()}, ${'Expired'}, ${'pending'})
  `);
  await outbox.send({
    id: createId(),
    message: eraseAccount({ accountId: ACCOUNT }),
    availableAt: new Date(eraseBy - ERASE_AHEAD_OF_DEADLINE_MS),
  });
  await schedulePrivacyRequestDue(ctx, {
    accountId: ACCOUNT,
    request: 'deletion',
    deadlineAtMs: eraseBy,
  });
}

const EXPORT_DUE = ASKED + EXPORT_READY_WITHIN_MS;
const ERASE_DUE = ASKED + ERASE_WITHIN_MS;

test('an export ready within 24 hours is kept, and counted once', async () => {
  expect(
    await judged({
      request: 'export',
      rounds: [ASKED + MINUTE, EXPORT_DUE + MINUTE],
    })
  ).toEqual([true]);
});

test('an export that fails before its deadline is counted as broken then, once', async () => {
  expect(
    await judged({
      request: 'export',
      storage: 'missing',
      rounds: [ASKED + MINUTE, EXPORT_DUE + MINUTE],
    })
  ).toEqual([false]);
});

test('an export first prepared after its deadline is broken, and counted once', async () => {
  expect(
    await judged({
      request: 'export',
      rounds: [EXPORT_DUE + MINUTE, EXPORT_DUE + 2 * MINUTE],
    })
  ).toEqual([false]);
});

test('an export still not ready at its deadline is broken, and judged no sooner', async () => {
  expect(
    await judged({
      request: 'export',
      preparation: 'on-demand',
      rounds: [EXPORT_DUE - MINUTE],
    })
  ).toEqual([]);
  expect(
    await judged({
      request: 'export',
      preparation: 'on-demand',
      rounds: [EXPORT_DUE + MINUTE, EXPORT_DUE + 2 * MINUTE],
    })
  ).toEqual([false]);
});

test('an export that fails after its deadline is broken, and counted once', async () => {
  expect(
    await judged({
      request: 'export',
      storage: 'missing',
      rounds: [EXPORT_DUE + MINUTE, EXPORT_DUE + 2 * MINUTE],
    })
  ).toEqual([false]);
});

test('an erasure a day ahead of its deadline is kept, and counted once', async () => {
  expect(
    await judged({
      request: 'deletion',
      rounds: [
        ERASE_DUE - ERASE_AHEAD_OF_DEADLINE_MS + MINUTE,
        ERASE_DUE + MINUTE,
      ],
    })
  ).toEqual([true]);
});

test('an erasure that only runs after its deadline is broken, once', async () => {
  expect(
    await judged({
      request: 'deletion',
      rounds: [ERASE_DUE + 5 * MINUTE, ERASE_DUE + 6 * MINUTE],
    })
  ).toEqual([false]);
});

test('an erasure that keeps failing is broken once its deadline passes', async () => {
  expect(
    await judged({
      request: 'deletion',
      erasing: 'fails',
      rounds: [
        ERASE_DUE - ERASE_AHEAD_OF_DEADLINE_MS + MINUTE,
        ERASE_DUE + MINUTE,
        ERASE_DUE + 2 * MINUTE,
      ],
    })
  ).toEqual([false]);
});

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
        await tx
          .run(sql`SELECT * FROM missing_privacy_table_for_savepoint_test`)
          .catch((e) => {
            throw e;
          });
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
  return { db, objectStore, createId, state, registry, contribution };
}

for (const result of ['succeeds', 'fails'] as const) {
  test(`a stale snapshot that ${result} leaves the winning export intact`, async () => {
    const { db, objectStore, createId, state, contribution } =
      await openExportTestHarness();
    try {
      await ask(db, 'export', createId);
      state.failSnapshot = result === 'fails';
      const key = `privacy/exports/${ACCOUNT}.json`;
      const winningDetail = JSON.stringify({ notes: 'newer copy' });
      const tx = interceptSql(db, async (statements, run) => {
        if (
          statements.some((s) =>
            s.sql.includes('UPDATE profile_account_privacy')
          )
        ) {
          await db.run(sql`
            UPDATE profile_account_privacy
            SET export_status = ${'Ready'}, export_detail = ${winningDetail}
            WHERE owner_id = ${ACCOUNT} AND export_status = ${'Preparing'}
          `);
          await objectStore.put(
            key,
            new TextEncoder().encode(winningDetail),
            'application/json'
          );
        }
        return run();
      });
      const outcomes: boolean[] = [];
      const worker = exportPreparationConsumer(
        [contribution],
        NO_ROOMS,
        (onTime) => outcomes.push(onTime)
      );
      await worker.handler(
        { tx, objectStore, createId, clock: { now: () => ASKED + MINUTE } },
        { accountId: ACCOUNT }
      );
      expect(outcomes).toEqual([]);
      expect(
        await db.query(sql<{ export_status: string; export_detail: string }>`
        SELECT export_status, export_detail FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}
      `)
      ).toEqual([{ export_status: 'Ready', export_detail: winningDetail }]);
      const file = await objectStore.get(key);
      expect(await new Response(file?.body).text()).toBe(winningDetail);
    } finally {
      await db.disconnect();
    }
  });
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
    message: (
      await import('@product/account-privacy-shared/messages')
    ).expireExport({ accountId: ACCOUNT }),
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

for (const failure of ['snapshot', 'upload'] as const) {
  test(
    'a failed replacement removes the old export after a failed ' + failure,
    async () => {
      const h = await readyExport();
      try {
        expect(await h.objectStore.get(exportKey)).not.toBeNull();
        const now = ASKED + 2 * MINUTE;
        await replaceExport(h, now);
        if (failure === 'snapshot') h.state.failSnapshot = true;
        else h.objectStore.armFault(new Error('Storage unavailable'));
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
    }
  );
}

test('an old expiry cannot remove a replacement before its own deadline', async () => {
  const h = await readyExport();
  try {
    await replaceExport(h, ASKED + 5 * DAY);
    await h.drain(ASKED + 5 * DAY + MINUTE);
    await h.drain(ASKED + 8 * DAY);
    expect(await h.objectStore.get(exportKey)).not.toBeNull();
    await h.drain(ASKED + 12 * DAY + MINUTE);
    expect(await h.objectStore.get(exportKey)).toBeNull();
  } finally {
    await h.db.disconnect();
  }
});

test('cleanup retries a failed object deletion without losing the failed replacement status', async () => {
  const h = await readyExport();
  const now = ASKED + 2 * MINUTE;
  try {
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
