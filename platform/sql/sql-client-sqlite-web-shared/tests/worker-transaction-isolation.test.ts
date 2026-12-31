import { expect, test } from 'bun:test';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { SqliteWorkerPort } from '@platform/sql-client-sqlite-web-shared/protocol';
import { isSqliteWorkerRequest } from '@platform/sql-client-sqlite-web-shared/protocol';
import {
  createSqliteWorkerRpc,
  createSqliteWorkerSqlClient,
  type SqliteWorkerRpc,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-client';
import {
  createSqliteWorkerHost,
  type SqliteWorkerHost,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import sql, { raw } from '@platform/sql-shared/sql';

function rpcOverHost(host: SqliteWorkerHost): SqliteWorkerRpc {
  const port: SqliteWorkerPort = {
    onmessage: null,
    postMessage: (message) => {
      if (!isSqliteWorkerRequest(message)) {
        throw new Error('expected a worker request');
      }
      void host.handle(message).then((response) => {
        port.onmessage?.(new MessageEvent('message', { data: response }));
      });
    },
  };
  return createSqliteWorkerRpc(port);
}

test('the worker client keeps concurrent reads outside an unfinished transaction', async () => {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  const host = createSqliteWorkerHost({
    open: async () => ({ db, persistent: false, vfs: 'memory' }),
    wipe: async () => {},
  });
  const rpc = rpcOverHost(host);
  await rpc.request('open', { dbName: 'isolation-example' });
  const client = createSqliteWorkerSqlClient({
    rpc,
    onDisconnect: () => host.dispose(),
  });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let writer: Promise<void> | undefined;
  try {
    await client.run(
      raw(
        'CREATE TABLE isolation_example (id TEXT PRIMARY KEY, n INTEGER NOT NULL)'
      )
    );
    await client.run(
      sql`INSERT INTO isolation_example (id, n) VALUES (${'position'}, ${31})`
    );
    writer = client.transaction(async (tx) => {
      await tx.run(
        sql`UPDATE isolation_example SET n = ${4} WHERE id = ${'position'}`
      );
      entered.resolve();
      await release.promise;
      await tx.run(
        sql`UPDATE isolation_example SET n = ${31} WHERE id = ${'position'}`
      );
    });
    await entered.promise;
    const read = client.query(
      sql<{
        n: number;
      }>`SELECT n FROM isolation_example WHERE id = ${'position'}`
    );
    release.resolve();
    await writer;
    expect(await read).toEqual([{ n: 31 }]);
  } finally {
    release.resolve();
    await writer;
    await client.disconnect();
  }
});

function oneAtATime(host: SqliteWorkerHost): SqliteWorkerHost {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    handle: (request) => {
      const answer = tail.then(() => host.handle(request));
      tail = answer;
      return answer;
    },
    dispose: () => host.dispose(),
  };
}

// regression: a-full-disk-saved-half-a-transaction
test('nothing more of a transaction is carried out after SQLite ended it on its own', async () => {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  let refusesNext = false;
  const host = createSqliteWorkerHost({
    open: async () => ({
      db: Object.assign(Object.create(db), {
        run: async (query: Parameters<typeof db.run>[0]) => {
          if (!refusesNext || query.sql === 'BEGIN') return db.run(query);
          refusesNext = false;
          await db.run(raw('ROLLBACK'));
          throw new Error('disk I/O error');
        },
      }),
      persistent: false,
      vfs: 'memory',
    }),
    wipe: async () => {},
  });
  const rpc = rpcOverHost(oneAtATime(host));
  await rpc.request('open', { dbName: 'refusal-example' });
  const client = createSqliteWorkerSqlClient({
    rpc,
    onDisconnect: () => host.dispose(),
  });
  try {
    await client.run(raw('CREATE TABLE refusals (id INTEGER PRIMARY KEY)'));
    refusesNext = true;
    const saving = client.transaction((tx) =>
      Promise.all(
        [1, 2, 3].map((id) =>
          tx.run(sql`INSERT INTO refusals (id) VALUES (${id})`)
        )
      )
    );
    await expect(saving).rejects.toThrow('disk I/O error');
    const rows = sql<{ id: number }>`SELECT id FROM refusals`;
    expect(await client.query(rows)).toEqual([]);
    await client.transaction((tx) =>
      tx.run(sql`INSERT INTO refusals (id) VALUES (${4})`)
    );
    expect(await client.query(rows)).toEqual([{ id: 4 }]);
  } finally {
    await client.disconnect();
  }
});
