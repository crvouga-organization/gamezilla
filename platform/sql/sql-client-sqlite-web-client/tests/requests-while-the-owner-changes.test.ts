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

// regression: third-tab-waits-for-a-closed-owner
test('every tab that waits for the leading tab hears at once that it is gone', async () => {
  using browser = installFakeBrowser();
  const openTab = (tabId: string, answer: () => Promise<string>) =>
    createLeaderTransport({
      dbName: 'app',
      timers: browser.timers,
      tabId,
      createOwnerRuntime: () =>
        fakeOwnerRuntime({
          handleRequest: async ({ id }) => ({
            id,
            ok: true,
            result: await answer(),
          }),
        }),
    });
  const busy = openTab('busy', () => new Promise(() => undefined));
  const next = openTab('next', () => Promise.resolve('answered by next'));
  const third = openTab('third', () => Promise.resolve('answered by third'));
  expect((await busy.connect()).role).toBe('owner');
  await next.connect();
  await third.connect();
  const ask = () =>
    outcomeOf(third.request('query', { sql: 'SELECT 1', values: [] }));
  const waiting = ask();
  await settle();
  busy.leaveOnUnload();
  await settle();
  expect(waiting.value).toMatchObject({ name: 'LeaderLostError' });
  const again = ask();
  await settle();
  expect(again.value).toBe('answered by next');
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

// regression: letting-go-reported-as-a-failed-takeover
test.each([
  ['lets go of it meanwhile', true, []],
  ['cannot open it', false, ['failed to take over the database']],
])(
  'a tab that takes over the database and %s reports only what went wrong',
  async (_what, letsGo, expected) => {
    using browser = installFakeBrowser();
    const reports: string[] = [];
    const opening = Promise.withResolvers<void>();
    const openTab = (open: () => Promise<void>) =>
      createSharedWorkerTransport({
        dbName: 'app',
        timers: browser.timers,
        logger: {
          ...createNoopLogger(),
          warn: (message) => {
            reports.push(message);
          },
        },
        workerUrl: '/db-host-shared-worker.js',
        createOwnerRuntimeFn: () =>
          fakeOwnerRuntime({
            open,
            close: async () => opening.reject(new Error('SQLite owner closed')),
          }),
      });
    const first = openTab(() => Promise.resolve());
    const next = openTab(() => opening.promise);
    await first.connect();
    await next.connect();
    first.leaveOnUnload();
    await settle();
    if (letsGo) await next.disconnect();
    else opening.reject(new Error('disk I/O error'));
    await settle();
    expect(reports).toEqual(expected);
  }
);
