import { expect, test } from 'bun:test';
import { createEmulatesPostgresSqlClient } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

async function fixture() {
  const bundle = createEmulatesPostgresSqlClient();
  await bundle.sqlClient.connect();
  await bundle.sqlClient.run(sql`CREATE TABLE counter (n INT PRIMARY KEY)`);
  return bundle;
}
const read = sql<{ n: number }>`SELECT n FROM counter`;
const insert = sql<{ n: number }>`INSERT INTO counter VALUES (1)`;

function capture(tx: SqlClient) {
  return { tx, prepared: tx.prepare(read), write: tx.prepare(insert) };
}
for (const mode of ['commit', 'rollback']) {
  test('transaction handles expire after ' + mode, async () => {
    const { sqlClient: db } = await fixture();
    try {
      const captured = Promise.withResolvers<ReturnType<typeof capture>>();
      const task = db.transaction(async (tx) => {
        const handles = await tx.transaction(async (nested) => {
          return capture(nested);
        });
        expect(await handles.prepared.query()).toEqual([]);
        captured.resolve(handles);
        if (mode === 'rollback') throw new Error('abort');
      });
      if (mode === 'rollback') await expect(task).rejects.toThrow('abort');
      else await task;
      const { tx, prepared, write } = await captured.promise;
      await expect(tx.run(insert)).rejects.toThrow('closed');
      await expect(tx.query(read)).rejects.toThrow('closed');
      await expect(tx.transaction(() => Promise.resolve(1))).rejects.toThrow(
        'closed'
      );
      expect(() => tx.prepare(read)).toThrow('closed');
      await expect(prepared.query()).rejects.toThrow('closed');
      await expect(write.run()).rejects.toThrow('closed');
      expect(await db.query(read)).toEqual([]);
    } finally {
      await db.disconnect();
    }
  });
}

test('pool closure drains admitted work and rejects new promise and callback checkouts', async () => {
  const { sqlClient: db, pool } = await fixture();
  const lease = await pool.connect();
  try {
    const pending = pool.query('INSERT INTO counter VALUES (1)');
    let drained = false;
    const closed = pool.end().then(() => {
      drained = true;
    });
    await Promise.resolve();
    expect(drained).toBe(false);
    await expect(pool.query('SELECT 1')).rejects.toThrow('closed');
    await expect(pool.connect()).rejects.toThrow('closed');
    const error = await new Promise<Error | undefined>((resolve) =>
      pool.connect((err) => resolve(err))
    );
    expect(error?.message).toContain('closed');
    expect((await lease.query('SELECT n FROM counter')).rows).toEqual([]);
    lease.release();
    await closed;
    expect((await pending).rowCount).toBe(1);
    expect(pool.totalCount).toBe(0);
    expect(await db.query(read)).toEqual([{ n: 1 }]);
    await pool.end();
  } finally {
    lease.release();
    await db.disconnect();
  }
});

test('a restore cannot swap a live session or run a queued write against another database', async () => {
  const { sqlClient: db, pool } = await fixture();
  const copy = db.exportDatabaseBytes();
  const lease = await pool.connect();
  try {
    expect(() => db.importDatabaseBytes(copy)).toThrow('busy');
    await expect(db.disconnect()).rejects.toThrow('busy');
    const queued = db.transaction(async (tx) => {
      return tx.run(insert);
    });
    lease.release();
    expect(() => db.importDatabaseBytes(copy)).toThrow('busy');
    await queued;
    expect(await db.query(read)).toEqual([{ n: 1 }]);
    db.importDatabaseBytes(copy);
    expect(await db.query(read)).toEqual([]);
    expect((await pool.query('SELECT n FROM counter')).rows).toEqual([]);
  } finally {
    lease.release();
    await db.disconnect();
  }
});
