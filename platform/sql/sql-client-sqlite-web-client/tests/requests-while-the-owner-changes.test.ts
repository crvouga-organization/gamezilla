import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';
import {
  createSharedWorkerTransport,
  type WebSqlTransport,
} from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import {
  fakeOwnerRuntime,
  installFakeBrowser,
  outcomeOf,
  settle,
} from './fake-browser';

test('a leading tab that still opens the database answers what others asked meanwhile', async () => {
  using browser = installFakeBrowser();
  const opening = Promise.withResolvers<void>();
  const openTab = (tabId: string) =>
    createLeaderTransport({
      dbName: 'app',
      timers: browser.timers,
      tabId,
      createOwnerRuntime: () =>
        fakeOwnerRuntime({
          open: () => opening.promise,
          handleRequest: async ({ id }) => {
            await opening.promise;
            return { id, ok: true, result: `answered by ${tabId}` };
          },
        }),
    });
  const [leading, other] = [openTab('leading'), openTab('other')];
  void leading.connect();
  await settle();
  expect((await other.connect()).role).toBe('proxy');
  const answer = outcomeOf(
    other.request('query', { sql: 'SELECT 1', values: [] })
  );
  await settle();
  expect(answer.value).toBe('unanswered');
  opening.resolve();
  await settle();
  expect(answer.value).toBe('answered by leading');
});

test('a tab that becomes the owner runs what it already sent before its next request', async () => {
  using browser = installFakeBrowser();
  const handled: string[] = [];
  const openTab = (whenOwner: () => void) =>
    createSharedWorkerTransport({
      dbName: 'app',
      timers: browser.timers,
      logger: createNoopLogger(),
      workerUrl: '/db-host-shared-worker.js',
      createOwnerRuntimeFn: () =>
        fakeOwnerRuntime({
          open: async () => whenOwner(),
          handleRequest: async ({ id, op }) => {
            handled.push(op);
            return { id, ok: true, result: null };
          },
        }),
    });
  const asked: Promise<unknown>[] = [];
  const first = openTab(() => undefined);
  const next: WebSqlTransport = openTab(() => {
    asked.push(next.request('query', { sql: 'SELECT 1', values: [] }));
  });
  expect((await first.connect()).role).toBe('owner');
  expect((await next.connect()).role).toBe('proxy');
  first.leaveOnUnload();
  asked.push(next.request('run', { sql: 'DELETE FROM notes', values: [] }));
  await settle();
  expect(asked).toHaveLength(2);
  await Promise.all(asked);
  expect(handled).toEqual(['run', 'query']);
});
