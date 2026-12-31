import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const ALICE_AUTH = {
  actorId: 'alice',
  deviceId: 'dev-alice',
  accountId: 'acc-alice',
  isAnon: false,
} as const;

const START_MS = Date.parse('2026-12-24T05:00:00.000Z');

async function openItemsDb() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(sql`
    CREATE TABLE items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT,
      deleted_at TEXT
    )
  `);
  return db;
}

function stubRooms(): RoomServicePort {
  return {
    read: async () => ({}),
    hasAuthority: async () => false,
    send: async () => ({ ok: true, state: {} }),
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
}

function postMutation(
  app: ReturnType<typeof createSyncApp>,
  name: string,
  args: Record<string, unknown>
) {
  return app.request('/mutations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id: `mut-${name}-${String(args['id'] ?? '0')}`,
          name,
          args: JSON.stringify(args),
          clientId: 'client-1',
          seq: 1,
          createdAt: '2026-12-24T05:00:00.000Z',
          originTraceparent: null,
        },
      ],
    }),
  });
}

function trackTransactions(rawDb: SqlClient) {
  let inTransaction = false;
  let txCount = 0;
  const events: string[] = [];
  const db: SqlClient = attachRequestReadScope({
    connect: () => rawDb.connect(),
    disconnect: () => rawDb.disconnect(),
    prepare: (q) => rawDb.prepare(q),
    query: (q) => rawDb.query(q),
    run: (q) => rawDb.run(q),
    transaction: (fn, mode) =>
      rawDb.transaction(async (tx) => {
        txCount += 1;
        inTransaction = true;
        events.push('tx:begin');
        try {
          return await fn(tx);
        } finally {
          events.push('tx:end');
          inTransaction = false;
        }
      }, mode),
  });
  return {
    db,
    events,
    isInTransaction: () => inTransaction,
    txCount: () => txCount,
  };
}

function sequentialIds() {
  let seq = 0;
  return () => `id-${String(++seq)}`;
}

test('POST /mutations runs Mutation.prepare outside db.transaction with readOnly auth and passes prepared value to run', async () => {
  const rawDb = await openItemsDb();
  const tracker = trackTransactions(rawDb);
  const resolveAuthModes: (boolean | undefined)[] = [];
  let receivedPrepared: unknown;
  const saveItem = defineMutation({
    name: 'savePreparedItem',
    args: z.object({ id: z.string(), title: z.string() }),
    prepareRequiresRooms: true,
    async prepare(ctx, args) {
      tracker.events.push(`prepare:inTx=${String(tracker.isInTransaction())}`);
      expect(tracker.isInTransaction()).toBe(false);
      await ctx.tx.query(
        sql<{ id: string }>`SELECT id FROM items WHERE id = ${args.id}`
      );
      return { token: `prepared:${args.title}` };
    },
    async run(ctx, args) {
      tracker.events.push(`run:inTx=${String(tracker.isInTransaction())}`);
      expect(tracker.isInTransaction()).toBe(true);
      receivedPrepared = ctx.prepared;
      await ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
      );
    },
  });
  const app = createSyncApp({
    resolveAuth: async (_req, _sql, _names, options) => {
      resolveAuthModes.push(options?.readOnly);
      return ALICE_AUTH;
    },
    getSql: () => tracker.db,
    queries: queryRegistry([]),
    mutations: mutationRegistry([saveItem]),
    rooms: stubRooms(),
    now: () => START_MS,
    createId: sequentialIds(),
  });

  try {
    const res = await postMutation(app, 'savePreparedItem', {
      id: 'item-1',
      title: 'hello',
    });
    expect(res.status).toBe(200);
    expect(tracker.events).toEqual([
      'prepare:inTx=false',
      'tx:begin',
      'run:inTx=true',
      'tx:end',
    ]);
    expect(resolveAuthModes).toEqual([true, undefined]);
    expect(receivedPrepared).toEqual({ token: 'prepared:hello' });
  } finally {
    await rawDb.disconnect();
  }
});

test('POST /mutations skips prepare when prepareRequiresRooms is true and rooms is absent, and returns 401 on prepare auth failure without opening a tx', async () => {
  const rawDb = await openItemsDb();
  const tracker = trackTransactions(rawDb);
  let prepareCalls = 0;
  const saveItem = defineMutation({
    name: 'savePreparedItem',
    args: z.object({ id: z.string(), title: z.string() }),
    prepareRequiresRooms: true,
    async prepare() {
      prepareCalls += 1;
      return { ok: true };
    },
    async run(ctx, args) {
      await ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
      );
    },
  });
  const createId = sequentialIds();
  const noRoomsApp = createSyncApp({
    resolveAuth: async () => ALICE_AUTH,
    getSql: () => tracker.db,
    queries: queryRegistry([]),
    mutations: mutationRegistry([saveItem]),
    now: () => START_MS,
    createId,
  });
  const unauthApp = createSyncApp({
    resolveAuth: async () => ({
      error: 'auth' as const,
      reason: 'expired' as const,
      message: 'Session expired.',
    }),
    getSql: () => tracker.db,
    queries: queryRegistry([]),
    mutations: mutationRegistry([saveItem]),
    rooms: stubRooms(),
    now: () => START_MS,
    createId,
  });

  try {
    const okRes = await postMutation(noRoomsApp, 'savePreparedItem', {
      id: 'item-2',
      title: 'no-rooms',
    });
    expect(okRes.status).toBe(200);
    expect(prepareCalls).toBe(0);
    expect(tracker.txCount()).toBe(1);

    const authRes = await postMutation(unauthApp, 'savePreparedItem', {
      id: 'item-3',
      title: 'denied',
    });
    expect(authRes.status).toBe(401);
    expect(tracker.txCount()).toBe(1);
  } finally {
    await rawDb.disconnect();
  }
});

test('a refusal while preparing is left to the save, which answers it now and when the save arrives again', async () => {
  const rawDb = await openItemsDb();
  const refuses = async (): Promise<never> => {
    throw new MutationError('TAKEN', 'Somebody else has this item.');
  };
  const takeItem = defineMutation({
    name: 'takeItem',
    args: z.object({ id: z.string() }),
    prepare: refuses,
    run: refuses,
  });
  const app = createSyncApp({
    resolveAuth: async () => ALICE_AUTH,
    getSql: () => attachRequestReadScope(rawDb),
    queries: queryRegistry([]),
    mutations: mutationRegistry([takeItem]),
    now: () => START_MS,
    createId: sequentialIds(),
  });

  try {
    for (const _arrival of ['first', 'again']) {
      const answer = await postMutation(app, 'takeItem', { id: 'item-4' });
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({
        verdicts: [{ status: 'rejected', code: 'TAKEN' }],
      });
    }
  } finally {
    await rawDb.disconnect();
  }
});
