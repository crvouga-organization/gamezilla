import { afterAll, describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  programPreparers,
  runSqlStatements,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import { MEMORY_VFS_NAME } from '@platform/sql-client-sqlite-web-shared/memory-backend';
import {
  createSqliteWorkerRpc,
  createSqliteWorkerSqlClient,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-client';
import type { SqliteWorkerBackend } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import type { SqliteWorkerHandle } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import { createSqliteWorkerSqlOwner } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import sql from '@platform/sql-shared/sql';
import {
  createFakeWorker,
  insertRow,
  memoryBackend,
  openBatchFixture,
} from './sqlite-worker.fixture';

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

test('owner runs a program in one worker call, rolls back failures and negotiates older workers', async () => {
  await using db = await openBatchFixture(false, async (tx, program) => {
    await tx.run(insertRow(1));
    const rows = await tx.query(sql<{ id: number }>`SELECT id FROM batch_rows`);
    if (program.input === 'fail') throw new Error('program error');
    return { rows };
  });
  const execute = (input: string) =>
    db.client.transaction(async (tx) => {
      const run = transactionPrograms.get(tx);
      if (!run) throw new Error('missing program');
      return run({ module: 'program-test.js', input });
    });
  await expect(execute('fail')).rejects.toThrow('program error');
  expect(await execute('success')).toEqual({ rows: [{ id: 1 }] });
  expect(
    db.requests.map((request) =>
      request.op === 'run' ? request.args.sql : request.op
    )
  ).toEqual(['BEGIN', 'program', 'ROLLBACK', 'BEGIN', 'program', 'COMMIT']);
  await using old = await openBatchFixture(true, async () => ({}));
  await old.client.transaction(async (tx) => {
    expect(transactionPrograms.has(tx)).toBe(false);
  });
});

test('prepareProgram runs off the sqlite worker queue without blocking foreground local writes', async () => {
  const prepareStarted = Promise.withResolvers<void>();
  const releasePrepare = Promise.withResolvers<void>();
  const order: string[] = [];
  await using db = await openBatchFixture(
    false,
    async () => ({}),
    async () => {
      order.push('prepare:start');
      prepareStarted.resolve();
      await releasePrepare.promise;
      order.push('prepare:done');
    }
  );
  const prepare = programPreparers.get(db.client);
  expect(prepare).toBeDefined();
  const preparing = prepare?.({
    module: 'program-test.js',
    input: { kind: 'held-topics' },
  });
  await prepareStarted.promise;

  await db.client.transaction(async (tx) => {
    await tx.run(insertRow(42));
    order.push('foreground:committed');
  }, 'foreground-local-write');

  expect(order).toEqual(['prepare:start', 'foreground:committed']);
  releasePrepare.resolve();
  await preparing;
  expect(order).toEqual([
    'prepare:start',
    'foreground:committed',
    'prepare:done',
  ]);
  expect(
    await db.client.query<{ id: number }>(
      sql`SELECT id FROM batch_rows WHERE id = ${42}`
    )
  ).toEqual([{ id: 42 }]);

  await using old = await openBatchFixture(true, async () => ({}));
  await expect(
    programPreparers.get(old.client)?.({
      module: 'program-test.js',
      input: { kind: 'held-topics' },
    })
  ).resolves.toBeUndefined();
});
