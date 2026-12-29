// @io-wall-ok timers
import { describe, expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { openBatchFixture } from './sqlite-worker.fixture';

function save(db: Pick<SqlClient, 'run'>, name: string): Promise<unknown> {
  return db.run(sql`INSERT INTO saves (name) VALUES (${name})`);
}

async function createSaves(client: SqlClient): Promise<void> {
  await client.run(
    sql`CREATE TABLE saves (place INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)`
  );
}

async function names(client: SqlClient): Promise<string[]> {
  const rows = await client.query<{ name: string }>(
    sql`SELECT name FROM saves ORDER BY place ASC`
  );
  return rows.map(({ name }) => name);
}

async function openSaves() {
  const fixture = await openBatchFixture();
  await createSaves(fixture.client);
  return fixture;
}

async function holdOpen(client: SqlClient, name: string) {
  const started = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();
  const attempts: string[] = [];
  const done = client.transaction(async (tx) => {
    attempts.push(name);
    await save(tx, name);
    started.resolve();
    await goOn.promise;
  });
  const [outcome] = [Promise.allSettled([done])];
  await started.promise;
  return { attempts, outcome, goOn: () => goOn.resolve() };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await Bun.sleep(0);
}

const RELEASED: PromiseRejectedResult = {
  status: 'rejected',
  reason: new Error('SQLite page released'),
};

// regression: waiting-work-reopened-a-database-that-was-let-go
describe('a page that lets go of its database', () => {
  test('refuses at once what still waits, and does not open the database again', async () => {
    const { client } = await openSaves();
    const running = await holdOpen(client, 'transaction 1');
    const waiting = Promise.allSettled([
      client.transaction((tx) => save(tx, 'transaction 2')),
      save(client, 'save 3'),
      client
        .prepare(sql<{ name: string }>`INSERT INTO saves (name) VALUES (${''})`)
        .run(['save 4']),
    ]);
    const gone = client.disconnect();
    expect(await waiting).toEqual([RELEASED, RELEASED, RELEASED]);
    running.goOn();
    await Promise.all([gone, running.outcome]);
    await settle();
    expect(client.isOwner()).toBe(false);
  });

  test('does not try an interrupted transaction again', async () => {
    const { client } = await openSaves();
    const interrupted = await holdOpen(client, 'transaction 1');
    await client.transaction(
      (tx) => save(tx, 'urgent 2'),
      'foreground-local-write'
    );
    const gone = client.disconnect();
    interrupted.goOn();
    expect(await interrupted.outcome).toMatchObject([{ status: 'rejected' }]);
    await gone;
    await settle();
    expect(interrupted.attempts).toEqual(['transaction 1']);
    expect(client.isOwner()).toBe(false);
  });

  test('opens it again for what is asked afterwards', async () => {
    const { client } = await openSaves();
    await client.disconnect();
    await createSaves(client);
    await save(client, 'save 1');
    expect(await names(client)).toEqual(['save 1']);
    await client.disconnect();
  });
});

// regression: waiting-work-reopened-a-database-that-was-let-go
test('nothing that waited is written into the database that was emptied', async () => {
  const { client } = await openSaves();
  const running = await holdOpen(client, 'transaction 1');
  const waiting = Promise.allSettled([
    client.transaction((tx) => save(tx, 'transaction 2')),
    save(client, 'save 3'),
  ]);
  const emptied = client.resetDatabase();
  expect(await waiting).toEqual([RELEASED, RELEASED]);
  running.goOn();
  await Promise.all([emptied, running.outcome]);
  await createSaves(client);
  await save(client, 'save 4');
  expect(await names(client)).toEqual(['save 4']);
  await client.disconnect();
});
