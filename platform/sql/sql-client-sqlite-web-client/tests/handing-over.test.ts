import { describe, expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';
import { createOwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import {
  createSharedWorkerTransport,
  type WebSqlTransport,
} from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import sql from '@platform/sql-shared/sql';
import {
  type FakeBrowser,
  installFakeBrowser,
  outcomeOf,
  passTime,
  settle,
} from './fake-browser';

const KINDS = ['shared worker', 'leader election'] as const;

const insert = (id: number) => ({
  sql: 'INSERT INTO moves (id) VALUES (?)',
  values: [id],
});
const EVERYTHING = { sql: 'SELECT id FROM moves ORDER BY rowid', values: [] };

async function openStore() {
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id INTEGER)`);
  return client;
}

function openPages(browser: FakeBrowser, kind: (typeof KINDS)[number]) {
  const store = openStore();
  const logger = createNoopLogger();
  const { timers } = browser;
  let count = 0;
  const createRuntime = () =>
    createOwnerRuntime({
      dbName: 'app',
      timers,
      logger,
      createOwner: () => ({
        open: () => store,
        close: () => Promise.resolve(),
        release: () => undefined,
        resetStore: () => Promise.resolve(),
      }),
    });
  return async (): Promise<WebSqlTransport> => {
    count += 1;
    const page =
      kind === 'shared worker'
        ? createSharedWorkerTransport({
            dbName: 'app',
            timers,
            logger,
            workerUrl: '/db-host-shared-worker.js',
            createOwnerRuntimeFn: createRuntime,
          })
        : createLeaderTransport({
            dbName: 'app',
            timers,
            tabId: `page-${count}`,
            createOwnerRuntime: createRuntime,
          });
    await page.connect();
    await settle();
    return page;
  };
}

async function beginIn(page: WebSqlTransport): Promise<string> {
  const begun = await page.request('beginTx', {});
  if (typeof begun !== 'object' || begun === null || !('txId' in begun))
    throw new Error('no transaction was opened');
  return String(begun.txId);
}

describe.each(KINDS)('a page that hands the database over, with %s', (kind) => {
  // regression: switching-tabs-failed-saves-of-other-tabs
  test('loses no request of the others and repeats none', async () => {
    using browser = installFakeBrowser();
    const open = openPages(browser, kind);
    const owner = await open();
    const next = await open();
    const third = await open();
    const before = outcomeOf(next.request('run', insert(1)));
    void owner.handOver();
    const during = [
      outcomeOf(next.request('run', insert(2))),
      outcomeOf(third.request('run', insert(3))),
      outcomeOf(third.request('query', EVERYTHING)),
    ];
    await settle();
    await settle();
    expect([owner, next, third].map((page) => page.isOwner())).toEqual([
      false,
      true,
      false,
    ]);
    expect(before.value).toMatchObject({ changes: 1 });
    expect(during.map(({ value }) => value)).toEqual([
      expect.objectContaining({ changes: 1 }),
      expect.objectContaining({ changes: 1 }),
      expect.arrayContaining([{ id: 3 }]),
    ]);
    expect(await third.request('query', EVERYTHING)).toBeArrayOfSize(3);
  });

  test('keeps its word when it is closed: untouched requests go on', async () => {
    using browser = installFakeBrowser();
    const open = openPages(browser, kind);
    const owner = await open();
    const next = await open();
    const save = outcomeOf(next.request('run', insert(1)));
    owner.leaveOnUnload();
    await settle();
    await settle();
    expect(next.isOwner()).toBe(true);
    expect(save.value).toMatchObject({ changes: 1 });
  });
});

describe.each(KINDS)(
  'a transaction in the way of a hand-over, with %s',
  (kind) => {
    test('ends first', async () => {
      using browser = installFakeBrowser();
      const open = openPages(browser, kind);
      const owner = await open();
      const next = await open();
      const txId = await beginIn(next);
      void owner.handOver();
      await settle();
      await next.request('txRun', { txId, sql: insert(1) });
      const later = outcomeOf(next.request('run', insert(2)));
      await settle();
      expect(owner.isOwner()).toBe(true);
      expect(later.value).toBe('unanswered');

      await next.request('commitTx', { txId });
      await settle();
      await settle();
      expect(next.isOwner()).toBe(true);
      expect(later.value).toMatchObject({ changes: 1 });
      expect(await next.request('query', EVERYTHING)).toEqual([
        { id: 1 },
        { id: 2 },
      ]);
    });

    test('does not hold it up for ever when nobody ends it', async () => {
      using browser = installFakeBrowser();
      const open = openPages(browser, kind);
      const owner = await open();
      const next = await open();
      await beginIn(next);
      void owner.handOver();
      const save = outcomeOf(next.request('run', insert(1)));
      await passTime(browser, 9_000);
      expect(owner.isOwner()).toBe(true);
      await passTime(browser, 2_000);
      expect(owner.isOwner()).toBe(false);
      expect(save.value).toMatchObject({ changes: 1 });
    });
  }
);
