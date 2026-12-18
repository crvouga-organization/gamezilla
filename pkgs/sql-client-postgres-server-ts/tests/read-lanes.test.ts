import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import {
  openPgClient,
  openPgClientWithReadLanes,
} from '@pkgs/sql-client-postgres-server-ts/connect';
import { withReadLanes } from '@pkgs/sql-client-postgres-server-ts/read-lanes';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';

const dbScope = createPostgresDbScope('public');

type Row = { readonly id: string };

type Connection = {
  readonly waiting: (() => void)[];
  readonly statements: string[];
  closed: boolean;
};

const MAX_TURNS = 200;

async function yieldMicrotasks(): Promise<void> {
  for (let step = 0; step < 20; step += 1) await Promise.resolve();
}

function oneStatementAtATimeProxy() {
  const connections: Connection[] = [];
  const open = (): PostgresSqlClient => {
    const connection: Connection = {
      waiting: [],
      statements: [],
      closed: false,
    };
    connections.push(connection);
    const send = (statement: string): Promise<void> =>
      new Promise((resolve) => {
        connection.statements.push(statement);
        connection.waiting.push(resolve);
      });
    const client: PostgresSqlClient = {
      dbScope,
      connect: async () => undefined,
      disconnect: async () => {
        connection.closed = true;
      },
      query: async (query) => {
        await send(query.sql);
        return [];
      },
      run: async (query) => {
        await send(query.sql);
        return { changes: 0, lastInsertRowid: 0 };
      },
      transaction: (fn) => fn(client),
      prepare: () => {
        throw new Error('unused');
      },
    };
    return client;
  };

  const roundTrips = async (work: Promise<unknown>): Promise<number> => {
    let settled = false;
    const done = work.finally(() => {
      settled = true;
    });
    let rounds = 0;
    for (let turn = 0; turn < MAX_TURNS && !settled; turn += 1) {
      await yieldMicrotasks();
      const answered = connections.flatMap(
        (connection) => connection.waiting.shift() ?? []
      );
      if (answered.length > 0) rounds += 1;
      for (const answer of answered) answer();
    }
    expect(settled).toBe(true);
    await done;
    return rounds;
  };

  return { connections, open, roundTrips };
}

function lanesOver(
  proxy: ReturnType<typeof oneStatementAtATimeProxy>,
  connections: number
): SqlClient {
  return withReadLanes({
    primary: proxy.open(),
    openLane: async () => proxy.open(),
    connections,
  });
}

function loadBatch(db: SqlClient, count: number): Promise<unknown> {
  return Promise.all(
    Array.from({ length: count }, () =>
      db.query(sql<Row>`SELECT id FROM games`)
    )
  );
}

// regression: load-batch-queued-on-one-database-connection
test('a load batch is answered over several connections instead of one statement at a time', async () => {
  const single = oneStatementAtATimeProxy();
  expect(await single.roundTrips(loadBatch(single.open(), 40))).toBe(40);

  const proxy = oneStatementAtATimeProxy();
  const db = lanesOver(proxy, 4);
  expect(await proxy.roundTrips(loadBatch(db, 40))).toBe(10);
  expect(proxy.connections).toHaveLength(4);

  await db.disconnect();
  expect(proxy.connections.map((c) => c.closed)).toEqual([
    true,
    true,
    true,
    true,
  ]);
});

test('a connection that is slow to open holds none of the load back', async () => {
  const proxy = oneStatementAtATimeProxy();
  const slow = Promise.withResolvers<PostgresSqlClient>();
  let asked = 0;
  const db = withReadLanes({
    primary: proxy.open(),
    openLane: () => {
      asked += 1;
      return asked === 1 ? slow.promise : Promise.resolve(proxy.open());
    },
    connections: 4,
  });

  expect(await proxy.roundTrips(loadBatch(db, 12))).toBe(4);
  expect(proxy.connections).toHaveLength(3);

  slow.resolve(proxy.open());
  await db.disconnect();
  expect(proxy.connections.map((c) => c.closed)).toEqual([
    true,
    true,
    true,
    true,
  ]);
});

// regression: pipelined-load-reads-stall-behind-each-other
test('a connection stays one read deep while another lane is still opening', async () => {
  const proxy = oneStatementAtATimeProxy();
  const slow = Promise.withResolvers<PostgresSqlClient>();
  let asked = 0;
  const db = withReadLanes({
    primary: proxy.open(),
    openLane: () => {
      asked += 1;
      return asked === 1 ? slow.promise : Promise.resolve(proxy.open());
    },
    connections: 4,
  });
  const batch = loadBatch(db, 12);
  await yieldMicrotasks();

  expect(proxy.connections).toHaveLength(3);
  expect(
    proxy.connections.every((connection) => connection.waiting.length <= 1)
  ).toBe(true);

  slow.resolve(proxy.open());
  await proxy.roundTrips(batch);
  await db.disconnect();
});

test('once every lane is open, the rest of a load is sent without waiting for answers', async () => {
  const proxy = oneStatementAtATimeProxy();
  const db = lanesOver(proxy, 4);
  const batch = loadBatch(db, 40);
  await yieldMicrotasks();

  expect(
    proxy.connections.map((connection) => connection.waiting.length)
  ).toEqual([10, 10, 10, 10]);
  expect(await proxy.roundTrips(batch)).toBe(10);
  await db.disconnect();
});

test('a slow read holds back only the reads already sent on its lane', async () => {
  const proxy = oneStatementAtATimeProxy();
  const db = lanesOver(proxy, 4);
  let answered = 0;
  const reads = Array.from({ length: 40 }, () =>
    db.query(sql<Row>`SELECT id FROM games`).then(() => {
      answered += 1;
    })
  );
  const slow = proxy.connections[0]?.waiting.shift();

  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    await yieldMicrotasks();
    for (const connection of proxy.connections.slice(1))
      connection.waiting.shift()?.();
  }
  expect(answered).toBe(30);
  expect(proxy.connections[0]?.waiting).toHaveLength(9);

  slow?.();
  await proxy.roundTrips(Promise.all(reads));
  expect(answered).toBe(40);
});

test('a read still waiting for a connection is sent ahead of a write', async () => {
  const proxy = oneStatementAtATimeProxy();
  const db = lanesOver(proxy, 4);
  await proxy.roundTrips(
    Promise.all([
      db.query(sql<Row>`SELECT 1`),
      db.query(sql<Row>`SELECT 2`),
      db.query(sql<Row>`SELECT 3`),
      db.run(sql`DELETE FROM games`),
    ])
  );
  expect(proxy.connections[0]?.statements).toEqual([
    'SELECT 1',
    'SELECT 2',
    'SELECT 3',
    'DELETE FROM games',
  ]);
});

test('reads that follow one another open no extra connection', async () => {
  const proxy = oneStatementAtATimeProxy();
  const db = lanesOver(proxy, 4);
  await proxy.roundTrips(db.query(sql<Row>`SELECT 1`));
  await proxy.roundTrips(db.query(sql<Row>`SELECT 2`));
  expect(proxy.connections).toHaveLength(1);
});

test('writes, locking reads and reads behind them stay on the first connection', async () => {
  const proxy = oneStatementAtATimeProxy();
  const db = lanesOver(proxy, 4);
  await proxy.roundTrips(
    Promise.all([
      db.run(sql`INSERT INTO games (id) VALUES ('a')`),
      db.query(sql<Row>`UPDATE games SET id = 'b' RETURNING id`),
      db.query(sql<Row>`SELECT id FROM games FOR UPDATE`),
      db.transaction((tx) => tx.query(sql<Row>`SELECT id FROM games`)),
      db.query(sql<Row>`SELECT id, updated_at, deleted_at FROM games`),
    ])
  );
  expect(proxy.connections).toHaveLength(1);
  expect(proxy.connections[0]?.statements).toHaveLength(5);
});

test('reads are still answered when another connection cannot be opened', async () => {
  const proxy = oneStatementAtATimeProxy();
  const db = withReadLanes({
    primary: proxy.open(),
    openLane: async () => {
      throw new Error('too many connections');
    },
    connections: 4,
  });
  await proxy.roundTrips(loadBatch(db, 8));
  expect(proxy.connections[0]?.statements).toHaveLength(8);
  await db.disconnect();
  expect(proxy.connections[0]?.closed).toBe(true);
});

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-read-lanes-')),
});

afterAll(async () => {
  await pg.stop();
});

test('an opened Postgres client spreads a read batch over its own sessions', async () => {
  const { sqlClient } = await openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    clientOptions: { pipeline: true },
    connections: 4,
  });
  try {
    const sessions = new Set<number>();
    for (let batch = 0; batch < MAX_TURNS && sessions.size < 4; batch += 1) {
      const rows = await Promise.all(
        Array.from({ length: 16 }, () =>
          sqlClient.query(sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`)
        )
      );
      for (const row of rows) sessions.add(Number(row[0]?.pid));
    }
    expect(sessions.size).toBe(4);
  } finally {
    await sqlClient.disconnect();
  }
});

async function openingFor(expectedReads: number) {
  const started: string[] = [];
  const primaryMayOpen = Promise.withResolvers<void>();
  const opening = openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    connections: 4,
    expectedReads,
    observeConnection: async (open, role) => {
      started.push(role);
      if (role === 'primary') await primaryMayOpen.promise;
      return open();
    },
  });
  const beforeFirstOpened = [...started].sort();
  primaryMayOpen.resolve();
  const { sqlClient } = await opening;
  await sqlClient.disconnect();
  return { beforeFirstOpened, started: started.length };
}

// regression: load-batch-waited-for-connections-opened-after-sign-in
test('a batch that fills every connection opens them all without waiting for the first', async () => {
  expect(await openingFor(30)).toEqual({
    beforeFirstOpened: ['primary', 'read-lane', 'read-lane', 'read-lane'],
    started: 4,
  });
});

test('a small batch opens one connection for each query beside the first', async () => {
  expect(await openingFor(2)).toEqual({
    beforeFirstOpened: ['primary', 'read-lane', 'read-lane'],
    started: 3,
  });
});

test('an empty batch opens only the first connection', async () => {
  expect(await openingFor(0)).toEqual({
    beforeFirstOpened: ['primary'],
    started: 1,
  });
});

// regression: small-load-reads-took-turns-on-one-connection
test('a load of one query sends two reads that start together at once', async () => {
  const real = await openPgClient({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
  });
  const proxy = oneStatementAtATimeProxy();
  const stillOpening: (() => void)[] = [];
  const opening = openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    connections: 4,
    expectedReads: 1,
    observeConnection: async () => {
      await new Promise<void>((resolve) => {
        stillOpening.push(resolve);
      });
      return { client: real.client, sqlClient: proxy.open() };
    },
  });
  for (const opened of stillOpening.splice(0)) opened();
  const { sqlClient } = await opening;
  const reads = Promise.all([
    sqlClient.query(sql<Row>`SELECT 1`),
    sqlClient.query(sql<Row>`SELECT 2`),
  ]);
  await yieldMicrotasks();

  expect(
    proxy.connections.flatMap((connection) => connection.statements).sort()
  ).toEqual(['SELECT 1', 'SELECT 2']);

  await proxy.roundTrips(reads);
  await sqlClient.disconnect();
  await real.client.end();
});

test('a load is not answered when its first connection fails, and the others are closed', async () => {
  const closed: string[] = [];
  const refused = openPgClientWithReadLanes({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
    connections: 3,
    expectedReads: 30,
    observeConnection: async (open, role) => {
      if (role === 'primary') throw new Error('refused');
      const opened = await open();
      return {
        client: opened.client,
        sqlClient: {
          ...opened.sqlClient,
          disconnect: async () => {
            await opened.client.end();
            closed.push(role);
          },
        },
      };
    },
  });
  await expect(refused).rejects.toThrow('refused');
  expect(closed).toEqual(['read-lane', 'read-lane']);
});
