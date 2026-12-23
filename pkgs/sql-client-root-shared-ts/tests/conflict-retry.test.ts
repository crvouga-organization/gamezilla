import { describe, expect, test } from 'bun:test';
import {
  backoffWindowMs,
  CONFLICT_RETRY_ATTEMPTS,
  retryConflictingTransaction,
  retryingConflicts,
  timerBackoff,
  withConflictRetry,
} from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import {
  getRequestReadScope,
  withScopedRequestCache,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { accounts } from './sqlite-fixture';

function serialization(): Error {
  return Object.assign(
    new Error('could not serialize access due to concurrent update'),
    { code: '40001' }
  );
}

function conflicting(failures: number) {
  let attempts = 0;
  return {
    work: (): Promise<string> =>
      new Promise<string>((resolve) => {
        attempts += 1;
        if (attempts <= failures) throw serialization();
        resolve('saved');
      }),
    attempts: () => attempts,
  };
}

const noWait = { wait: () => Promise.resolve(), random: () => 0 };

describe('withConflictRetry', () => {
  // regression: mutation-hot-topic-seq-conflict-500
  test('writers colliding on one hot row wait a random, growing share before rerunning', async () => {
    const waits: number[] = [];
    const run = conflicting(5);
    const value = await withConflictRetry(run.work, {
      wait: (ms) =>
        new Promise<void>((resolve) => {
          waits.push(ms);

          resolve();
        }),
      random: () => 0.999,
    });
    expect(value).toBe('saved');
    expect(run.attempts()).toBe(6);
    expect(waits).toEqual([24, 49, 99, 199, 399]);
  });

  test('the wait window doubles up to its cap', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(backoffWindowMs)).toEqual([
      25, 50, 100, 200, 400, 400, 400,
    ]);
  });

  test('a conflict that never clears still ends after its last attempt', async () => {
    const run = conflicting(Number.POSITIVE_INFINITY);
    await expect(withConflictRetry(run.work, noWait)).rejects.toMatchObject({
      code: '40001',
    });
    expect(run.attempts()).toBe(CONFLICT_RETRY_ATTEMPTS);
  });

  test('anything but a confirmed conflict is thrown at once', async () => {
    let attempts = 0;
    await expect(
      withConflictRetry(() => {
        attempts += 1;
        return Promise.reject(new Error('connection lost'));
      }, noWait)
    ).rejects.toThrow('connection lost');
    expect(attempts).toBe(1);
  });
});

describe('retryConflictingTransaction', () => {
  test('a client that already retries runs the transaction once, not attempts squared', async () => {
    const run = conflicting(Number.POSITIVE_INFINITY);
    const client = retryingConflicts(clientOver(), noWait);
    await expect(
      retryConflictingTransaction(client, run.work)
    ).rejects.toMatchObject({ code: '40001' });
    expect(run.attempts()).toBe(CONFLICT_RETRY_ATTEMPTS);
  });

  test('a plain client is retried here', async () => {
    const run = conflicting(2);
    expect(await retryConflictingTransaction(clientOver(), run.work)).toBe(
      'saved'
    );
    expect(run.attempts()).toBe(3);
  });
});

function clientOver(onStatement: () => void = () => {}): SqlClient {
  const client: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: () =>
      new Promise<never>(() => {
        onStatement();
        throw serialization();
      }),
    run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: (body) => body(client),
  };
  return client;
}

test('a conflicting debit rolls back before the timer fires and commits exactly once under the same scope', async () => {
  using store = accounts('Alice');
  const delayed = Promise.withResolvers<() => void>();
  const waits: number[] = [];
  const backoff = timerBackoff({
    random: () => 0.5,
    setTimeout: (release, ms) => {
      waits.push(ms);
      delayed.resolve(release);
    },
  });
  const dbScope = createPostgresDbScope('tenant_a');
  const scoped = { ...store.client, dbScope };
  const db = withScopedRequestCache(retryingConflicts(scoped, backoff));
  await db.connect();
  await db.run(sql`UPDATE accounts SET balance=balance+10`);
  const read = db.prepare(
    sql<{ balance: number }>`SELECT balance FROM accounts WHERE id=?`
  );
  let attempts = 0;
  const debit = retryConflictingTransaction(
    db,
    async (tx) => {
      attempts++;
      expect(getRequestReadScope(tx)).toBe(getRequestReadScope(db));
      expect('dbScope' in tx && tx.dbScope).toBe(dbScope);
      const result = await tx.run(sql`UPDATE accounts SET balance=balance-100`);
      if (attempts === 1)
        throw new Error('commit failed', { cause: serialization() });
      return result.changes;
    },
    'read-committed'
  );
  const resume = await delayed.promise;
  expect(waits).toEqual([12]);
  expect(attempts).toBe(1);
  expect(await read.query(['Alice'])).toEqual([{ balance: 510 }]);
  resume();
  expect(await debit).toBe(1);
  expect(await read.query(['Alice'])).toEqual([{ balance: 410 }]);
  expect(store.modes).toEqual(['read-committed', 'read-committed']);
  expect(waits).toEqual([12]);
  await db.disconnect();
  await expect(
    db.query(sql<{ balance: number }>`SELECT balance FROM accounts`)
  ).rejects.toThrow(/closed/i);
});

describe('retryingConflicts', () => {
  test('request wrappers preserve the retry ceiling and never commit a failed attempt', async () => {
    using store = accounts('Alice');
    const db = withScopedRequestCache(retryingConflicts(store.client, noWait));
    const conflict = serialization();
    await expect(
      retryConflictingTransaction(db, async (tx) => {
        await tx.run(sql`UPDATE accounts SET balance=balance-1`);
        throw conflict;
      })
    ).rejects.toBe(conflict);
    expect(store.modes).toHaveLength(CONFLICT_RETRY_ATTEMPTS);
    expect(
      await db.query(sql<{ balance: number }>`SELECT balance FROM accounts`)
    ).toEqual([{ balance: 500 }]);
  });

  test('reruns a whole transaction, and leaves single statements alone', async () => {
    const run = conflicting(2);
    let statements = 0;
    const inner = clientOver(() => {
      statements += 1;
    });
    const client = retryingConflicts(inner, noWait);
    expect(await client.transaction(run.work)).toBe('saved');
    expect(run.attempts()).toBe(3);
    await expect(
      client.query(sql<{ x: number }>`SELECT 1 AS x`)
    ).rejects.toMatchObject({
      code: '40001',
    });
    expect(statements).toBe(1);
  });
});
