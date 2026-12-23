import { expect, test } from 'bun:test';
import { createFailoverSqlClient } from '@pkgs/sql-client-root-shared-ts/failover-sql-client';
import { createFaultInjectingSqlClient } from '@pkgs/sql-client-root-shared-ts/fault-injecting-sql-client';
import { classifyLocalStorageFailure } from '@pkgs/sql-client-root-shared-ts/local-storage-failure';
import {
  STATEMENT_ERRORS,
  STORAGE_FAULTS,
} from '@pkgs/sql-client-root-shared-ts/storage-faults';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { accounts } from './sqlite-fixture';

const all = sql<{
  id: string;
  balance: number;
}>`SELECT id,balance FROM accounts ORDER BY id`;
const deposit = sql<{
  id: string;
}>`UPDATE accounts SET balance=balance+? WHERE id=?`;

test.each(['query', 'run'] as const)(
  'prepared %s storage failure retries the full transaction once with the original isolation',
  async (kind) => {
    using primary = accounts('primary');
    using fallback = accounts('fallback');
    const failing = createFaultInjectingSqlClient(primary.client);
    const db = createFailoverSqlClient({
      primary: failing.client,
      openFallback: () =>
        new Promise((resolve) => {
          resolve(fallback.client);
        }),
    });
    let attempts = 0;
    const rows = await db.transaction(async (tx) => {
      attempts++;
      await tx.run(sql`UPDATE accounts SET balance=balance+10`);
      if (attempts === 1) failing.failNextCallWith(STORAGE_FAULTS.io());
      if (kind === 'run') await tx.prepare(deposit).run([5, 'fallback']);
      return tx.transaction((nested) => nested.prepare(all).query());
    }, 'read-committed');
    expect(rows).toEqual([
      { id: 'fallback', balance: kind === 'run' ? 515 : 510 },
    ]);
    expect(attempts).toBe(2);
    expect(primary.modes).toEqual(['read-committed']);
    expect(fallback.modes).toEqual(['read-committed']);
    expect(failing.disconnects()).toBe(1);
  }
);

test('caller failures and actual constraints roll back without switching or probing storage', async () => {
  using primary = accounts('primary');
  const faulty = createFaultInjectingSqlClient(primary.client);
  const db = createFailoverSqlClient({
    primary: faulty.client,
    openFallback: () => Promise.reject(new Error('unexpected fallback')),
  });
  const businessError = STORAGE_FAULTS.quota();
  await expect(
    db.transaction(async (tx) => {
      await tx.run(sql`UPDATE accounts SET balance=200`);
      throw businessError;
    })
  ).rejects.toBe(businessError);
  await expect(
    db.run(sql`INSERT INTO accounts VALUES ('primary',12)`)
  ).rejects.toThrow(/unique/i);
  expect(faulty.calls()).toBe(3);
  expect(await db.query(all)).toEqual([{ id: 'primary', balance: 500 }]);
  expect(db.failedOver()).toBe(false);
});

test('concurrent failures share one prepared fallback and rebind existing statements across resets', async () => {
  using primary = accounts('primary');
  using fallback = accounts('fallback');
  using reset = accounts('reset');
  const faulty = createFaultInjectingSqlClient(primary.client);
  let opens = 0;
  let prepares = 0;
  const errors: unknown[] = [];
  const hook = new Error('telemetry busy');
  const db = createFailoverSqlClient({
    primary: faulty.client,
    openFallback: () =>
      new Promise((resolve) => {
        resolve(++opens === 1 ? fallback.client : reset.client);
      }),
    prepareFallback: async (client) => {
      prepares++;
      await client.run(sql`UPDATE accounts SET balance=100`);
    },
    onFailover: () => {
      throw hook;
    },
    onFailoverHookError: (e) => errors.push(e),
  });
  const read = db.prepare(all);
  const update = db.prepare(deposit);
  let notices = 0;
  const stop = db.onChanged?.(() => {
    notices++;
  });
  faulty.notifyChanged();
  await update.run([10, 'primary']);
  expect(await read.query()).toEqual([{ id: 'primary', balance: 510 }]);
  faulty.breakWith(STORAGE_FAULTS.unrecognised);
  const reads = await Promise.all(
    Array.from({ length: 16 }, () => read.query())
  );
  expect(reads).toEqual(
    Array.from({ length: 16 }, () => [{ id: 'fallback', balance: 100 }])
  );
  faulty.notifyChanged();
  stop?.();
  expect(notices).toBe(1);
  expect(opens).toBe(1);
  expect(errors).toEqual([hook]);
  await update.run([7, 'fallback']);
  expect(await read.query()).toEqual([{ id: 'fallback', balance: 107 }]);
  await db.resetDatabase?.();
  expect(await read.query()).toEqual([{ id: 'reset', balance: 100 }]);
  expect(prepares).toBe(2);
  expect(faulty.disconnects()).toBe(1);
});

test('a fallback that fails preparation closes before later recovery and a healthy unknown error is not replayed', async () => {
  using primary = accounts('primary');
  using first = accounts('first');
  using retry = accounts('retry');
  const failing = createFaultInjectingSqlClient(primary.client);
  const failed = createFaultInjectingSqlClient(first.client);
  let attempts = 0;
  const db = createFailoverSqlClient({
    primary: failing.client,
    openFallback: () =>
      new Promise((resolve) => {
        resolve(++attempts === 1 ? failed.client : retry.client);
      }),
    prepareFallback: () =>
      attempts === 1
        ? Promise.reject(new Error('bootstrap failed'))
        : Promise.resolve(),
  });
  const unknown = STORAGE_FAULTS.unrecognised();
  failing.failNextCallWith(unknown);
  await expect(db.query(all)).rejects.toBe(unknown);
  expect(failing.calls()).toBe(2);
  failing.breakWith(STORAGE_FAULTS.full);
  await expect(db.query(all)).rejects.toThrow('bootstrap failed');
  expect(failed.disconnects()).toBe(1);
  expect(db.failedOver()).toBe(false);
  expect(await db.query(all)).toEqual([{ id: 'retry', balance: 500 }]);
});

test('closing during failover discards a late database and reconnects the current generation', async () => {
  using primary = accounts('primary');
  using late = accounts('late');
  using recovered = accounts('recovered');
  const faulty = createFaultInjectingSqlClient(primary.client);
  const delayed = createFaultInjectingSqlClient(late.client);
  const started = Promise.withResolvers<undefined>();
  const ready = Promise.withResolvers<undefined>();
  let opens = 0;
  const db = createFailoverSqlClient({
    primary: faulty.client,
    openFallback: async () => {
      if (++opens !== 1) return recovered.client;
      started.resolve(undefined);
      await ready.promise;
      return delayed.client;
    },
  });
  faulty.breakWith(STORAGE_FAULTS.leaderLost);
  const result = db.query(all);
  await started.promise;
  await Promise.all([db.disconnect(), db.disconnect()]);
  ready.resolve(undefined);
  await expect(result).rejects.toThrow('closed');
  expect(delayed.disconnects()).toBe(1);
  await expect(db.query(all)).rejects.toThrow('closed');
  await db.connect();
  expect(await db.query(all)).toEqual([{ id: 'recovered', balance: 500 }]);
});

test('a hung storage deadline fails over once and fallback constraints are never retried', async () => {
  using primary = accounts('primary');
  using fallback = accounts('fallback');
  const faulty = createFaultInjectingSqlClient(primary.client);
  let expire: () => void = () => {
    throw new Error('timer missing');
  };
  const reasons: unknown[] = [];
  const db = createFailoverSqlClient({
    primary: faulty.client,
    deadline: {
      ms: 750,
      timers: {
        setTimeout: (fn, ms) => {
          expect(ms).toBe(750);
          expire = fn;
          return 1;
        },
        clearTimeout: () => {},
      },
    },
    openFallback: (reason) =>
      new Promise((resolve) => {
        reasons.push(reason);
        resolve(fallback.client);
      }),
  });
  await db.connect();
  faulty.hang();
  const result = db.query(all);
  expire();
  expect(await result).toEqual([{ id: 'fallback', balance: 500 }]);
  expect(reasons).toMatchObject([{ name: 'RpcTimeoutError' }]);
  await expect(db.run(sql`UPDATE accounts SET balance=-1`)).rejects.toThrow(
    /check/i
  );
  expect(reasons).toHaveLength(1);
});

test('storage and statement evidence is classified separately even for opaque worker errors', () => {
  for (const [key, make] of Object.entries(STORAGE_FAULTS))
    expect(classifyLocalStorageFailure(make())).toBe(
      key === 'unrecognised' ? 'unknown' : 'storage'
    );
  for (const message of Object.values(STATEMENT_ERRORS))
    expect(classifyLocalStorageFailure(message)).toBe('statement');
  const bad = {
    toString() {
      throw new Error('cannot read');
    },
  };
  expect(classifyLocalStorageFailure(bad)).toBe('unknown');
  const err = Object.defineProperty(new Error('bad'), 'code', {
    get() {
      throw new Error('locked');
    },
  });
  expect(classifyLocalStorageFailure(err)).toBe('unknown');
});

test('an error object used by a caller does not suppress a later physical failure', async () => {
  using primary = accounts('primary');
  using fallback = accounts('fallback');
  const faulty = createFaultInjectingSqlClient(primary.client);
  const db = createFailoverSqlClient({
    primary: faulty.client,
    openFallback: () =>
      new Promise((resolve) => {
        resolve(fallback.client);
      }),
  });
  const loss = STORAGE_FAULTS.io();
  await expect(db.transaction(() => Promise.reject(loss))).rejects.toBe(loss);
  faulty.failNextCallWith(loss);
  expect(await db.query(all)).toEqual([{ id: 'fallback', balance: 500 }]);
});

test('synchronous prepare failure is attributed to storage and retries a snapshot on the fallback', async () => {
  using primary = accounts('primary');
  using fallback = accounts('fallback');
  primary.client.prepare = () => {
    throw STORAGE_FAULTS.notADatabase();
  };
  const db = createFailoverSqlClient({
    primary: primary.client,
    openFallback: () =>
      new Promise((resolve) => {
        resolve(fallback.client);
      }),
  });
  expect(
    await db.transaction(async (tx) => {
      return tx.prepare(all).query();
    }, 'read-only-snapshot')
  ).toEqual([{ id: 'fallback', balance: 500 }]);
  expect(fallback.modes).toEqual(['read-only-snapshot']);
});

test('prepared handles rebind when primary reset replaces the underlying database', async () => {
  using primary = accounts('before');
  using replacement = accounts('after');
  let backend = primary.client;
  const db = createFailoverSqlClient({
    primary: {
      ...primary.client,
      prepare: (q) => backend.prepare(q),
      resetDatabase: () =>
        new Promise<void>((resolve) => {
          backend = replacement.client;

          resolve();
        }),
    },
    openFallback: () => Promise.reject(new Error('unexpected failover')),
  });
  const read = db.prepare(all);
  expect(await read.query()).toEqual([{ id: 'before', balance: 500 }]);
  await db.resetDatabase?.();
  expect(await read.query()).toEqual([{ id: 'after', balance: 500 }]);
});
test('ordinary transaction reads preserve storage error attribution', async () => {
  using primary = accounts('primary');
  using fallback = accounts('fallback');
  const faulty = createFaultInjectingSqlClient(primary.client);
  const db = createFailoverSqlClient({
    primary: faulty.client,
    openFallback: () =>
      new Promise((resolve) => {
        resolve(fallback.client);
      }),
  });
  const rows = await db.transaction(async (tx) => {
    if (!db.failedOver()) faulty.failNextCallWith(STORAGE_FAULTS.io());
    return tx.query(all);
  }, 'read-only-snapshot');
  expect(rows).toEqual([{ id: 'fallback', balance: 500 }]);
});

test('a failed primary reset switches once and a failed replacement preserves the working fallback', async () => {
  using primary = accounts('primary');
  using fallback = accounts('fallback');
  using replacement = accounts('replacement');
  const disk = createFaultInjectingSqlClient(primary.client);
  const memory = createFaultInjectingSqlClient(fallback.client);
  const failure = STORAGE_FAULTS.io();
  const reasons: unknown[] = [];
  const pending = new Set<unknown>();
  const db = createFailoverSqlClient({
    primary: disk.client,
    deadline: {
      ms: 500,
      timers: {
        setTimeout: (fn) => {
          pending.add(fn);
          return fn;
        },
        clearTimeout: (handle) => {
          expect(pending.delete(handle)).toBe(true);
        },
      },
    },
    openFallback: (reason) =>
      new Promise((resolve) => {
        reasons.push(reason);
        if (reasons.length === 2) throw new Error('replacement unavailable');
        resolve(reasons.length === 1 ? memory.client : replacement.client);
      }),
  });
  const read = db.prepare(all);
  await db.resetDatabase?.();
  expect(disk.resets()).toBe(1);
  expect(db.failedOver()).toBe(false);
  expect(await read.query()).toEqual([{ id: 'primary', balance: 500 }]);
  disk.failNextCallWith(failure);
  await db.resetDatabase?.();
  expect(pending.size).toBe(0);
  expect(disk.resets()).toBe(2);
  expect(disk.disconnects()).toBe(1);
  expect(reasons).toEqual([failure]);
  expect(db.failedOver()).toBe(true);
  await db.run(sql`UPDATE accounts SET balance=415`);
  await expect(db.resetDatabase?.()).rejects.toThrow('replacement unavailable');
  expect(memory.disconnects()).toBe(0);
  expect(await read.query()).toEqual([{ id: 'fallback', balance: 415 }]);
  await db.disconnect();
  await expect(read.query()).rejects.toThrow('closed');
  await db.resetDatabase?.();
  expect(await read.query()).toEqual([{ id: 'replacement', balance: 500 }]);
  expect(reasons).toEqual([failure, undefined, undefined]);
  expect(disk.resets()).toBe(2);
});
