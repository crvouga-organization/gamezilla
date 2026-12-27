import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import { withRoundConnection } from '@product/app-root-server/round-connection';

function fakeClient(): SqlClient {
  const client: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    transaction: async (fn) => fn(client),
    prepare: () => ({
      query: async () => [],
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    }),
  };
  return client;
}

test('a rejected open is not latched for the rest of the round', async () => {
  let opens = 0;
  const result = await withRoundConnection(
    {
      open: async () => {
        opens += 1;
        if (opens === 1) throw new Error('first open failed');
        return {
          sqlClient: fakeClient(),
          ping: async () => undefined,
          close: async () => undefined,
        };
      },
      dbScope: createPostgresDbScope('test'),
      wait: async () => undefined,
      now: () => 0,
    },
    async (db) => {
      await expect(
        db.query(sql<Record<string, unknown>>`SELECT 1`)
      ).rejects.toThrow('first open failed');
      await expect(
        db.query(sql<Record<string, unknown>>`SELECT 1`)
      ).resolves.toEqual([]);
      return opens;
    }
  );
  expect(result).toBe(2);
});

test('a failed work call does not clear a healthy connection', async () => {
  let opens = 0;
  const result = await withRoundConnection(
    {
      open: async () => {
        opens += 1;
        return {
          sqlClient: fakeClient(),
          ping: async () => undefined,
          close: async () => undefined,
        };
      },
      dbScope: createPostgresDbScope('test'),
      wait: async () => undefined,
      now: () => 0,
    },
    async (db) => {
      await expect(
        db.query(sql<Record<string, unknown>>`SELECT 1`)
      ).resolves.toEqual([]);
      return opens;
    }
  );
  expect(result).toBe(1);
});
