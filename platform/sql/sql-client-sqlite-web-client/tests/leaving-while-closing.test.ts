import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';
import { createSharedWorkerTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { fakeOwnerRuntime, installFakeBrowser, settle } from './fake-browser';

test.each(['shared worker', 'leader election'] as const)(
  'a page that is left while its database closes ends the closing worker at once, with %s',
  async (kind) => {
    using browser = installFakeBrowser();
    const events: string[] = [];
    const how = {
      dbName: 'app',
      timers: browser.timers,
    };
    const createRuntime = () =>
      fakeOwnerRuntime({
        close: () => {
          events.push('closing');
          return new Promise<void>(() => undefined);
        },
        release: () => {
          events.push('ended');
        },
      });
    const page =
      kind === 'shared worker'
        ? createSharedWorkerTransport({
            ...how,
            logger: createNoopLogger(),
            workerUrl: '/db-host-shared-worker.js',
            createOwnerRuntimeFn: createRuntime,
          })
        : createLeaderTransport({
            ...how,
            tabId: 'page',
            createOwnerRuntime: createRuntime,
          });
    expect((await page.connect()).role).toBe('owner');
    void page.disconnect();
    await settle();
    expect(events).toEqual(['closing']);
    page.leaveOnUnload();
    expect(events).toEqual(['closing', 'ended']);
  }
);

test('a page that disconnected ends what its closed database still had under way', async () => {
  using browser = installFakeBrowser();
  const events: string[] = [];
  const page = createSharedWorkerTransport({
    dbName: 'app',
    timers: browser.timers,
    logger: createNoopLogger(),
    workerUrl: '/db-host-shared-worker.js',
    createOwnerRuntimeFn: () =>
      fakeOwnerRuntime({
        close: async () => {
          events.push('closed');
        },
        release: () => {
          events.push('ended');
        },
      }),
  });
  await page.connect();
  await page.disconnect();
  expect(events).toEqual(['closed', 'ended']);
});
