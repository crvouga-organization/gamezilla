// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { ensurePostgresSchema } from '@pkgs/sql-client-postgres-shared-ts/ensure-schema';
import {
  pgQueryRows,
  readLastInsertRowid,
} from '@pkgs/sql-client-postgres-shared-ts/impl-pg-shared';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql, { raw } from '@pkgs/sql-root-shared-ts/sql';
import { scope, session } from './pg-session';

const balances = sql<
  Record<string, number>
>`SELECT * FROM balances ORDER BY id`;
const add = raw<Record<string, number>>(
  'INSERT INTO balances VALUES (?,?) RETURNING id'
);
for (const pool of [false, true]) {
  const driver = pool ? 'pool' : 'dedicated session';
  test(`${driver} preserves prepared values, pins the schema and rolls back failed transfers`, async () => {
    using f = session({ pool, pin: true });
    const { db, calls } = f;
    await db.connect();
    await ensurePostgresSchema(db, scope);
    await ensurePostgresSchema(db, createPostgresDbScope('public'));
    expect(await db.prepare(add).run([5, 50])).toEqual({
      changes: 1,
      lastInsertRowid: 5,
    });
    const lookup = db.prepare(
      raw<Record<string, number>>('SELECT amount FROM balances WHERE id=?')
    );
    expect(await lookup.query([5])).toEqual([{ amount: 50 }]);
    expect(
      (await db.run(sql`UPDATE balances SET amount=amount+1`)).changes
    ).toBe(1);
    const tx = await db.transaction(async (tx) => {
      await tx.prepare(add).run([8, 90]);
      await tx.transaction(async (inner) => {
        expect(inner).toBe(tx);
        await inner.run(sql`UPDATE balances SET amount=amount-1 WHERE id=5`);
      });
      return tx;
    }, 'read-committed');
    await expect(tx.prepare(add).run([12, 20])).rejects.toThrow(
      'already ended'
    );
    await expect(
      db.transaction(async (tx) => {
        await tx.run(sql`UPDATE balances SET amount=amount+40 WHERE id=5`);
        await tx
          .prepare(
            raw<Record<string, number>>(
              'UPDATE balances SET amount=amount-? WHERE id=?'
            )
          )
          .run([100, 8]);
      })
    ).rejects.toThrow(/CHECK/);
    expect(await db.query(balances)).toEqual([
      { id: 5, amount: 50 },
      { id: 8, amount: 90 },
    ]);
    expect(calls).toContain('BEGIN ISOLATION LEVEL READ COMMITTED');
    expect(calls).toContain('SET LOCAL search_path TO "billing"');
    expect(calls).toContain('ROLLBACK');
    if (pool)
      expect(f.releases).toHaveLength(
        calls.filter((c) => c.startsWith('BEGIN')).length
      );
    await db.disconnect();
  });
  test(`${driver} preserves statement and rollback errors and discards a broken lease`, async () => {
    const rollbackError = new Error('connection lost');
    using f = session({ pool, rollbackError });
    const original = new Error('reject transfer');
    const failure = await f.db
      .transaction(async (tx) => {
        await tx.run(sql`INSERT INTO balances VALUES (42,500)`);
        throw original;
      })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure instanceof AggregateError && failure.errors).toEqual([
      original,
      rollbackError,
    ]);
    if (pool) expect(f.releases).toEqual([true]);
  });
}

for (const variant of ['pool', 'dedicated', 'pipeline', 'scheduled']) {
  test(`${variant} reports aborted COMMIT after the caller catches a constraint failure`, async () => {
    using f = session({
      pool: variant === 'pool',
      pipeline: variant === 'pipeline' || variant === 'scheduled',
    });
    await expect(
      f.db.transaction(async (tx) => {
        await tx.run(sql`INSERT INTO balances VALUES (3,500)`);
        await expect(
          tx.run(sql`INSERT INTO balances VALUES (3,600)`)
        ).rejects.toThrow(/UNIQUE/);
        if (variant === 'scheduled')
          expect(schedulePipelinedCommit(tx)).toBe(true);
        return 'committed';
      })
    ).rejects.toThrow('rolled back');
    expect(await f.db.query(balances)).toEqual([]);
  });
}

test('a transaction drains a preceding read and blocks other session users until commit', async () => {
  const gate = Promise.withResolvers<void>();
  const inTransaction = Promise.withResolvers<void>();
  const commit = Promise.withResolvers<void>();
  using f = session({
    onQuery: async (text) => {
      if (text === 'SELECT 4') await gate.promise;
    },
  });
  const first = f.db.query(sql<Record<string, number>>`SELECT 4`);
  const transaction = f.db.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO balances VALUES (8,60)`);
    inTransaction.resolve();
    await commit.promise;
  });
  const read = f.db.query(balances);
  await Promise.resolve();
  expect(f.calls).toEqual(['SELECT 4']);
  gate.resolve();
  await first;
  await inTransaction.promise;
  expect(f.calls).not.toContain(balances.sql);
  commit.resolve();
  await transaction;
  expect(await read).toEqual([{ id: 8, amount: 60 }]);
  expect(f.calls.slice(-2)).toEqual(['COMMIT', balances.sql]);
});

test('RETURNING id never fabricates a rounded, fractional or partial identifier', () => {
  for (const id of [1, 1n, '1']) expect(readLastInsertRowid([{ id }])).toBe(1);
  for (const id of [
    1.5,
    9007199254740992,
    9223372036854775807n,
    '9223372036854775807',
    '12a-123',
    '4.1',
    null,
  ])
    expect(readLastInsertRowid([{ id }])).toBe(0);
});

test('int8 metadata survives reserved column names and preserves textual identifiers', () => {
  const row = { ['__proto__']: '-18', id: '9223372036854775807', name: '012' };
  const fields = ['__proto__', 'id'].map((name) => ({ name, dataTypeID: 20 }));
  expect(
    JSON.stringify(pgQueryRows({ rows: [row], rowCount: 1, fields }))
  ).toBe('[{"__proto__":-18,"id":"9223372036854775807","name":"012"}]');
});

test('a rejected pipelined BEGIN cannot execute callback effects or autocommit writes', async () => {
  const failed = new Error('failed BEGIN');
  using f = session({
    pipeline: true,
    onQuery: async (text) => {
      if (text.startsWith('BEGIN')) throw failed;
    },
  });
  let called = false;
  await expect(
    f.db.transaction(async (tx) => {
      called = true;
      await tx.run(sql`INSERT INTO balances VALUES (1,100)`);
    })
  ).rejects.toBe(failed);
  expect(await f.db.query(balances)).toEqual([]);
  expect(called).toBe(false);
  expect(f.calls).toEqual(['BEGIN ISOLATION LEVEL SERIALIZABLE', balances.sql]);
});

test('a failed rollback blocks queued and future statements on the uncertain session', async () => {
  using f = session({ rollbackError: new Error('disconnected') });
  const failed = f.db.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO balances VALUES (1,100)`);
    throw new Error('cancel');
  });
  const read = f.db.query(balances);
  await expect(failed).rejects.toBeInstanceOf(AggregateError);
  await expect(read).rejects.toBeInstanceOf(AggregateError);
  await expect(f.db.transaction(async () => 42)).rejects.toBeInstanceOf(
    AggregateError
  );
  expect(f.calls.at(-1)).toBe('ROLLBACK');
});

// regression: unawaited-statement-stops-server
test('a statement nobody waits for is reported once, by its transaction', async () => {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', note);
  try {
    const aborted = new Error('current transaction is aborted');
    using f = session({
      onQuery: async (text) => {
        if (text.startsWith('SELECT')) throw aborted;
      },
    });
    await expect(
      f.db.transaction(async (tx) => {
        void tx.query(balances);
        void tx.run(sql`INSERT INTO balances VALUES (1,-100)`);
        await tx.query(balances);
      })
    ).rejects.toBe(aborted);
    await Bun.sleep(0);
    expect(unhandled).toEqual([]);
  } finally {
    process.off('unhandledRejection', note);
  }
});
