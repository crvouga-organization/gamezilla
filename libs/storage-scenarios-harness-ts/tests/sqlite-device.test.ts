import { expect, test } from 'bun:test';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSqliteDevice } from '../src/sqlite-device';

const NAMES = sql<{ name: string }>`SELECT name FROM notes ORDER BY name`;

const switchOn = () =>
  createSqliteDevice(
    async (client) => {
      await client.run(sql`CREATE TABLE notes (name text PRIMARY KEY)`);
      await client.run(sql`INSERT INTO notes (name) VALUES ('a'), ('b')`);
    },
    (task) => {
      setImmediate(task);
    }
  );

test('a device that starts again can change old rows and then add new ones', async () => {
  const device = switchOn();
  await device.restart();
  const client = await device.current().client;
  await client.run(sql`UPDATE notes SET name = 'c' WHERE name = 'a'`);
  await client.run(sql`INSERT INTO notes (name) VALUES ('d')`);
  expect(await client.query(NAMES)).toEqual([
    { name: 'b' },
    { name: 'c' },
    { name: 'd' },
  ]);
});

test('a device that stops during a transaction keeps nothing of it', async () => {
  const device = switchOn();
  const before = await device.current().client;
  const { promise: isUnderWay, resolve: goOn } = Promise.withResolvers<void>();
  const interrupted = before.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO notes (name) VALUES ('half')`);
    goOn();
    await tx.run(sql`INSERT INTO notes (name) VALUES ('done')`);
  });
  await isUnderWay;
  const restarted = device.restart();
  await expect(interrupted).rejects.toThrow('switched off');
  await restarted;
  expect(await device.committed((client) => client.query(NAMES))).toEqual([
    { name: 'a' },
    { name: 'b' },
  ]);
  await expect(
    before.run(sql`INSERT INTO notes (name) VALUES ('late')`)
  ).rejects.toThrow('switched off');
});

test('nothing that a failed transaction had issued stays', async () => {
  const device = switchOn();
  const client = await device.current().client;
  device.failStatement(1);
  await expect(
    client.transaction((tx) =>
      Promise.all([
        tx.run(sql`INSERT INTO notes (name) VALUES ('first')`),
        tx.run(sql`INSERT INTO notes (name) VALUES ('second')`),
      ])
    )
  ).rejects.toThrow('disk I/O error');
  await client.run(sql`INSERT INTO notes (name) VALUES ('next')`);
  expect(await client.query(NAMES)).toEqual([
    { name: 'a' },
    { name: 'b' },
    { name: 'next' },
  ]);
});

test('a transaction inside a transaction belongs to the outer one', async () => {
  const client = await switchOn().current().client;
  await expect(
    client.transaction(async (outer) => {
      await outer.transaction((inner) =>
        inner.run(sql`INSERT INTO notes (name) VALUES ('inner')`)
      );
      throw new Error('the outer transaction gives up');
    })
  ).rejects.toThrow('the outer transaction gives up');
  expect(await client.query(NAMES)).toEqual([{ name: 'a' }, { name: 'b' }]);
});

test('a transaction that never ends is reported instead of waited for', async () => {
  const device = switchOn();
  const client = await device.current().client;
  expect(await device.isLocked()).toBe(false);
  void client.transaction(() => client.run(sql`DELETE FROM notes`));
  await new Promise<void>((done) => {
    setImmediate(done);
  });
  expect(await device.isLocked()).toBe(true);
});
