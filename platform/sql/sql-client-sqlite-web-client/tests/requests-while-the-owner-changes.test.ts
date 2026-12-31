import { expect, test } from 'bun:test';
import { webTabChannels } from '@platform/browser-client/web-tab-channels';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';
import {
  createSharedWorkerTransport,
  type WebSqlTransport,
} from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { isRpcRequest } from '@platform/sql-client-sqlite-web-shared/broker-message-guards';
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
  expect(waiting.value).toBe('answered by next');
  const again = ask();
  await settle();
  expect(again.value).toBe('answered by next');
});

function handMadeTab(name: string) {
  const channel = webTabChannels()?.open('db-rpc:app');
  const heard: unknown[] = [];
  let leads = false;
  channel?.listen((message: unknown) => {
    heard.push(message);
    if (!leads || !isRpcRequest(message)) return;
    if (name === 'busy' && message.op !== 'heartbeat') return;
    const result = `answered by ${name}`;
    channel.post({ id: message.id, ok: true, result, from: name });
  });
  return {
    heard,
    leads: (isLeading: boolean) => {
      leads = isLeading;
      if (isLeading) channel?.post({ type: 'owner-changed', dbName: 'app' });
    },
    leaves: (unsettled: readonly string[]) => {
      leads = false;
      channel?.post({
        type: 'owner-left',
        dbName: 'app',
        owner: name,
        unsettled,
      });
    },
  };
}

// regression: the-next-tab-ignored-the-goodbye
test('a tab that takes over carries out its own save that the leaving tab never began', async () => {
  using browser = installFakeBrowser();
  const lead = Promise.withResolvers<void>();
  void webTabLocks()?.hold('db-owner:app', {}, () => lead.promise);
  const leaving = handMadeTab('busy');
  leaving.leads(true);
  const opening = Promise.withResolvers<void>();
  const next = createLeaderTransport({
    dbName: 'app',
    timers: browser.timers,
    tabId: 'next',
    createOwnerRuntime: () =>
      fakeOwnerRuntime({
        open: () => opening.promise,
        handleRequest: async ({ id }) => ({ id, ok: true, result: 'saved' }),
      }),
  });
  expect((await next.connect()).role).toBe('proxy');
  const saving = outcomeOf(next.request('run', { sql: 'SAVE', values: [] }));
  await settle();
  lead.resolve();
  await settle();
  leaving.leaves([]);
  await settle();
  expect(saving.value).toBe('unanswered');
  opening.resolve();
  await settle();
  expect(saving.value).toBe('saved');
});

test('a tab understands the tabs that still run the release before', async () => {
  using browser = installFakeBrowser();
  const lead = Promise.withResolvers<void>();
  void webTabLocks()?.hold('db-owner:app', {}, () => lead.promise);
  const busy = handMadeTab('busy');
  const next = handMadeTab('next');
  busy.leads(true);
  const tab = createLeaderTransport({
    dbName: 'app',
    timers: browser.timers,
    tabId: 'new',
    createOwnerRuntime: () => fakeOwnerRuntime(),
  });
  expect((await tab.connect()).role).toBe('proxy');
  const answer = outcomeOf(
    tab.request('query', { sql: 'SELECT 1', values: [] })
  );
  await settle();
  expect(answer.value).toBe('unanswered');
  busy.leads(false);
  next.leads(true);
  await settle();
  expect(answer.value).toBe('answered by next');
  next.leads(false);
  next.heard.length = 0;
  lead.resolve();
  await settle();
  expect(tab.isOwner()).toBe(true);
  expect(next.heard).toContainEqual({ type: 'owner-changed', dbName: 'app' });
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
