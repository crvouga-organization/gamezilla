import { afterAll, describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { queryProjector } from '@platform/sql-client-shared/query-projection';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import {
  createMemorySqliteWorkerBackend,
  MEMORY_VFS_NAME,
} from '@platform/sql-client-sqlite-web-shared/memory-backend';
import type { Sqlite3Static } from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import type { SqliteWorkerRequest } from '@platform/sql-client-sqlite-web-shared/protocol';
import {
  createSqliteWorkerRpc,
  createSqliteWorkerSqlClient,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-client';
import type { SqliteWorkerBackend } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import {
  attachSqliteWorkerHost,
  createSqliteWorkerHost,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import type { SqliteWorkerHandle } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import { createSqliteWorkerSqlOwner } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import sql from '@platform/sql-shared/sql';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

const sqlite3Ready: Promise<Sqlite3Static> = sqlite3InitModule();

async function memoryBackend(): Promise<SqliteWorkerBackend> {
  return createMemorySqliteWorkerBackend(await sqlite3Ready);
}

function createFakeWorker(
  backend: SqliteWorkerBackend,
  onTerminate?: () => void,
  trace?: { requests: SqliteWorkerRequest[]; legacy: boolean }
): SqliteWorkerHandle {
  const channel = new MessageChannel();
  const host = createSqliteWorkerHost(backend);
  const detach = attachSqliteWorkerHost(channel.port2, {
    handle: async (request) => {
      trace?.requests.push(request);
      const response = await host.handle(request);
      if (trace?.legacy && request.op === 'open' && response.ok)
        return {
          ...response,
          result: { persistent: false, vfs: MEMORY_VFS_NAME },
        };
      return response;
    },
    dispose: () => host.dispose(),
  });
  const callerPort = channel.port1;
  callerPort.start();
  channel.port2.start();
  let onerror: ((event: ErrorEvent) => void) | null = null;
  return {
    postMessage: (message) => callerPort.postMessage(message),
    get onmessage() {
      return callerPort.onmessage;
    },
    set onmessage(handler) {
      callerPort.onmessage = handler;
    },
    get onerror() {
      return onerror;
    },
    set onerror(handler) {
      onerror = handler;
    },
    terminate: () => {
      detach();
      void host.dispose();
      callerPort.close();
      channel.port2.close();
      onTerminate?.();
    },
  };
}

async function rejectionOf(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error: unknown) {
    return error instanceof Error ? error : new Error(String(error));
  }
  throw new Error('expected promise to reject');
}

const allHandles: SqliteWorkerHandle[] = [];
afterAll(() => {
  for (const handle of allHandles) handle.terminate();
});

async function openBatchFixture(legacy = false) {
  const requests: SqliteWorkerRequest[] = [];
  const backend = await memoryBackend();
  const logger = createNoopLogger();
  const { timers } = createHarnessClock();
  const client = createWebSqlClient('batch', {
    timers,
    logger,
    wipeChannel: 'batch-wipe',
    forceLeaderElection: true,
    createOwner: ({ dbName }) =>
      createSqliteWorkerSqlOwner({
        dbName,
        timers,
        logger,
        spawnWorker: () =>
          createFakeWorker(backend, undefined, { requests, legacy }),
      }),
  });
  await client.run(
    sql`CREATE TABLE batch_rows (id INTEGER PRIMARY KEY, label TEXT)`
  );
  requests.length = 0;
  return { client, requests, [Symbol.asyncDispose]: () => client.disconnect() };
}

function insertRow(id: number) {
  return sql`INSERT INTO batch_rows (id, label) VALUES (${id}, ${"it's ? bound " + id})`;
}

test('a fresh schema sized transaction uses six bounded worker requests for 178 statements', async () => {
  await using db = await openBatchFixture();
  const statements = Array.from({ length: 178 }, (_, id) => insertRow(id));
  await db.client.transaction((tx) => runSqlStatements(tx, statements));
  expect(
    db.requests.map((request) =>
      request.op === 'runBatch'
        ? request.args.statements.length
        : request.op === 'run'
          ? request.args.sql
          : request.op
    )
  ).toEqual(['BEGIN', 32, 32, 32, 32, 32, 18, 'COMMIT']);
  const rows = await db.client.query(
    sql<{ label: string }>`SELECT label FROM batch_rows ORDER BY id`
  );
  expect(rows).toEqual(
    statements.map((_, id) => ({ label: "it's ? bound " + id }))
  );
});

test('the first batch error stops all later statements and rolls back earlier batches', async () => {
  await using db = await openBatchFixture();
  const statements = Array.from({ length: 75 }, (_, id) =>
    insertRow(id === 34 ? 0 : id)
  );
  const failure = await rejectionOf(
    db.client.transaction(async (tx) => {
      try {
        await runSqlStatements(tx, statements);
      } catch (error) {
        expect(
          await tx.query(
            sql<{ n: number }>`SELECT COUNT(*) AS n FROM batch_rows`
          )
        ).toEqual([{ n: 34 }]);
        throw error;
      }
    })
  );
  expect(failure.message).toMatch(/unique/i);
  expect(db.requests.map((request) => request.op)).toEqual([
    'run',
    'runBatch',
    'runBatch',
    'query',
    'run',
  ]);
  expect(
    await db.client.query(sql<{ id: number }>`SELECT id FROM batch_rows`)
  ).toEqual([]);
});

test('a worker without the batch capability receives the original ordered requests', async () => {
  await using db = await openBatchFixture(true);
  await db.client.transaction((tx) =>
    runSqlStatements(tx, [insertRow(1), insertRow(2)])
  );
  expect(db.requests.map((request) => request.op)).toEqual([
    'run',
    'run',
    'run',
    'run',
  ]);
  expect(
    await db.client.query(
      sql<{ id: number }>`SELECT id FROM batch_rows ORDER BY id`
    )
  ).toEqual([{ id: 1 }, { id: 2 }]);
});

describe('sqlite worker protocol (memory backend)', () => {
  test('open → run → query round-trips rows over the port', async () => {
    const handle = createFakeWorker(await memoryBackend());
    allHandles.push(handle);
    const rpc = createSqliteWorkerRpc(handle);
    const opened = await rpc.request('open', { dbName: 'user_test' });
    expect(opened).toEqual({
      persistent: false,
      vfs: MEMORY_VFS_NAME,
      supportsRunBatch: true,
    });

    const client = createSqliteWorkerSqlClient({
      rpc,
      onDisconnect: () => Promise.resolve(),
    });
    await client.run(sql`CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)`);
    const inserted = await client.run(
      sql`INSERT INTO t (name) VALUES (${'a'})`
    );
    expect(inserted).toEqual({ changes: 1, lastInsertRowid: 1 });
    const rows = await client.query<{ id: number; name: string }>(
      sql`SELECT id, name FROM t`
    );
    expect(rows).toEqual([{ id: 1, name: 'a' }]);
  });

  test('errors are rehydrated on the caller side', async () => {
    const handle = createFakeWorker(await memoryBackend());
    allHandles.push(handle);
    const rpc = createSqliteWorkerRpc(handle);
    const notOpen = await rejectionOf(
      rpc.request('query', { sql: 'SELECT 1', values: [] })
    );
    expect(notOpen.message).toMatch(/not open/);
    await rpc.request('open', { dbName: 'user_test' });
    const missing = await rejectionOf(
      rpc.request('query', { sql: 'SELECT * FROM missing', values: [] })
    );
    expect(missing.message).toMatch(/no such table/);
  });
});

describe('sqlite worker protocol transactions and statements', () => {
  test('transaction rolls back on failure and commits on success', async () => {
    const handle = createFakeWorker(await memoryBackend());
    allHandles.push(handle);
    const rpc = createSqliteWorkerRpc(handle);
    await rpc.request('open', { dbName: 'user_test' });
    const client = createSqliteWorkerSqlClient({
      rpc,
      onDisconnect: () => Promise.resolve(),
    });
    await client.run(sql`CREATE TABLE t (id INTEGER PRIMARY KEY)`);

    const failed = await rejectionOf(
      client.transaction(async (tx) => {
        await tx.run(sql`INSERT INTO t (id) VALUES (1)`);
        throw new Error('boom');
      })
    );
    expect(failed.message).toBe('boom');
    expect(await client.query(sql<{ id: number }>`SELECT id FROM t`)).toEqual(
      []
    );

    await client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO t (id) VALUES (2)`);
    });
    expect(await client.query(sql<{ id: number }>`SELECT id FROM t`)).toEqual([
      { id: 2 },
    ]);
  });

  test('prepared statements bind per-call params', async () => {
    const handle = createFakeWorker(await memoryBackend());
    allHandles.push(handle);
    const rpc = createSqliteWorkerRpc(handle);
    await rpc.request('open', { dbName: 'user_test' });
    const client = createSqliteWorkerSqlClient({
      rpc,
      onDisconnect: () => Promise.resolve(),
    });
    await client.run(sql`CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)`);
    const insert = client.prepare(
      sql<Record<string, unknown>>`INSERT INTO t (v) VALUES (${'unused'})`
    );
    await insert.run(['x']);
    await insert.run(['y']);
    const select = client.prepare<{ v: string }>(
      sql`SELECT v FROM t WHERE v = ${'unused'}`
    );
    expect(await select.query(['y'])).toEqual([{ v: 'y' }]);
  });
});

describe('sqlite worker protocol bytes and ordering', () => {
  test('export / import move a byte image across connections', async () => {
    const handle = createFakeWorker(await memoryBackend());
    allHandles.push(handle);
    const rpc = createSqliteWorkerRpc(handle);
    await rpc.request('open', { dbName: 'user_test' });
    const client = createSqliteWorkerSqlClient({
      rpc,
      onDisconnect: () => Promise.resolve(),
    });
    await client.run(sql`CREATE TABLE t (id INTEGER PRIMARY KEY)`);
    await client.run(sql`INSERT INTO t (id) VALUES (7)`);
    const image = await client.exportDatabaseBytesAsync();
    expect(image.byteLength).toBeGreaterThan(0);

    await client.run(sql`DELETE FROM t`);
    expect(await client.query(sql<{ id: number }>`SELECT id FROM t`)).toEqual(
      []
    );
    await client.importDatabaseBytesAsync(image);
    expect(await client.query(sql<{ id: number }>`SELECT id FROM t`)).toEqual([
      { id: 7 },
    ]);
  });

  test('requests are served strictly in order', async () => {
    const handle = createFakeWorker(await memoryBackend());
    allHandles.push(handle);
    const rpc = createSqliteWorkerRpc(handle);
    await rpc.request('open', { dbName: 'user_test' });
    const results = await Promise.all([
      rpc.request('run', { sql: 'CREATE TABLE t (id INTEGER)', values: [] }),
      rpc.request('run', { sql: 'INSERT INTO t VALUES (1)', values: [] }),
      rpc.request('query', { sql: 'SELECT id FROM t', values: [] }),
    ]);
    expect(results[2]).toEqual([{ id: 1 }]);
  });
});

function createTrackedSpawner(backend: SqliteWorkerBackend) {
  const events: string[] = [];
  const spawnWorker = (dbName: string): SqliteWorkerHandle => {
    events.push(`spawn:${dbName}`);
    const handle = createFakeWorker(backend, () => {
      events.push('terminate');
    });
    allHandles.push(handle);
    return handle;
  };
  return { events, spawnWorker };
}

function trackedOwner(backend: SqliteWorkerBackend) {
  const { events, spawnWorker } = createTrackedSpawner(backend);
  const owner = createSqliteWorkerSqlOwner({
    dbName: 'user_a',
    spawnWorker,
    timers: createHarnessClock().timers,
    logger: createNoopLogger(),
  });
  return { events, owner };
}

describe('createSqliteWorkerSqlOwner open and close', () => {
  test('open spawns one worker; close terminates it', async () => {
    const { events, owner } = trackedOwner(await memoryBackend());
    expect(owner.getOpenInfo()).toBeNull();

    const client = await owner.open();
    expect(owner.getOpenInfo()).toEqual({
      persistent: false,
      vfs: MEMORY_VFS_NAME,
      supportsRunBatch: true,
    });
    await client.run(sql`CREATE TABLE t (id INTEGER)`);
    expect(events).toEqual(['spawn:user_a']);

    await owner.close();
    expect(owner.getOpenInfo()).toBeNull();
    expect(events).toEqual(['spawn:user_a', 'terminate']);
    await owner.close();
    expect(events).toEqual(['spawn:user_a', 'terminate']);
  });

  test('client.disconnect closes the owner', async () => {
    const { events, owner } = trackedOwner(await memoryBackend());
    const client = await owner.open();
    await client.disconnect();
    expect(events).toEqual(['spawn:user_a', 'terminate']);
  });

  test('reopen replaces the live worker', async () => {
    const { events, owner } = trackedOwner(await memoryBackend());
    await owner.open();
    await owner.open();
    expect(events).toEqual(['spawn:user_a', 'terminate', 'spawn:user_a']);
    await owner.close();
  });
});

describe('createSqliteWorkerSqlOwner release', () => {
  // regression: sqlite-release-during-graceful-close-leaks-worker
  test('release terminates a worker whose graceful close is still pending', async () => {
    const { events, owner } = trackedOwner(await memoryBackend());
    await owner.open();
    const closing = owner.close();
    owner.release();
    owner.release();
    expect(events).toEqual(['spawn:user_a', 'terminate']);
    const reopening = owner.open();
    await closing;
    const reopened = await reopening;
    await reopened.run(sql`CREATE TABLE kept (id INTEGER)`);
    expect(events).toEqual(['spawn:user_a', 'terminate', 'spawn:user_a']);
    await owner.close();
    expect(events).toEqual([
      'spawn:user_a',
      'terminate',
      'spawn:user_a',
      'terminate',
    ]);
  });

  // regression: sqlite-open-spawns-after-page-release
  test('release during open preparation prevents a late worker from acquiring storage', async () => {
    const { events, owner } = trackedOwner(await memoryBackend());
    const opening = owner.open();
    const failed = rejectionOf(opening);
    void failed.catch(() => undefined);
    owner.release();
    await Promise.resolve();
    expect(events).toEqual([]);
    expect((await failed).message).toBe('SQLite owner released');
    const client = await owner.open();
    await client.run(sql`CREATE TABLE reopened (id INTEGER)`);
    await owner.close();
    expect(events).toEqual(['spawn:user_a', 'terminate']);
  });
});

describe('createSqliteWorkerSqlOwner superseded opens', () => {
  test('disconnecting an older client cannot close its replacement worker', async () => {
    const { events, owner } = trackedOwner(await memoryBackend());
    const previous = await owner.open();
    const current = await owner.open();
    await previous.disconnect();
    expect(events).toEqual(['spawn:user_a', 'terminate', 'spawn:user_a']);
    await current.run(sql`CREATE TABLE current (id INTEGER)`);
    await owner.close();
  });

  test('a cancelled open cannot clear the replacement worker when it rejects', async () => {
    const { events, owner } = trackedOwner(await memoryBackend());
    const failed = rejectionOf(owner.open());
    await Promise.resolve();
    owner.release();
    const reopening = owner.open();
    await failed;
    const current = await reopening;
    await current.run(sql`CREATE TABLE current (id INTEGER)`);
    owner.release();
    expect(events).toEqual([
      'spawn:user_a',
      'terminate',
      'spawn:user_a',
      'terminate',
    ]);
  });
});

describe('createSqliteWorkerSqlOwner storage failures', () => {
  test('resetStore wipes through a throwaway worker', async () => {
    const wiped: string[] = [];
    const memory = await memoryBackend();
    const backend: SqliteWorkerBackend = {
      open: memory.open,
      wipe: (dbName) => {
        wiped.push(dbName);
        return Promise.resolve();
      },
    };
    const { events, owner } = trackedOwner(backend);
    await owner.open();
    await owner.resetStore();
    expect(wiped).toEqual(['user_a']);
    expect(events).toEqual([
      'spawn:user_a',
      'terminate',
      'spawn:user_a',
      'terminate',
    ]);
    expect(owner.getOpenInfo()).toBeNull();
  });

  test('open failure terminates the worker and rethrows', async () => {
    const backend: SqliteWorkerBackend = {
      open: () => Promise.reject(new Error('cannot create file')),
      wipe: () => Promise.resolve(),
    };
    const { events, owner } = trackedOwner(backend);
    const failed = await rejectionOf(owner.open());
    expect(failed.message).toBe('cannot create file');
    expect(events).toEqual(['spawn:user_a', 'terminate']);
    expect(owner.getOpenInfo()).toBeNull();
  });
});

describe('createSqliteWorkerSqlOwner worker errors', () => {
  test('worker onerror rejects open promptly', async () => {
    let captured: SqliteWorkerHandle | undefined;
    const backend: SqliteWorkerBackend = {
      open: () => new Promise(() => {}),
      wipe: () => Promise.resolve(),
    };
    const owner = createSqliteWorkerSqlOwner({
      dbName: 'user_a',
      timers: createHarnessClock().timers,
      logger: createNoopLogger(),
      spawnWorker: () => {
        const handle = createFakeWorker(backend);
        captured = handle;
        allHandles.push(handle);
        return handle;
      },
    });
    const openPromise = owner.open();
    await Promise.resolve();
    const handle = captured;
    expect(handle).toBeDefined();
    handle?.onerror?.(
      new ErrorEvent('error', { message: "Unexpected token '<'" })
    );
    const failed = await rejectionOf(openPromise);
    expect(failed.message).toContain('SQLite worker failed to load');
    expect(failed.message).toContain("Unexpected token '<'");
    expect(owner.getOpenInfo()).toBeNull();
  });
});

test('SQLite worker sends one changed row and hashes a bounded result without returning rows', async () => {
  await using db = await openBatchFixture();
  await db.client.run(sql`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<2000)
 INSERT INTO batch_rows SELECT i,printf('%064d',i) FROM seq`);
  const project = queryProjector(db.client);
  if (project === undefined) throw new Error('web projector unavailable');
  const statement = {
    sql: 'SELECT id,label FROM batch_rows ORDER BY id',
    values: [],
  };
  const watch = (base: string | null, version: string) =>
    project.read({
      ...statement,
      projection: { kind: 'watch', base, version },
    });
  const initial = project.version();
  const all = await watch(null, initial);
  expect(Array.isArray(all) && all.length).toBe(2000);
  await db.client.run(sql`UPDATE batch_rows SET label='changed' WHERE id=1000`);
  const patch = await watch(initial, 'b');
  expect(patch).toEqual({
    base: initial,
    length: 2000,
    changes: [[999, { id: 1000, label: 'changed' }]],
  });
  expect(JSON.stringify(patch).length * 1000).toBeLessThan(
    JSON.stringify(all).length
  );
  expect(await watch('b', 'c')).toEqual({
    base: 'b',
    length: 2000,
    changes: [],
  });
  await project.read({
    sql: 'SELECT 1',
    values: [],
    projection: { kind: 'forget', base: 'c' },
  });
  expect(Array.isArray(await watch('c', 'd'))).toBe(true);
  const hash = await project.read({
    sql: 'SELECT 1',
    values: [],
    projection: { kind: 'hash', tables: [['batch_rows', statement]], limit: 1 },
  });
  expect(hash).toEqual(
    new Bun.CryptoHasher('sha256')
      .update(
        [
          'hqtv2',
          'batch_rows',
          '1',
          JSON.stringify({ id: '1', label: '1'.padStart(64, '0') }),
        ].join('\0')
      )
      .digest('hex')
  );
});

test('watch versions are isolated across reorders, deletes and independent readers', async () => {
  await using db = await openBatchFixture();
  await db.client.run(insertRow(1));
  await db.client.run(insertRow(2));
  const project = queryProjector(db.client);
  if (project === undefined) throw new Error('web projector unavailable');
  const watch = (base: string | null, version: string) =>
    project.read({
      sql: 'SELECT id FROM batch_rows ORDER BY label',
      values: [],
      projection: { kind: 'watch', base, version },
    });
  expect(await watch(null, 'one')).toEqual([{ id: 1 }, { id: 2 }]);
  expect(await watch(null, 'two')).toEqual([{ id: 1 }, { id: 2 }]);
  await db.client.run(sql`UPDATE batch_rows SET label='a' WHERE id=2`);
  expect(await watch('one', 'three')).toEqual({
    base: 'one',
    length: 2,
    changes: [
      [0, 1],
      [1, 0],
    ],
  });
  await db.client.run(sql`DELETE FROM batch_rows WHERE id=1`);
  expect(await watch('two', 'four')).toEqual({
    base: 'two',
    length: 1,
    changes: [[0, 1]],
  });
  expect(await watch('three', 'five')).toEqual({
    base: 'three',
    length: 1,
    changes: [],
  });
  expect(await watch('three', 'six')).toEqual([{ id: 2 }]);
});
