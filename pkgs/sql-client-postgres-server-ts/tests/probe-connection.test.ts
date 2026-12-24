// @io-wall-ok network
import { expect, test } from 'bun:test';
import { createServer, type Socket } from 'node:net';
import { createPgPool } from '@pkgs/sql-client-postgres-server-ts/connect';
import {
  connectPostgresProbe,
  isTransientPingError,
} from '@pkgs/sql-client-postgres-server-ts/ping';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';

// regression: release-schema-probe-connection-reset
test('a reset during open yields a fresh session for the schema check', async () => {
  const reset = Object.assign(new Error('read ECONNRESET'), {
    code: 'ECONNRESET',
  });
  const delays: number[] = [];
  const timers = {
    setTimeout(fn: () => void, ms: number) {
      delays.push(ms);
      fn();
    },
  };
  const session = { connected: true };
  let attempts = 0;
  const result = await connectPostgresProbe(async () => {
    if (++attempts === 1) throw reset;
    return session;
  }, timers);
  expect(result).toBe(session);
  expect(delays).toEqual([500]);
  delays.length = 0;
  await expect(
    connectPostgresProbe(async () => {
      throw reset;
    }, timers)
  ).rejects.toBe(reset);
  expect(delays).toEqual([500, 1000, 2000, 4000]);
  delays.length = 0;
  const denied = new Error('password authentication failed');
  await expect(
    connectPostgresProbe(async () => {
      throw denied;
    }, timers)
  ).rejects.toBe(denied);
  expect(delays).toEqual([]);
});

test('a disconnected client is transient when rollback reports it as unqueryable', () => {
  expect(
    isTransientPingError(
      new Error(
        'Client has encountered a connection error and is not queryable'
      )
    )
  ).toBe(true);
});

test('an aggregate rollback error is transient only when every nested error is transient', () => {
  const reset = Object.assign(new Error('read ECONNRESET'), {
    code: 'ECONNRESET',
  });
  const unqueryable = new Error(
    'Client has encountered a connection error and is not queryable'
  );
  const denied = Object.assign(new Error('permission denied'), {
    code: '42501',
  });
  expect(
    isTransientPingError(
      new AggregateError(
        [reset, unqueryable],
        'Postgres query failed and transaction rollback also failed'
      )
    )
  ).toBe(true);
  expect(
    isTransientPingError(
      new AggregateError(
        [denied, unqueryable],
        'Postgres query failed and transaction rollback also failed'
      )
    )
  ).toBe(false);
  expect(isTransientPingError(new AggregateError([], 'empty'))).toBe(false);
});

test('pool connection and query read timeouts are classified as transient', () => {
  expect(
    isTransientPingError(
      new Error('Connection terminated due to connection timeout')
    )
  ).toBe(true);
  expect(
    isTransientPingError(new Error('timeout exceeded when trying to connect'))
  ).toBe(true);
  expect(isTransientPingError(new Error('Query read timeout'))).toBe(true);
});

test('createPgPool aborts a stalled TCP handshake within connectionTimeoutMillis and rejects invalid timeouts', async () => {
  const dbScope = createPostgresDbScope('public');
  expect(() =>
    createPgPool({
      connectionString: 'postgresql://user:pass@127.0.0.1:5432/app',
      dbScope,
      connectionTimeoutMillis: 0,
    })
  ).toThrow('connectionTimeoutMillis');
  expect(() =>
    createPgPool({
      connectionString: 'postgresql://user:pass@127.0.0.1:5432/app',
      dbScope,
      query_timeout: -1,
    })
  ).toThrow('query_timeout');

  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('expected TCP port for stalled Postgres server');
  }

  const { pool, sqlClient } = createPgPool({
    connectionString: `postgresql://user:pass@127.0.0.1:${String(address.port)}/app`,
    dbScope,
    max: 1,
    connectionTimeoutMillis: 150,
  });
  try {
    let caught: unknown;
    try {
      await sqlClient.query(sql<{ one: number }>`SELECT 1 AS one`);
    } catch (error: unknown) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(isTransientPingError(caught)).toBe(true);
  } finally {
    await pool.end();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
