// @io-wall-ok timers
import { afterEach, describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createInMemoryNetworkStatePort } from '@platform/device-shared/network-state';
import { createFaultInjectingSqlClient } from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { STORAGE_FAULTS } from '@platform/sql-client-shared/storage-faults';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { noStorageError } from '@platform/sql-client-sqlite-web-client/no-storage-error';
import sql from '@platform/sql-shared/sql';
import { createSyncEnginePool } from '@platform/sync-engine-client/sync-engine-pool';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type { CreateAppLocalSyncEngineArgs } from '@product/app-env-client/create-local-sync-engine';
import { createAppLocalSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import { MAX_OWNER_HANDOFFS } from '@product/app-env-client/initialize-with-owner-handoff';
import { composeSubs } from '@product/app-module-shared/compose';
import { signOutQueue } from '@product/app-root-client/app-auth-provider';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { STORAGE_FAULT_NAMES } from './storage-fault-names';

const PROBE_TABLE = defineTable({
  domain: 'probe',
  name: 'probe_items',
  columns: { label: 'text' },
});

const app = composeSubs([
  {
    name: 'probe',
    tables: [PROBE_TABLE],
    topicMap: {},
    queries: [],
    mutations: () => Promise.resolve([]),
  },
]);

const READ_TABLES = sql<{ name: string }>`
  SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name
`;
const READ_ITEMS = sql<{ id: string; label: string }>`
  SELECT id, label FROM probe_items WHERE deleted_at IS NULL
`;

const opened: SqlClient[] = [];
const engines: SyncEngine[] = [];

afterEach(async () => {
  for (const engine of engines.splice(0).reverse()) await engine.disconnect();
  for (const client of opened.splice(0).reverse()) await client.disconnect();
});

async function openEmulates(): Promise<SqlClientImplEmulatesSqlite> {
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  opened.push(client);
  return client;
}

const NO_RESPONSES = (): Promise<Response> =>
  Promise.resolve(
    new Response(JSON.stringify({ responses: [] }), {
      headers: { 'content-type': 'application/json' },
    })
  );

type World = {
  readonly clock: ReturnType<typeof createHarnessClock>;
  readonly args: CreateAppLocalSyncEngineArgs;
};

function world(
  openSqlClient: CreateAppLocalSyncEngineArgs['openSqlClient'],
  overrides: Partial<CreateAppLocalSyncEngineArgs> = {}
): World {
  const clock = createHarnessClock();
  let ids = 0;
  return {
    clock,
    args: {
      loadApp: () => Promise.resolve(app),
      config: { getApiUrl: () => 'http://localhost' },
      fetchFn: NO_RESPONSES,
      userId: 'alice',
      databaseName: 'user_alice',
      getFreshAuthToken: () => Promise.resolve(null),
      auth: {
        getAccountId: () => 'alice',
        getDeviceId: () => 'device-1',
        getSessionToken: () => null,
      },
      clock: clock.clock,
      timers: clock.timers,
      createId: () => `id-${++ids}`,
      random: () => 0.5,
      network: createInMemoryNetworkStatePort(),
      moderation: shippedModerationRules(),
      mutationRegistry: {},
      openSqlClient,
      createPubSub: () => null,
      ...overrides,
    },
  };
}

async function boot(w: World): Promise<SyncEngine> {
  const engine = await createAppLocalSyncEngine(w.args);
  engines.push(engine);
  await engine.connect();
  return engine;
}

async function bootWhileOwnersLeave(w: World): Promise<SyncEngine> {
  const outcome = Promise.allSettled([boot(w)]);
  let isOver = false;
  void outcome.then(() => {
    isOver = true;
  });
  for (let turn = 0; turn < 400 && !isOver; turn += 1) {
    await Bun.sleep(0);
    w.clock.clock.advance(100);
  }
  const [started] = await outcome;
  if (started.status === 'rejected') throw started.reason;
  return started.value;
}

async function expectUsable(engine: SyncEngine): Promise<void> {
  const tables = (await engine.db.query(READ_TABLES)).map((row) => row.name);
  expect(tables).toContain('probe_items');
  expect(tables).toContain('sync_engine_mutations');
  await engine.db.run(
    sql`INSERT INTO probe_items (id, label, deleted_at) VALUES (${'new'}, ${'kept'}, NULL)`
  );
  expect(await engine.db.query(READ_ITEMS)).toEqual([
    { id: 'new', label: 'kept' },
  ]);
}

async function seedItem(client: SqlClient): Promise<void> {
  await client.run(
    sql`INSERT INTO probe_items (id, label, deleted_at) VALUES (${'old'}, ${'cached'}, NULL)`
  );
}

async function settles(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) {
    if (done()) return;
    await Bun.sleep(0);
  }
  expect(done()).toBe(true);
}

async function seedExtra(client: SqlClient): Promise<void> {
  await client.run(
    sql`INSERT INTO probe_items (id, label, deleted_at) VALUES (${'more'}, ${'also cached'}, NULL)`
  );
}

// regression: injected-sql-accelerates-query-reconciliation
test('an injected database keeps the production query refresh cadence', async () => {
  let requests = 0;
  const w = world(openEmulates, {
    loadApp: () => Promise.resolve({ ...app, sessionQueries: ['probe'] }),
    fetchFn: () => {
      requests++;
      return Promise.resolve(
        Response.json({ responses: [{ status: 'not_modified' }] })
      );
    },
  });
  const engine = await boot(w);
  w.clock.clock.advance(0);
  await engine.waitForFirstSync();
  const initial = requests;
  for (let tick = 0; tick < 59; tick++) {
    w.clock.clock.advance(500);
    for (let turn = 0; turn < 100; turn++) await Promise.resolve();
  }
  expect(requests).toBe(initial);
  w.clock.clock.advance(500);
  await settles(() => requests > initial);
  expect(requests).toBe(initial + 1);
});

describe('an unavailable durable database', () => {
  test('reports an open failure without starting on empty storage', async () => {
    await expect(
      boot(world(() => Promise.reject(new Error('no worker could start'))))
    ).rejects.toThrow('no worker could start');
  });

  test.each(STORAGE_FAULT_NAMES)(
    'reports a failed database call without discarding the saved rows (%s)',
    async (name) => {
      const db = await openEmulates();
      const faulty = createFaultInjectingSqlClient(db);
      const engine = await boot(world(() => Promise.resolve(faulty.client)));
      await seedItem(engine.db);
      faulty.breakWith(STORAGE_FAULTS[name]);
      await expect(engine.db.query(READ_ITEMS)).rejects.toThrow();
      expect(await db.query(READ_ITEMS)).toEqual([
        { id: 'old', label: 'cached' },
      ]);
    }
  );
});

// regression: unusable-device-data-blocks-opening
describe('device data that can no longer be read', () => {
  test.each(['corrupt', 'notADatabase'] as const)(
    'opens on a disposable database when every call fails (%s)',
    async (name) => {
      const faulty = createFaultInjectingSqlClient(await openEmulates());
      faulty.breakWith(STORAGE_FAULTS[name]);
      const engine = await boot(world(() => Promise.resolve(faulty.client)));
      await expectUsable(engine);
      expect(faulty.disconnects()).toBe(1);
    }
  );

  test('opens on a disposable database when opening it fails', async () => {
    const engine = await boot(
      world(() => Promise.reject(STORAGE_FAULTS.corrupt()))
    );
    await expectUsable(engine);
  });
});

// regression: private-window-cannot-open-the-app
describe('a browser that keeps no files, such as a private window', () => {
  const openInPrivateWindow = () =>
    boot(world(() => Promise.reject(noStorageError())));

  test('opens the app on a disposable database', async () => {
    const engine = await openInPrivateWindow();
    await expectUsable(engine);
    expect(engine).toHaveProperty('temporaryStorage', true);
    const durable = await boot(world(openEmulates));
    expect(durable).not.toHaveProperty('temporaryStorage', true);
  });

  test('has nothing left to delete when the sign-in is withdrawn', async () => {
    const engine = await openInPrivateWindow();
    await engine.clearLocalData({ reason: 'revoked' });
    expect(engine.status.getSnapshot().connection).toBe('disconnected');
  });
});

// regression: sqlite-boot-waits-for-app-before-opening
test('starts opening saved data while application code is still loading', async () => {
  const loading = Promise.withResolvers<typeof app>();
  const opening = Promise.withResolvers<void>();
  const w = world(
    async () => {
      opening.resolve();
      return openEmulates();
    },
    { loadApp: () => loading.promise }
  );
  const booting = boot(w);
  await opening.promise;
  loading.resolve(app);
  await expectUsable(await booting);
});

test('a new engine exposes saved rows before any network response', async () => {
  const db = await openEmulates();
  const first = await boot(world(() => Promise.resolve(db)));
  await seedItem(first.db);
  await first.disconnect();
  const w = world(() => Promise.resolve(db), {
    fetchFn: () => Promise.reject(new Error('offline')),
  });
  const next = await createAppLocalSyncEngine(w.args);
  engines.push(next);
  expect(await next.db.query(READ_ITEMS)).toEqual([
    { id: 'old', label: 'cached' },
  ]);
});

const signedIn = {
  userId: () => 'alice',
  deviceId: () => 'device-1',
  sessionToken: () => 'session',
};

const READ_EDITS = sql<{ id: string }>`
  SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL
`;

async function queueEdit(db: SqlClient) {
  await db.run(sql`INSERT INTO sync_engine_mutations (id, name, args, client_id, seq, created_at)
    VALUES ('mine', 'edit', '{}', 'device-1', 1, '2026-11-01T08:59:59Z'),
           ('theirs', 'edit', '{}', 'device-2', 1, '2026-11-01T08:59:59Z')`);
}

async function engineWithQueuedEdit() {
  const engine = await createAppLocalSyncEngine(world(openEmulates).args);
  engines.push(engine);
  await queueEdit(engine.db);
  return engine;
}

function reopeningDatabase(sessionToken = signedIn.sessionToken) {
  const next = Promise.withResolvers<SyncEngine>();
  const open = () => next.promise;
  const identity = { ...signedIn, sessionToken };
  const queue = signOutQueue(identity, () => null, open);
  return { queue, resume: next.resolve };
}

test('a confirmed discard and its retry preserve a later change on the same device', async () => {
  const engine = await engineWithQueuedEdit();
  const queue = signOutQueue(
    signedIn,
    () => engine,
    async () => engine
  );
  const discard = await queue.reviewUnshared('alice');
  await engine.db.run(sql`INSERT INTO sync_engine_mutations (id, name, args, client_id, seq, created_at)
    VALUES ('later', 'edit', '{}', 'device-1', 2, '2026-11-01T09:00:00Z')`);
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(
      discard('alice', new AbortController().signal)
    ).rejects.toThrow(/remain/);
    const rows = await engine.db.query(READ_EDITS);
    expect(rows.map((row) => row.id).sort()).toEqual(['later', 'theirs']);
  }
  const next = await queue.reviewUnshared('alice');
  await next('alice', new AbortController().signal);
  expect(await engine.db.query(READ_EDITS)).toEqual([{ id: 'theirs' }]);
});

test('a queued edit updated in place since review is a new change', async () => {
  const engine = await engineWithQueuedEdit();
  const queue = signOutQueue(
    signedIn,
    () => engine,
    async () => engine
  );
  const discard = await queue.reviewUnshared('alice');
  await engine.db.run(
    sql`UPDATE sync_engine_mutations SET args = '{"value":"later"}' WHERE id = 'mine'`
  );
  await expect(discard('alice', new AbortController().signal)).rejects.toThrow(
    /remain/
  );
  expect(await engine.pendingMutationCount()).toBe(1);
});

test('discard reopens the released account database and withdraws only this device’s edits', async () => {
  const pool = createSyncEnginePool();
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const open = (userId: string, storage: SqlClient) =>
    pool.getOrCreate(`user_${userId}`, () =>
      createAppLocalSyncEngine(world(async () => storage).args)
    );
  try {
    const first = await open('alice', db);
    await queueEdit(first.db);
    const next = await openEmulates();
    const queue = signOutQueue(
      signedIn,
      (id) => pool.peekReady(`user_${id}`),
      (id) => open(id, next)
    );
    expect(await queue.countUnshared('alice')).toBe(1);
    next.importDatabaseBytes(db.exportDatabaseBytes());
    await pool.releaseAll();
    expect(pool.peekReady('user_alice')).toBeNull();
    await queue.forgetUnshared('alice');
    expect(await queue.countUnshared('alice')).toBe(0);
    expect(await next.query(READ_EDITS)).toEqual([{ id: 'theirs' }]);
  } finally {
    await pool.releaseAll();
  }
});

test('a clear that completes with an unchanged queue cannot confirm discard', async () => {
  const engine = await engineWithQueuedEdit();
  const closing = { ...engine, clearLocalData: async () => undefined };
  const open = async () => engine;
  const queue = signOutQueue(signedIn, () => closing, open);
  await expect(queue.forgetUnshared('alice')).rejects.toThrow(
    /unsent changes remain/i
  );
  expect(await engine.pendingMutationCount()).toBe(1);
});

test('a session change while reopening the database cancels the old withdrawal', async () => {
  const engine = await engineWithQueuedEdit();
  let session = 'first';
  const { queue, resume } = reopeningDatabase(() => session);
  const discard = queue.forgetUnshared('alice');
  session = 'replacement';
  resume(engine);
  await expect(discard).rejects.toThrow(/sign-in changed/i);
  expect(await engine.pendingMutationCount()).toBe(1);
});

test('a timed-out attempt cannot start a discard when its database finally opens', async () => {
  const engine = await engineWithQueuedEdit();
  const { queue, resume } = reopeningDatabase();
  const cancellation = new AbortController();
  const discard = queue.forgetUnshared('alice', cancellation.signal);
  cancellation.abort();
  resume(engine);
  await expect(discard).rejects.toMatchObject({ name: 'AbortError' });
  expect(await engine.pendingMutationCount()).toBe(1);
});

test('a disposable fallback cannot stand in for the lost database on a retry', async () => {
  const engine = await boot(world(() => Promise.reject(noStorageError())));
  const open = async () => engine;
  let ready: SyncEngine | null = null;
  const queue = signOutQueue(signedIn, () => ready, open);
  await expect(queue.countUnshared('alice')).rejects.toThrow(/unavailable/);
  ready = engine;
  await expect(queue.forgetUnshared('alice')).rejects.toThrow(/unavailable/);
  const privateSession = signOutQueue(signedIn, () => engine, open);
  expect(await privateSession.countUnshared('alice')).toBe(0);
});

describe('a database that works', () => {
  test('keeps its cache and never fails over', async () => {
    const faulty = createFaultInjectingSqlClient(await openEmulates());
    const engine = await boot(world(() => Promise.resolve(faulty.client)));
    await seedItem(engine.db);
    expect(await engine.db.query(READ_ITEMS)).toHaveLength(1);
    await seedExtra(engine.db);
    expect(await engine.db.query(READ_ITEMS)).toHaveLength(2);
    expect(faulty.disconnects()).toBe(0);
  });

  test('a statement the database refuses is reported and the cache stays', async () => {
    const faulty = createFaultInjectingSqlClient(await openEmulates());
    const engine = await boot(world(() => Promise.resolve(faulty.client)));
    await seedItem(engine.db);
    await expect(
      engine.db.run(
        sql`INSERT INTO probe_items (id, label, deleted_at) VALUES (${'old'}, ${'twice'}, NULL)`
      )
    ).rejects.toThrow(/UNIQUE|constraint/i);
    expect(await engine.db.query(READ_ITEMS)).toHaveLength(1);
    expect(faulty.disconnects()).toBe(0);
  });
});

test('releases the database when application loading fails', async () => {
  const faulty = createFaultInjectingSqlClient(await openEmulates());
  const w = world(() => Promise.resolve(faulty.client), {
    loadApp: () => Promise.reject(new Error('application unavailable')),
  });
  await expect(boot(w)).rejects.toThrow('application unavailable');
  expect(faulty.disconnects()).toBe(1);
});

// regression: replaced-cache-restarts-stopped-sync
test('switching accounts after losing the SQLite owner retires the previous engine', async () => {
  const pool = createSyncEnginePool();
  const db = await openEmulates();
  const owner = createFaultInjectingSqlClient(db);
  const alice = world(() => Promise.resolve(owner.client));
  const bob = world(openEmulates, {
    userId: 'bob',
    databaseName: 'user_bob',
    auth: { ...alice.args.auth, getAccountId: () => 'bob' },
  });
  try {
    const previous = await pool.getOrCreate('user_alice', () => boot(alice));
    await seedItem(previous.db);
    owner.breakWith(() => new Error('Database owner disconnected'));
    await expect(previous.db.query(READ_ITEMS)).rejects.toThrow(
      'Database owner disconnected'
    );

    const active = await pool.getOrCreate('user_bob', () => boot(bob));
    owner.notifyChanged();
    await expectUsable(active);
    expect(pool.peekReady('user_alice')).toBeNull();
    expect(previous.status.getSnapshot().connection).toBe('disconnected');
    expect(owner.disconnects()).toBe(1);
    await expect(db.query(READ_ITEMS)).rejects.toThrow(/database is closed/i);
  } finally {
    await pool.releaseAll();
  }
});

// regression: sqlite-owner-handoff-blocks-boot
// regression: starting-tab-hands-the-database-back
test.each(['direct', 'migration'] as const)(
  'owner loss during startup goes on with the saved data and keeps the connection (%s)',
  async (stage) => {
    const db = await openEmulates();
    const first = await boot(world(() => Promise.resolve(db)));
    await seedItem(first.db);
    await first.disconnect();
    const faulty = createFaultInjectingSqlClient({
      connect: () => db.connect(),
      disconnect: () => Promise.resolve(),
      query: (query) => db.query(query),
      run: (query) => db.run(query),
      prepare: (query) => db.prepare(query),
      transaction: (body) => db.transaction(body),
    });
    const loss = Object.assign(new Error('Database owner disconnected'), {
      name: 'LeaderLostError',
      code: 'E_LEADER_LOST',
    });
    faulty.failNextCallWith(
      stage === 'direct'
        ? loss
        : new Error('migrateLocalSchema failed', { cause: loss })
    );
    const next = await bootWhileOwnersLeave(
      world(() => Promise.resolve(faulty.client))
    );
    expect(await next.db.query(READ_ITEMS)).toEqual([
      { id: 'old', label: 'cached' },
    ]);
    expect(faulty.disconnects()).toBe(0);
  }
);

// regression: closing-other-tabs-crashes-the-new-one
test('a tab that starts while three others close one after another still shows the saved data', async () => {
  const db = await openEmulates();
  const first = await boot(world(() => Promise.resolve(db)));
  await seedItem(first.db);
  await first.disconnect();
  let closing = 3;
  const next = await bootWhileOwnersLeave(
    world(() =>
      Promise.resolve({
        connect: () => db.connect(),
        disconnect: () => Promise.resolve(),
        query: (query) => {
          if (closing === 0) return db.query(query);
          closing -= 1;
          return Promise.reject(
            Object.assign(new Error('Database owner disconnected'), {
              name: 'LeaderLostError',
              code: 'E_LEADER_LOST',
            })
          );
        },
        run: (query) => db.run(query),
        prepare: (query) => db.prepare(query),
        transaction: (body) => db.transaction(body),
      })
    )
  );
  expect(closing).toBe(0);
  expect(await next.db.query(READ_ITEMS)).toEqual([
    { id: 'old', label: 'cached' },
  ]);
});

// regression: sqlite-owner-handoff-blocks-boot
test('losing one owner after another without end reaches recovery without looping or resetting saved data', async () => {
  const db = await openEmulates();
  const first = await boot(world(() => Promise.resolve(db)));
  await seedItem(first.db);
  await first.disconnect();
  let failedReads = 0;
  const w = world(() =>
    Promise.resolve({
      connect: () => db.connect(),
      disconnect: () => Promise.resolve(),
      query: async () => {
        failedReads += 1;
        throw Object.assign(new Error('Database owner disconnected'), {
          name: 'LeaderLostError',
          code: 'E_LEADER_LOST',
        });
      },
      run: (query) => db.run(query),
      prepare: (query) => db.prepare(query),
      transaction: (body) => db.transaction(body),
    })
  );
  await expect(bootWhileOwnersLeave(w)).rejects.toThrow(
    'Database owner disconnected'
  );
  expect(failedReads).toBe(MAX_OWNER_HANDOFFS + 1);
  expect(await db.query(READ_ITEMS)).toEqual([{ id: 'old', label: 'cached' }]);
});
