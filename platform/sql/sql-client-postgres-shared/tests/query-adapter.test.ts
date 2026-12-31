import { expect, test } from 'bun:test';
import type {
  PgTextQuery,
  PoolClient,
  QueryResult,
} from '@platform/sql-client-postgres-shared/pg-types';
import {
  adaptPgQuery,
  connectPoolAsync,
  leasePgQuery,
} from '@platform/sql-client-postgres-shared/query-adapter';

const NOTHING: QueryResult = { rows: [], rowCount: 0 };
const answers: PgTextQuery = () => Promise.resolve(NOTHING);

function session(released: unknown[] = []): PoolClient {
  return leasePgQuery(answers, (reason) => {
    released.push(reason);
  });
}

test('a query that cannot be sent as text with values is refused', async () => {
  const query = adaptPgQuery(answers);
  const named = { text: 'SELECT 1', name: 'kept' };
  await expect(query(named)).rejects.toThrow('Unsupported pinned query');
  await expect(query({ text: 'SELECT 1', values: [] })).resolves.toBe(NOTHING);
});

test('a database that throws at once refuses the query as a promise', async () => {
  const query = adaptPgQuery(() => {
    throw new Error('closed');
  });
  await expect(query('SELECT 1')).rejects.toThrow('closed');
});

test('a callback hears the answer, or the refusal as an error', async () => {
  const refuses = adaptPgQuery(() => Promise.reject('gone'));
  const refused = await new Promise<Error | undefined>((resolve) => {
    refuses('SELECT 1', (error) => resolve(error));
  });
  expect(refused).toEqual(new Error('gone'));
  const answered = await new Promise((resolve) => {
    adaptPgQuery(answers)('SELECT 1', [], (_, result) => resolve(result));
  });
  expect(answered).toBe(NOTHING);
});

test('connecting gives the client as a promise or to a callback', async () => {
  const released: unknown[] = [];
  const client = session(released);
  const connect = connectPoolAsync(() => Promise.resolve(client));
  expect(await connect()).toBe(client);
  const given = await new Promise((resolve) => {
    connect((_, connected, release) => {
      release(true);
      resolve(connected);
    });
  });
  expect(given).toBe(client);
  expect(released).toEqual([true]);
});

test('a callback hears why connecting failed and may still release', async () => {
  const connect = connectPoolAsync(() => Promise.reject(new Error('full')));
  const failure = await new Promise((resolve) => {
    connect((error, client, release) => {
      release();
      resolve([error, client]);
    });
  });
  expect(failure).toEqual([new Error('full'), undefined]);
});
