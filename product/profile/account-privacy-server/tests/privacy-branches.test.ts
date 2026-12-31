import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { OutboxConsumerCtx } from '@platform/outbox-shared/types';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type {
  RunResult,
  SqlClient,
  SqlTx,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  expireReadyExport,
  queueLegacyExportCleanup,
} from '@product/account-privacy-server/export-cleanup';
import {
  exportPreparationConsumer,
  registerPrivacyConsumers,
} from '@product/account-privacy-server/privacy-consumers';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { AUTH_TABLES } from '@product/auth-shared/tables';

const ASKED = Date.parse('2026-10-01T00:00:00.000Z');
const ACCOUNT = 'alice';
const OLD = new Date(ASKED - 30 * 86_400_000).toISOString();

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

function contribution(
  overrides: Partial<AccountPrivacyContribution> = {}
): AccountPrivacyContribution {
  return {
    name: 'notes',
    snapshot: async () => ({}),
    tables: ['notes'],
    withdrawalStatus: 'immediate',
    withdraw: async () => undefined,
    erase: async () => undefined,
    ...overrides,
  };
}

async function openDb(): Promise<SqlClientImplBunSqlite> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...ACCOUNT_PRIVACY_TABLES, ...AUTH_TABLES])
  );
  await reconcileOutbox(db);
  return db;
}

function ctxFor(
  db: SqlClientImplBunSqlite,
  overrides: Partial<OutboxConsumerCtx> = {}
): OutboxConsumerCtx {
  let ids = 0;
  return {
    tx: db,
    clock: { now: () => ASKED },
    createId: () => `id-${++ids}`,
    objectStore: new ObjectStoreImplInMemory(),
    ...overrides,
  };
}

function wrappingTx(
  db: SqlClientImplBunSqlite,
  intercept: (query: {
    readonly values: readonly unknown[];
  }) => Promise<RunResult> | RunResult | undefined
): SqlTx {
  return {
    query: db.query.bind(db),
    run: async (query) => intercept(query) ?? db.run(query),
  } satisfies SqlTx;
}

async function seedPreparing(
  db: SqlClientImplBunSqlite,
  requestedAt: string | null
): Promise<void> {
  await db.run(sql`
    INSERT INTO profile_account_privacy (id, owner_id, export_status, requested_at)
    VALUES (${ACCOUNT}, ${ACCOUNT}, ${'Preparing'}, ${requestedAt})
  `);
}

test('a preparation with no request time is rejected', async () => {
  const db = await openDb();
  try {
    await seedPreparing(db, null);
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(registry, [contribution()], NO_ROOMS);
    const handler = registry.get('profile-prepare-export')?.handler;
    expect(handler).toBeDefined();
    await expect(handler?.(ctxFor(db), { accountId: ACCOUNT })).rejects.toThrow(
      'Missing personal export request time'
    );
  } finally {
    await db.disconnect();
  }
});

test('duplicate personal data categories are rejected', async () => {
  const db = await openDb();
  try {
    await seedPreparing(db, new Date(ASKED).toISOString());
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(
      registry,
      [contribution(), contribution()],
      NO_ROOMS
    );
    const handler = registry.get('profile-prepare-export')?.handler;
    await handler?.(ctxFor(db), { accountId: ACCOUNT });
    const rows = await db.query<{ export_status: string }>(
      sql`SELECT export_status FROM profile_account_privacy WHERE owner_id = ${ACCOUNT}`
    );
    expect(rows[0]?.export_status).toBe('ExportFailed');
  } finally {
    await db.disconnect();
  }
});

test('a claim lost before marking Ready stops the upload quietly', async () => {
  const db = await openDb();
  try {
    await seedPreparing(db, new Date(ASKED).toISOString());
    const tx = wrappingTx(db, (query) =>
      query.values.includes('Ready')
        ? { changes: 0, lastInsertRowid: 0 }
        : undefined
    );
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(registry, [contribution()], NO_ROOMS);
    const handler = registry.get('profile-prepare-export')?.handler;
    await expect(
      handler?.(ctxFor(db, { tx }), { accountId: ACCOUNT })
    ).resolves.toEqual({ notifyUserIds: [ACCOUNT] });
  } finally {
    await db.disconnect();
  }
});

test('a failed upload with no claim left to mark leaves the row alone', async () => {
  const db = await openDb();
  try {
    await seedPreparing(db, new Date(ASKED).toISOString());
    const tx = wrappingTx(db, (query) =>
      query.values.includes('ExportFailed')
        ? { changes: 0, lastInsertRowid: 0 }
        : undefined
    );
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(
      registry,
      [
        contribution({
          snapshot: async () => {
            throw new Error('snapshot offline');
          },
        }),
      ],
      NO_ROOMS
    );
    const handler = registry.get('profile-prepare-export')?.handler;
    await expect(
      handler?.(ctxFor(db, { tx }), { accountId: ACCOUNT })
    ).resolves.toEqual({ notifyUserIds: [ACCOUNT] });
  } finally {
    await db.disconnect();
  }
});

for (const result of ['succeeds', 'fails'] as const) {
  test(`a stale snapshot that ${result} leaves the winning export intact`, async () => {
    const db = await openDb();
    const objectStore = new ObjectStoreImplInMemory();
    try {
      await seedPreparing(db, new Date(ASKED).toISOString());
      const key = `privacy/exports/${ACCOUNT}.json`;
      const winningDetail = JSON.stringify({ notes: 'newer copy' });
      const tx: SqlTx = {
        query: db.query.bind(db),
        run: async (statement) => {
          if (
            statement.values.includes('Ready') ||
            statement.values.includes('ExportFailed')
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
          return db.run(statement);
        },
      };
      const outcomes: boolean[] = [];
      const worker = exportPreparationConsumer(
        [
          contribution({
            snapshot: async () => {
              if (result === 'fails') throw new Error('snapshot offline');
              return { notes: 'older copy' };
            },
          }),
        ],
        NO_ROOMS,
        (onTime) => outcomes.push(onTime)
      );
      await worker.handler(ctxFor(db, { tx, objectStore }), {
        accountId: ACCOUNT,
      });
      expect(outcomes).toEqual([]);
      expect(
        await db.query(sql<{ id: string }>`SELECT id FROM outbox_events`)
      ).toEqual([]);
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

test('immediate withdrawals complete and export deletion precedes them', async () => {
  const db = await openDb();
  try {
    await seedPreparing(db, new Date(ASKED).toISOString());
    const store = new ObjectStoreImplInMemory();
    await store.put(
      `privacy/exports/${ACCOUNT}.json`,
      new Uint8Array(),
      'application/json'
    );
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(registry, [contribution()], NO_ROOMS);
    const handler = registry.get('profile-withdraw-account')?.handler;
    const result = await handler?.(ctxFor(db, { objectStore: store }), {
      accountId: ACCOUNT,
    });
    expect(result).toEqual({ notifyUserIds: [ACCOUNT] });
    expect(await store.get(`privacy/exports/${ACCOUNT}.json`)).toBeNull();
  } finally {
    await db.disconnect();
  }
});

test('an invalid failed export count is rejected', async () => {
  const fake: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => {
      throw new Error('the count check throws first');
    },
    transaction: async (fn) => fn(fake),
    prepare: () => {
      throw new Error('the count check throws first');
    },
  };
  await expect(
    queueLegacyExportCleanup(fake, {
      now: () => new Date(ASKED),
      createId: () => 'id-1',
    })
  ).rejects.toThrow('Invalid failed export count');
});

test('cleanup is blocked while the expiry consumer is not subscribed', async () => {
  const db = await openDb();
  try {
    await db.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status, requested_at)
      VALUES (${ACCOUNT}, ${ACCOUNT}, ${'ExportFailed'}, ${new Date(ASKED).toISOString()})
    `);
    expect(
      await queueLegacyExportCleanup(db, {
        now: () => new Date(ASKED),
        createId: () => 'id-1',
      })
    ).toBe(false);
  } finally {
    await db.disconnect();
  }
});

test('expiring a Ready export whose row moved on leaves it alone', async () => {
  const db = await openDb();
  try {
    await db.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status, ready_at)
      VALUES (${ACCOUNT}, ${ACCOUNT}, ${'Ready'}, ${OLD})
    `);
    const tx = wrappingTx(db, (query) =>
      query.values.includes('Expired')
        ? { changes: 0, lastInsertRowid: 0 }
        : undefined
    );
    await expect(
      expireReadyExport(ctxFor(db, { tx }), ACCOUNT)
    ).resolves.toBeUndefined();
  } finally {
    await db.disconnect();
  }
});

test('expiring a stale Ready export deletes the object and notifies', async () => {
  const db = await openDb();
  try {
    await db.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status, ready_at)
      VALUES (${ACCOUNT}, ${ACCOUNT}, ${'Ready'}, ${OLD})
    `);
    const store = new ObjectStoreImplInMemory();
    await store.put(
      `privacy/exports/${ACCOUNT}.json`,
      new Uint8Array(),
      'application/json'
    );
    const result = await expireReadyExport(
      ctxFor(db, { objectStore: store }),
      ACCOUNT
    );
    expect(result).toEqual({ notifyUserIds: [ACCOUNT] });
    expect(await store.get(`privacy/exports/${ACCOUNT}.json`)).toBeNull();
  } finally {
    await db.disconnect();
  }
});
