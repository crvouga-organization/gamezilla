import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withRoundConnection } from '@product/app-root-server/round-connection';

const fakeClient = (): SqlClient =>
  ({ query: async () => [] } as unknown as SqlClient);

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
      dbScope: {} as never,
      wait: async () => undefined,
      now: () => 0,
    },
    async (db) => {
      await expect(db.query({} as never)).rejects.toThrow('first open failed');
      await expect(db.query({} as never)).resolves.toEqual([]);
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
      dbScope: {} as never,
      wait: async () => undefined,
      now: () => 0,
    },
    async (db) => {
      await expect(db.query({} as never)).resolves.toEqual([]);
      return opens;
    }
  );
  expect(result).toBe(1);
});
