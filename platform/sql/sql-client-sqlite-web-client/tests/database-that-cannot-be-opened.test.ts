import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import sql from '@platform/sql-shared/sql';
import {
  type FakeBrowser,
  installFakeBrowser,
  outcomeOf,
  passTime,
} from './fake-browser';

function tabsOnAFullDisk({ timers }: FakeBrowser) {
  const opened = { count: 0 };
  const openTab = () =>
    createWebSqlClient('app', {
      timers,
      logger: createNoopLogger(),
      wipeChannel: 'app-wipe',
      forceLeaderElection: true,
      createOwner: () => ({
        open: () => {
          opened.count += 1;
          return Promise.reject(new Error('the disk is full'));
        },
        close: () => Promise.resolve(),
        release: () => undefined,
        resetStore: () => Promise.resolve(),
      }),
    });
  return { tabs: [openTab(), openTab(), openTab()], opened };
}

// regression: a-full-disk-started-dozens-of-workers
test('every request hears why the database cannot be opened, and each tab tried once', async () => {
  using browser = installFakeBrowser();
  const { tabs, opened } = tabsOnAFullDisk(browser);
  const asked = tabs.flatMap((tab) => [
    outcomeOf(tab.query(sql<{ readonly one: number }>`SELECT 1 AS one`)),
    outcomeOf(tab.run(sql`DELETE FROM notes`)),
    outcomeOf(tab.transaction((tx) => tx.run(sql`DELETE FROM notes`))),
  ]);
  await passTime(browser, 900, 25);
  expect(asked.map(({ value }) => value)).toEqual(
    asked.map(() => expect.objectContaining({ message: 'the disk is full' }))
  );
  expect(opened.count).toBe(tabs.length);
});
