import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';
import type { OwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { createSharedWorkerTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import {
  leaderLostError,
  serializeError,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { FakeBrowser } from './fake-browser';
import {
  fakeOwnerRuntime,
  installFakeBrowser,
  outcomeOf,
  settle,
} from './fake-browser';

const KINDS = ['shared worker', 'leader election'] as const;

function openPage(
  kind: (typeof KINDS)[number],
  { timers }: FakeBrowser,
  createRuntime: () => OwnerRuntime
): WebSqlTransport {
  const how = { dbName: 'app', timers };
  return kind === 'shared worker'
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
}

test.each(KINDS)(
  'only a read that loses its owner on page release is a cancelled read, with %s',
  async (kind) => {
    using browser = installFakeBrowser();
    const lost = leaderLostError('Database owner closed');
    const page = openPage(kind, browser, () =>
      fakeOwnerRuntime({
        handleRequest: async ({ id, payload }) => ({
          id,
          ok: false,
          error: serializeError(
            'sql' in payload && payload.sql === 'invalid'
              ? new Error('query failed')
              : lost
          ),
        }),
      })
    );
    await page.connect();
    const read = { sql: 'SELECT 1', values: [] };
    await expect(page.request('query', read)).rejects.toThrow(lost.message);
    const interrupted = page.request('query', read);
    const failed = page.request('query', { sql: 'invalid', values: [] });
    const commit = page.request('commitTx', { txId: 'write' });
    page.leaveOnUnload();
    await Promise.all([
      expect(interrupted).rejects.toThrow('SQLite page released'),
      expect(failed).rejects.toThrow('query failed'),
      expect(commit).rejects.toThrow(lost.message),
    ]);
  }
);

test.each(KINDS)(
  'a page that is left while its database closes ends the closing worker at once, with %s',
  async (kind) => {
    using browser = installFakeBrowser();
    const events: string[] = [];
    const page = openPage(kind, browser, () =>
      fakeOwnerRuntime({
        close: () => {
          events.push('closing');
          return new Promise<void>(() => undefined);
        },
        release: () => {
          events.push('ended');
        },
      })
    );
    expect((await page.connect()).role).toBe('owner');
    void page.disconnect();
    await settle();
    expect(events).toEqual(['closing']);
    page.leaveOnUnload();
    expect(events).toEqual(['closing', 'ended']);
  }
);

test.each(KINDS)(
  'a page that let go of its database refuses requests at once, with %s',
  async (kind) => {
    using browser = installFakeBrowser();
    const page = openPage(kind, browser, fakeOwnerRuntime);
    await page.connect();
    await page.disconnect();
    const answer = outcomeOf(page.request('exportBytes', {}));
    await settle();
    expect(answer.value).toEqual(new Error('SQLite page released'));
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
