import { expect, test } from 'bun:test';
import { registerPrivacyConsumers } from '@libs/account-privacy-server-ts/privacy-consumers';
import {
  eraseAccount,
  prepareExport,
} from '@libs/account-privacy-shared-ts/messages';
import {
  ERASE_AHEAD_OF_DEADLINE_MS,
  ERASE_WITHIN_MS,
  EXPORT_READY_WITHIN_MS,
  schedulePrivacyRequestDue,
} from '@libs/account-privacy-shared-ts/privacy-deadlines';
import { ACCOUNT_PRIVACY_TABLES } from '@libs/account-privacy-shared-ts/tables';
import type { AccountPrivacyContribution } from '@libs/sub-shared-ts/account-privacy';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

const ASKED = Date.parse('2026-10-01T00:00:00.000Z');
const MINUTE = 60_000;
const ACCOUNT = 'alice';

const roomsNotUsed = (): Promise<never> =>
  Promise.reject(new Error('these tests never reach a room'));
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
    const erase: AccountPrivacyContribution['erase'] = () => {
      if (scenario.erasing === 'fails') {
        return Promise.reject(new Error('storage offline'));
      }
      return Promise.resolve();
    };
    const contribution: AccountPrivacyContribution = {
      name: 'notes',
      snapshot: () => Promise.resolve({}),
      withdraw: () => Promise.resolve(undefined),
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
    withdraw: () => Promise.resolve(undefined),
    erase: () => Promise.resolve(undefined),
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
    message: (
      await import('@libs/account-privacy-shared-ts/messages')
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
