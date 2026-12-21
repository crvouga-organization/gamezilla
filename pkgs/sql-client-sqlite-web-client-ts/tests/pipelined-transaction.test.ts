import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { createWebSqlClient } from '@pkgs/sql-client-sqlite-web-client-ts/web-sql-client';
import { createMemorySqliteWorkerBackend } from '@pkgs/sql-client-sqlite-web-shared-ts/memory-backend';
import type { Sqlite3Static } from '@pkgs/sql-client-sqlite-web-shared-ts/oo1-sql-client';
import type { SqliteWorkerRequest } from '@pkgs/sql-client-sqlite-web-shared-ts/protocol';
import { isSqliteWorkerRequest } from '@pkgs/sql-client-sqlite-web-shared-ts/protocol';
import type { SqliteWorkerBackend } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-host';
import { createSqliteWorkerHost } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-host';
import type { SqliteWorkerHandle } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-sql-owner';
import { createSqliteWorkerSqlOwner } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-sql-owner';
import sql from '@pkgs/sql-root-shared-ts/sql';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

const sqlite3Ready: Promise<Sqlite3Static> = sqlite3InitModule();

async function memoryBackend(): Promise<SqliteWorkerBackend> {
  return createMemorySqliteWorkerBackend(await sqlite3Ready);
}

type GatedWorker = {
  readonly handle: SqliteWorkerHandle;
  readonly received: SqliteWorkerRequest[];
  pause: () => void;
  flushOneRound: () => Promise<number>;
  resume: () => Promise<void>;
};

function createWorkerHandle(
  onPost: (request: SqliteWorkerRequest) => void,
  onTerminate: () => void
) {
  let onmessage: ((event: MessageEvent) => void) | null = null;
  let onerror: ((event: ErrorEvent) => void) | null = null;
  const handle: SqliteWorkerHandle = {
    postMessage: (message) => {
      if (!isSqliteWorkerRequest(message)) {
        throw new Error('expected a worker request');
      }
      onPost(message);
    },
    get onmessage() {
      return onmessage;
    },
    set onmessage(handler) {
      onmessage = handler;
    },
    get onerror() {
      return onerror;
    },
    set onerror(handler) {
      onerror = handler;
    },
    terminate: () => {
      onmessage = null;
      onerror = null;
      onTerminate();
    },
  };
  return {
    handle,
    deliver: (data: unknown) => {
      onmessage?.(new MessageEvent('message', { data }));
    },
  };
}

function createGatedWorker(backend: SqliteWorkerBackend): GatedWorker {
  const host = createSqliteWorkerHost(backend);
  const received: SqliteWorkerRequest[] = [];
  const queue: SqliteWorkerRequest[] = [];
  let paused = false;
  let tail: Promise<void> = Promise.resolve();

  const port = createWorkerHandle(
    (request) => {
      received.push(request);
      if (paused) queue.push(request);
      else enqueue(request);
    },
    () => {
      void host.dispose();
    }
  );

  const enqueue = (request: SqliteWorkerRequest): void => {
    const run = async (): Promise<void> => {
      port.deliver(await host.handle(request));
    };
    tail = tail.then(run, run);
  };

  const drainQueue = async (): Promise<number> => {
    const batch = queue.splice(0, queue.length);
    for (const req of batch) enqueue(req);
    await tail;
    return batch.length;
  };

  return {
    handle: port.handle,
    received,
    pause: () => {
      paused = true;
    },
    flushOneRound: drainQueue,
    resume: async () => {
      paused = false;
      await drainQueue();
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 32; i += 1) {
    await Promise.resolve();
  }
}

async function openGatedFixture(backendOverride?: SqliteWorkerBackend) {
  const backend = backendOverride ?? (await memoryBackend());
  const gated = createGatedWorker(backend);
  const logger = createNoopLogger();
  const { timers } = createHarnessClock();
  const client = createWebSqlClient('pipelined', {
    timers,
    logger,
    wipeChannel: 'pipelined-wipe',
    forceLeaderElection: true,
    createOwner: ({ dbName }) =>
      createSqliteWorkerSqlOwner({
        dbName,
        timers,
        logger,
        spawnWorker: () => gated.handle,
      }),
  });
  await client.run(
    sql`CREATE TABLE items (id TEXT PRIMARY KEY, label TEXT NOT NULL)`
  );
  await client.run(
    sql`INSERT INTO items (id, label) VALUES (${'a'}, ${'one'})`
  );
  await client.run(
    sql`INSERT INTO items (id, label) VALUES (${'b'}, ${'two'})`
  );
  await client.run(
    sql`INSERT INTO items (id, label) VALUES (${'c'}, ${'three'})`
  );
  gated.received.length = 0;
  return { client, gated, [Symbol.asyncDispose]: () => client.disconnect() };
}

function requestLabels(requests: readonly SqliteWorkerRequest[]): string[] {
  return requests.map((req) =>
    req.op === 'run' && req.args.values.length === 0 ? req.args.sql : req.op
  );
}

async function failFirstBeginBackend(): Promise<SqliteWorkerBackend> {
  const base = await memoryBackend();
  let failFirstBegin = true;
  return {
    wipe: (name) => base.wipe(name),
    open: async (name) => {
      const opened = await base.open(name);
      const origRun = opened.db.run.bind(opened.db);
      return {
        ...opened,
        db: {
          connect: () => opened.db.connect(),
          disconnect: () => opened.db.disconnect(),
          query: (q) => opened.db.query(q),
          prepare: (q) => opened.db.prepare(q),
          transaction: (fn) => opened.db.transaction(fn),
          exportDatabaseBytes: () => opened.db.exportDatabaseBytes(),
          importDatabaseBytes: (bytes) => opened.db.importDatabaseBytes(bytes),
          run: (q) => {
            if (failFirstBegin && q.sql === 'BEGIN') {
              failFirstBegin = false;
              return Promise.reject(new Error('BEGIN disk busy'));
            }
            return origRun(q);
          },
        },
      };
    },
  };
}

function runThreeReadTwoWriteTx(
  client: Awaited<ReturnType<typeof openGatedFixture>>['client']
) {
  return client.transaction(async (tx) => {
    const [a, b, c] = await Promise.all([
      tx.query(
        sql<{ label: string }>`SELECT label FROM items WHERE id = ${'a'}`
      ),
      tx.query(
        sql<{ label: string }>`SELECT label FROM items WHERE id = ${'b'}`
      ),
      tx.query(
        sql<{ label: string }>`SELECT label FROM items WHERE id = ${'c'}`
      ),
    ]);
    await Promise.all([
      tx.run(sql`UPDATE items SET label = ${'ONE'} WHERE id = ${'a'}`),
      tx.run(sql`UPDATE items SET label = ${'TWO'} WHERE id = ${'b'}`),
    ]);
    return [a[0]?.label, b[0]?.label, c[0]?.label];
  });
}

test('pipelines BEGIN and concurrent transaction reads in the first worker turn', async () => {
  await using fixture = await openGatedFixture();
  fixture.gated.pause();
  const txDone = runThreeReadTwoWriteTx(fixture.client);

  await flushMicrotasks();
  expect(requestLabels(fixture.gated.received)).toEqual([
    'BEGIN',
    'query',
    'query',
    'query',
  ]);

  await fixture.gated.flushOneRound();
  await flushMicrotasks();
  expect(requestLabels(fixture.gated.received)).toEqual([
    'BEGIN',
    'query',
    'query',
    'query',
    'run',
    'run',
  ]);

  await fixture.gated.flushOneRound();
  await flushMicrotasks();
  expect(requestLabels(fixture.gated.received)).toEqual([
    'BEGIN',
    'query',
    'query',
    'query',
    'run',
    'run',
    'COMMIT',
  ]);

  await fixture.gated.resume();
  expect(await txDone).toEqual(['one', 'two', 'three']);
  const updated = await fixture.client.query(
    sql<{
      id: string;
      label: string;
    }>`SELECT id, label FROM items ORDER BY id`
  );
  expect(updated).toEqual([
    { id: 'a', label: 'ONE' },
    { id: 'b', label: 'TWO' },
    { id: 'c', label: 'three' },
  ]);
});

test('a failed BEGIN prevents pipelined writes from running outside a transaction', async () => {
  await using fixture = await openGatedFixture(await failFirstBeginBackend());
  let caught: unknown;
  try {
    await fixture.client.transaction(async (tx) => {
      await tx.run(
        sql`INSERT INTO items (id, label) VALUES (${'z'}, ${'leaked'})`
      );
    });
  } catch (error: unknown) {
    caught = error;
  }
  expect(caught instanceof Error ? caught.message : '').toBe('BEGIN disk busy');

  const rows = await fixture.client.query(
    sql<{ id: string }>`SELECT id FROM items WHERE id = ${'z'}`
  );
  expect(rows).toEqual([]);

  await fixture.client.transaction(async (tx) => {
    await tx.run(
      sql`INSERT INTO items (id, label) VALUES (${'z'}, ${'clean'})`
    );
  });
  const after = await fixture.client.query(
    sql<{ label: string }>`SELECT label FROM items WHERE id = ${'z'}`
  );
  expect(after).toEqual([{ label: 'clean' }]);
});

test('schedulePipelinedCommit queues COMMIT with the in-flight write', async () => {
  await using fixture = await openGatedFixture();
  fixture.gated.pause();
  const txDone = fixture.client.transaction(async (tx) => {
    const write = tx.run(
      sql`UPDATE items SET label = ${'piped'} WHERE id = ${'a'}`
    );
    expect(schedulePipelinedCommit(tx)).toBe(true);
    await write;
  });
  await flushMicrotasks();
  expect(requestLabels(fixture.gated.received)).toEqual([
    'BEGIN',
    'run',
    'COMMIT',
  ]);
  await fixture.gated.resume();
  await txDone;
  const updated = await fixture.client.query(
    sql<{ label: string }>`SELECT label FROM items WHERE id = ${'a'}`
  );
  expect(updated).toEqual([{ label: 'piped' }]);
});

test('a failed statement and a pipelined commit do not keep the earlier write', async () => {
  await using fixture = await openGatedFixture();
  fixture.gated.pause();
  let caught: unknown;
  const txDone = fixture.client.transaction(async (tx) => {
    const dirty = tx.run(
      sql`UPDATE items SET label = ${'dirty'} WHERE id = ${'a'}`
    );
    const failing = tx.run(
      sql`INSERT INTO items (id, label) VALUES (${'a'}, ${'dup'})`
    );
    expect(schedulePipelinedCommit(tx)).toBe(true);
    await dirty;
    await failing;
  });
  await flushMicrotasks();
  expect(requestLabels(fixture.gated.received)).toEqual([
    'BEGIN',
    'run',
    'run',
    'COMMIT',
  ]);
  await fixture.gated.resume();
  try {
    await txDone;
  } catch (error: unknown) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  const rows = await fixture.client.query(
    sql<{ label: string }>`SELECT label FROM items WHERE id = ${'a'}`
  );
  expect(rows).toEqual([{ label: 'one' }]);
});

test('keeps concurrent reads outside an active pipelined transaction until commit', async () => {
  await using fixture = await openGatedFixture();
  const entered = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();

  const writer = fixture.client.transaction(async (tx) => {
    await tx.run(sql`UPDATE items SET label = ${'mid'} WHERE id = ${'a'}`);
    entered.resolve(undefined);
    await release.promise;
    await tx.run(sql`UPDATE items SET label = ${'final'} WHERE id = ${'a'}`);
  });
  await entered.promise;
  const reader = fixture.client.query(
    sql<{ label: string }>`SELECT label FROM items WHERE id = ${'a'}`
  );
  release.resolve(undefined);
  await writer;
  expect(await reader).toEqual([{ label: 'final' }]);
});
