import { expect, test } from 'bun:test';
import type { PgClientConnection } from '@pkgs/sql-client-postgres-server-ts/pg-client-session';
import { openReadinessPgClient } from '@pkgs/sql-client-postgres-server-ts/ping';
import sql from '@pkgs/sql-root-shared-ts/sql';

function fakeDriver(options?: { readonly failConnect?: Error }) {
  const listeners: ((error: Error) => void)[] = [];
  const seenQueries: { text: string; values: unknown[] | undefined }[] = [];
  let connected = false;
  let ended = false;
  const driver: PgClientConnection = {
    connect: async () => {
      if (options?.failConnect !== undefined) throw options.failConnect;
      connected = true;
    },
    on: (_event, listener) => {
      listeners.push(listener);
    },
    query: async (text: string, values?: unknown[]) => {
      seenQueries.push({ text, values });
      return { rows: [{ ok: 1 }], rowCount: 1 };
    },
    end: async () => {
      ended = true;
    },
  };
  return {
    driver,
    seenQueries,
    isConnected: () => connected,
    isEnded: () => ended,
    emitError: (error: Error) => {
      for (const listener of listeners) listener(error);
    },
  };
}

test('openReadinessPgClient connects, runs SELECT 1 AS ok, and closes cleanly', async () => {
  const fake = fakeDriver();
  let passedUrl = '';
  const db = await openReadinessPgClient({
    connectionString:
      'postgresql://user:pass@db.example:5432/app?sslmode=require',
    clientOptions: { connectionTimeoutMillis: 2_000, pipeline: true },
    createDriver: (config) => {
      passedUrl = config.connectionString;
      return fake.driver;
    },
  });
  expect(fake.isConnected()).toBe(true);
  expect(passedUrl).toContain('postgresql://user:pass@db.example:5432/app');
  const rows = await db.query(sql<{ ok: number }>`SELECT 1 AS ok`);
  expect(rows).toEqual([{ ok: 1 }]);
  expect(fake.seenQueries).toEqual([{ text: 'SELECT 1 AS ok', values: [] }]);
  await db.disconnect();
  expect(fake.isEnded()).toBe(true);
});

test('openReadinessPgClient closes the driver when connect fails and rejects blank URLs', async () => {
  const failure = new Error('connection refused');
  const fake = fakeDriver({ failConnect: failure });
  await expect(
    openReadinessPgClient({
      connectionString: 'postgresql://user:pass@db.example:5432/app',
      createDriver: () => fake.driver,
    })
  ).rejects.toBe(failure);
  expect(fake.isEnded()).toBe(true);

  await expect(
    openReadinessPgClient({ connectionString: '   ' })
  ).rejects.toThrow('non-empty connectionString');
});

test('openReadinessPgClient surfaces socket error events on subsequent query and disconnect', async () => {
  const fake = fakeDriver();
  const db = await openReadinessPgClient({
    connectionString: 'postgresql://user:pass@db.example:5432/app',
    createDriver: () => fake.driver,
  });
  const closed = new Error('This socket has been closed');
  fake.emitError(closed);
  await expect(db.query(sql<{ ok: number }>`SELECT 1 AS ok`)).rejects.toBe(
    closed
  );
  await expect(db.disconnect()).rejects.toBe(closed);
});
