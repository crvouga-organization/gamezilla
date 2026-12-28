import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { createSharedWorkerTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import {
  fakeOwnerRuntime,
  installFakeBrowser,
  outcomeOf,
  settle,
} from './fake-browser';

const statement = (value: number) => ({ sql: 'SELECT ?', values: [value] });

// regression: sqlite-opening-leader-ignores-other-pages
test('a leading page that still opens the file answers the others once it is open', async () => {
  using browser = installFakeBrowser();
  const opened = Promise.withResolvers<void>();
  const openPage = (tabId: string) =>
    createLeaderTransport({
      dbName: 'app',
      tabId,
      timers: browser.timers,
      createOwnerRuntime: () =>
        fakeOwnerRuntime({
          open: () => opened.promise,
          handleRequest: async ({ id }) => {
            await opened.promise;
            return { id, ok: true, result: null };
          },
        }),
    });
  const leading = outcomeOf(openPage('leader').connect());
  await settle();
  const other = openPage('other');
  expect(await other.connect()).toEqual({ role: 'proxy' });

  const answer = outcomeOf(other.request('query', statement(1)));
  await settle();
  expect([leading.value, answer.value]).toEqual(['unanswered', 'unanswered']);
  opened.resolve();
  await settle();
  expect([leading.value, answer.value]).toEqual([{ role: 'owner' }, null]);
});

// regression: sqlite-new-owner-runs-its-next-save-first
test('a page that becomes the owner runs what it had already sent before its next save', async () => {
  using browser = installFakeBrowser();
  const ran: unknown[] = [];
  const openPage = (open: () => Promise<void>) =>
    createSharedWorkerTransport({
      dbName: 'app',
      logger: createNoopLogger(),
      timers: browser.timers,
      workerUrl: '/db-host-shared-worker.js',
      createOwnerRuntimeFn: () =>
        fakeOwnerRuntime({
          open,
          handleRequest: async ({ id, payload }) => {
            ran.push(payload);
            return { id, ok: true, result: null };
          },
        }),
    });
  const owner = openPage(async () => undefined);
  const heir: WebSqlTransport = openPage(async () => {
    void heir.request('run', statement(2));
  });
  for (const page of [owner, heir]) await page.connect();
  owner.leaveOnUnload();
  void heir.request('run', statement(1));
  await settle();
  expect(ran).toEqual([statement(1), statement(2)]);
});
