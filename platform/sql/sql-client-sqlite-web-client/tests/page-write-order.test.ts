import { expect, test } from 'bun:test';
import type { Timers } from '@platform/clock-shared/types';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createOwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import { createMemorySqlOwner } from '@platform/sql-client-sqlite-web-shared/memory-sql-owner';
import type {
  RpcOp,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import { responseTxId } from '@platform/sql-client-sqlite-web-shared/rpc';
import sql from '@platform/sql-shared/sql';
import { settle } from './fake-browser';
import { insertRow, openBatchFixture } from './sqlite-worker.fixture';

type Fixture = Awaited<ReturnType<typeof openBatchFixture>>;

async function savedIds({ client }: Fixture): Promise<readonly number[]> {
  const rows = await client.query<{ label: string }>(
    sql`SELECT label FROM batch_rows ORDER BY place ASC`
  );
  return rows.map(({ label }) => Number(label.split(' ').at(-1)));
}

async function openPage() {
  const fixture = await openBatchFixture();
  const { client } = fixture;
  const createTable = () =>
    client.run(
      sql`CREATE TABLE batch_rows (place INTEGER PRIMARY KEY AUTOINCREMENT, id INTEGER, label TEXT)`
    );
  await client.run(sql`DROP TABLE batch_rows`);
  await createTable();
  const save = (id: number) => client.run(insertRow(id));
  const saveTogether = (id: number, meanwhile?: () => Promise<void>) =>
    client.transaction(async (tx) => {
      await tx.run(insertRow(id));
      await meanwhile?.();
    });
  const saveUrgently = (id: number) =>
    client.transaction((tx) => tx.run(insertRow(id)), 'foreground-local-write');
  return {
    client,
    createTable,
    save,
    saveTogether,
    saveUrgently,
    ids: () => savedIds(fixture),
    [Symbol.asyncDispose]: () => client.disconnect(),
  };
}

function blockedOnce() {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  return {
    started: started.promise,
    release: release.resolve,
    meanwhile: async () => {
      started.resolve();
      await release.promise;
    },
  };
}

// regression: sqlite-save-overtakes-queued-transaction
test('a save takes effect after every transaction that the page asked for before it', async () => {
  await using page = await openPage();
  const prepared = page.client.prepare(
    sql<
      Record<string, never>
    >`INSERT INTO batch_rows (id, label) VALUES (5, 'row 5')`
  );
  await prepared.query([]).catch(() => undefined);
  await page.client.run(sql`DELETE FROM batch_rows`);
  await Promise.all([
    page.saveTogether(1),
    page.saveTogether(2),
    page.save(3),
    page.saveTogether(4),
    prepared.run(),
    page.save(6),
  ]);
  expect(await page.ids()).toEqual([1, 2, 3, 4, 5, 6]);
});

// regression: sqlite-save-overtakes-preempted-transaction
test('a save waits for a transaction that an urgent change interrupted', async () => {
  await using page = await openPage();
  const blocked = blockedOnce();
  const first = page.saveTogether(1, blocked.meanwhile);
  await blocked.started;
  const urgent = page.saveUrgently(2);
  const last = page.save(3);
  await urgent;
  expect(await page.ids()).toEqual([2]);
  blocked.release();
  await Promise.all([first, last]);
  expect(await page.ids()).toEqual([2, 1, 3]);
});

test('an urgent change does not overtake a save that waits for a transaction', async () => {
  await using page = await openPage();
  const blocked = blockedOnce();
  const first = page.saveTogether(1, blocked.meanwhile);
  await blocked.started;
  const save = page.save(2);
  const urgent = page.saveUrgently(3);
  blocked.release();
  await Promise.all([first, save, urgent]);
  expect(await page.ids()).toEqual([1, 2, 3]);
});

test('work that still waits when the page lets go of the database is refused at once and does not reopen it', async () => {
  await using page = await openPage();
  const blocked = blockedOnce();
  void page.saveTogether(1, blocked.meanwhile).catch(() => undefined);
  await blocked.started;
  const waiting = Promise.allSettled([page.saveTogether(2), page.save(3)]);
  await page.client.disconnect();
  for (const answer of await waiting)
    expect(answer).toMatchObject({
      status: 'rejected',
      reason: { message: 'SQLite page released' },
    });
  blocked.release();
  await settle();
  expect(page.client.isOwner()).toBe(false);
});

// regression: sqlite-interrupted-transaction-returns-after-its-page-let-go
test.each([
  ['lets go of', 'disconnect'],
  ['empties', 'resetDatabase'],
] as const)(
  'a transaction that an urgent change interrupted is given up when its page %s the database',
  async (_what, letGo) => {
    await using page = await openPage();
    const blocked = blockedOnce();
    const interrupted = Promise.allSettled([
      page.saveTogether(1, blocked.meanwhile),
    ]);
    await blocked.started;
    await page.saveUrgently(2);
    const done = page.client[letGo]();
    blocked.release();
    expect(await interrupted).toMatchObject([
      { status: 'rejected', reason: { message: 'SQLite page released' } },
    ]);
    await done;
    await page.createTable();
    await page.save(3);
    expect(await page.ids()).toEqual([3]);
  }
);

const parkedTimers: Timers = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

// regression: sqlite-abandoned-preempted-transaction-blocks-its-page
test('a page is answered after another page interrupted a transaction that it then gave up', async () => {
  const logger = createNoopLogger();
  const owner = createOwnerRuntime({
    dbName: 'pages',
    timers: parkedTimers,
    logger,
    createOwner: () => createMemorySqlOwner({ dbName: 'pages', logger }),
  });
  await owner.open();
  const askAs =
    (origin: string) =>
    (op: RpcOp, payload: RpcRequest['payload']): Promise<RpcResponse> =>
      owner.handleRequest({ id: op, dbName: 'pages', op, payload, origin });
  const [ask, askElsewhere] = [askAs('page'), askAs('another page')];
  const begin = async (page: typeof ask, priority?: 'foreground') => {
    const txId = responseTxId(
      await page('beginTx', priority === undefined ? {} : { priority })
    );
    if (txId === undefined) throw new Error('no transaction');
    return txId;
  };
  const read = { sql: 'SELECT 1 AS one', values: [] };
  try {
    const givenUp = await begin(ask);
    const urgent = await begin(askElsewhere, 'foreground');
    await askElsewhere('commitTx', { txId: urgent });
    expect(await ask('rollbackTx', { txId: givenUp })).toMatchObject({
      ok: false,
    });
    const answers = Promise.all([ask('query', read), ask('run', read)]);
    expect(
      await Promise.race([answers, settle().then(() => 'unanswered')])
    ).toMatchObject([{ ok: true }, { ok: true }]);
  } finally {
    await owner.close();
  }
});
