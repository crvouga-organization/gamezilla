import { expect, test } from 'bun:test';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createGuestWatch } from '@platform/sql-client-sqlite-web-client/guest-watch';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import type {
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  RPC_ERROR_TIMEOUT,
  responseTxId,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import sql from '@platform/sql-shared/sql';
import {
  type FakeBrowser,
  installFakeBrowser,
  outcomeOf,
  passTime,
  settle,
} from './fake-browser';

const NOTES = sql<{ readonly note: string }>`SELECT note FROM notes`;

async function twoTabs({ timers }: FakeBrowser, forceLeaderElection = true) {
  const disk = SqlClientImplEmulatesSqlite.open();
  await disk.connect();
  await disk.run(sql`CREATE TABLE notes (note TEXT NOT NULL)`);
  const openTab = () =>
    createWebSqlClient('app', {
      timers,
      logger: createNoopLogger(),
      wipeChannel: 'app-wipe',
      forceLeaderElection,
      createOwner: () => ({
        open: () => Promise.resolve(disk),
        close: () => Promise.resolve(),
        release: () => undefined,
        resetStore: () => Promise.resolve(),
      }),
    });
  const leading = openTab();
  await leading.connect();
  const other = openTab();
  await other.connect();
  return { leading, other };
}

// regression: a-closed-tab-blocked-the-others-for-ten-seconds
test('a tab that closes in the middle of a change holds up nobody', async () => {
  using browser = installFakeBrowser();
  const { leading, other } = await twoTabs(browser);
  void other.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO notes (note) VALUES ('half')`);
    await new Promise(() => undefined);
  });
  await passTime(browser, 100, 25);
  const read = outcomeOf(leading.query(NOTES));
  await passTime(browser, 1_000, 25);
  expect(read.value).toBe('unanswered');
  await other.disconnect();
  await passTime(browser, 500, 25);
  expect(read.value).toEqual([]);
});

test('a tab that saves and closes at once has saved', async () => {
  using browser = installFakeBrowser();
  const { leading, other } = await twoTabs(browser);
  await other.transaction((tx) =>
    tx.run(sql`INSERT INTO notes (note) VALUES ('whole')`)
  );
  await other.disconnect();
  await passTime(browser, 1_000, 25);
  expect(await leading.query(NOTES)).toEqual([{ note: 'whole' }]);
});

const LAST_LETTERS_MS = 250;

function watchedTab() {
  const { clock, timers } = createHarnessClock();
  const dying = Promise.withResolvers<void>();
  const ended: string[] = [];
  const waits = { count: 0 };
  const locks: TabLocks = {
    held: () => Promise.resolve([]),
    hold: async (_name, { signal }, work) => {
      waits.count += 1;
      await dying.promise;
      signal?.throwIfAborted();
      return work(true);
    },
  };
  const watch = createGuestWatch({
    locks,
    timers,
    runtime: {
      dbName: 'app',
      handleRequest: ({ id, op, payload }) => {
        ended.push(`${op} ${'txId' in payload ? payload.txId : ''}`);
        return Promise.resolve({ id, ok: true, result: null });
      },
    },
  });
  const begins = (txId: string, liveness?: string): void => {
    const request: RpcRequest = {
      id: txId,
      dbName: 'app',
      op: 'beginTx',
      payload: {},
      ...(liveness !== undefined ? { liveness } : {}),
    };
    const response: RpcResponse = { id: txId, ok: true, result: { txId } };
    watch.answered(request, response);
  };
  return {
    ended,
    waits,
    begins,
    stop: watch.stop,
    dies: async () => {
      dying.resolve();
      await settle();
    },
    pass: (ms: number) => clock.advance(ms),
  };
}

test('only the last change of a tab that died is ended, after its last letters had time to arrive', async () => {
  const tab = watchedTab();
  tab.begins('tx_1', 'tab');
  tab.begins('tx_2', 'tab');
  expect(tab.waits.count).toBe(1);
  await tab.dies();
  tab.pass(LAST_LETTERS_MS - 1);
  expect(tab.ended).toEqual([]);
  tab.pass(1);
  expect(tab.ended).toEqual(['rollbackTx tx_2']);
});

test('a tab of an older release, which shows no sign of life, is left alone', async () => {
  const tab = watchedTab();
  tab.begins('tx_1');
  await tab.dies();
  tab.pass(LAST_LETTERS_MS);
  expect(tab.waits.count).toBe(0);
  expect(tab.ended).toEqual([]);
});

test.each(['before', 'after'])(
  'a leading tab that lets go %s the other tab died ends nothing',
  async (when) => {
    const tab = watchedTab();
    tab.begins('tx_1', 'tab');
    if (when === 'before') tab.stop();
    await tab.dies();
    if (when === 'after') tab.stop();
    tab.pass(LAST_LETTERS_MS);
    expect(tab.ended).toEqual([]);
  }
);

test.each([1, 2, 3])(
  'a second tab loses %i transaction opening replies while reading saved data',
  async (losses) => {
    let replies = 0;
    using browser = installFakeBrowser(
      (message) =>
        'ok' in message &&
        responseTxId(message) !== undefined &&
        ++replies <= losses
    );
    const { leading, other } = await twoTabs(browser, false);
    expect(leading.isOwner()).toBe(true);
    expect(other.isOwner()).toBe(false);
    await leading.run(sql`INSERT INTO notes (note) VALUES ('saved')`);
    let calls = 0;
    const read = outcomeOf(
      other.transaction(async (tx) => {
        calls++;
        return tx.query(NOTES);
      })
    );
    await passTime(browser, 14_000);
    expect(replies).toBe(1);
    expect(calls).toBe(0);
    await passTime(browser, 2_000);
    expect(replies).toBe(2);
    if (losses >= 2) {
      expect(calls).toBe(0);
      await passTime(browser, 15_000);
      expect(replies).toBe(3);
    }
    if (losses < 3) {
      expect(read.value).toEqual([{ note: 'saved' }]);
      expect(calls).toBe(1);
    } else {
      await passTime(browser, 15_000);
      expect(read.value).toMatchObject({ code: RPC_ERROR_TIMEOUT });
      expect(calls).toBe(0);
      expect(replies).toBe(3);
    }
    expect(await leading.query(NOTES)).toEqual([{ note: 'saved' }]);
    await other.disconnect();
    await leading.disconnect();
  }
);
