import { afterEach, describe, expect, test } from 'bun:test';
import { createInMemoryPage } from '@platform/browser-shared/in-memory-page-lifecycle';
import { createInMemoryTabLocks } from '@platform/browser-shared/in-memory-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Timers } from '@platform/clock-shared/types';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { holdLivenessLock } from '@platform/sql-client-sqlite-web-client/broker-liveness';
import type {
  OwnerRuntime,
  TransportOwnerRuntimeFactory,
} from '@platform/sql-client-sqlite-web-client/owner-runtime';
import {
  canUseSharedWorker,
  createSharedWorkerTransport,
  type WebSqlTransport,
} from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import {
  releaseOnFreeze,
  releaseOnPageHide,
} from '@platform/sql-client-sqlite-web-client/web-sql-client';
import {
  type BrokerCore,
  type BrokerLiveness,
  createBrokerCore,
} from '@platform/sql-client-sqlite-web-shared/broker-core';
import type {
  ConnectResult,
  DbChangedNotify,
} from '@platform/sql-client-sqlite-web-shared/rpc';

const noop = (): void => undefined;

const parkedTimers: Timers = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

function installSharedWorker(
  options: {
    readonly liveness?: BrokerLiveness;
    readonly now?: () => number;
  } = {}
): BrokerCore {
  const broker = createBrokerCore(
    {
      setTimeout: () => 0,
      clearTimeout: () => undefined,
      now: options.now ?? (() => 0),
    },
    options.liveness
  );
  let nextPortId = 0;
  class FakeSharedWorker {
    onerror: unknown = null;
    readonly port: {
      onmessage: ((event: { data: unknown }) => void) | null;
      start: () => void;
      close: () => void;
      postMessage: (message: unknown) => void;
    };
    constructor() {
      const id = `port_${++nextPortId}`;
      const port: FakeSharedWorker['port'] = {
        onmessage: null,
        start: () => undefined,
        close: () => undefined,
        postMessage: (message) => {
          queueMicrotask(() => broker.handleMessage(id, message));
        },
      };
      broker.attachPort({
        id,
        postMessage: (message) => {
          queueMicrotask(() => port.onmessage?.({ data: message }));
        },
      });
      this.port = port;
    }
  }
  Object.assign(globalThis, { SharedWorker: FakeSharedWorker });
  return broker;
}

function uninstallSharedWorker(): void {
  Reflect.deleteProperty(globalThis, 'SharedWorker');
}

function watchOf(locks: TabLocks): BrokerLiveness {
  return (lock, gone) => {
    void locks.hold(lock, {}, gone);
    return true;
  };
}

function stubOwnerRuntime(dbName: string, onRelease: () => void): OwnerRuntime {
  return {
    dbName,
    open: async () => undefined,
    close: async () => undefined,
    release: onRelease,
    getClient: () => {
      throw new Error('not used');
    },
    handleRequest: async (request) => ({
      id: request.id,
      ok: true,
      result: null,
    }),
    onChanged: () => () => undefined,
    resetDatabase: async () => undefined,
    settled: () => Promise.resolve(),
    hasActiveTx: () => false,
  };
}

function createPage(
  createOwnerRuntimeFn: TransportOwnerRuntimeFactory,
  locks?: TabLocks
): WebSqlTransport {
  return createSharedWorkerTransport({
    dbName: 'app',
    logger: createNoopLogger(),
    timers: parkedTimers,
    workerUrl: '/db-host-shared-worker.js',
    createOwnerRuntimeFn,
    ...(locks !== undefined ? { locks } : {}),
  });
}

function gatedPage(
  opening: Promise<void>,
  entered: () => void,
  promoted = false
): WebSqlTransport {
  return createPage(({ dbName }) => {
    let changed: (notify: DbChangedNotify) => void = () => undefined;
    return {
      ...stubOwnerRuntime(dbName, noop),
      open: async () => {
        if (!promoted) return;
        entered();
        await opening;
      },
      handleRequest: async (request) => {
        if (promoted) await opening;
        changed({ type: 'db-changed', dbName });
        return { id: request.id, ok: true, result: [{ kept: 1 }] };
      },
      onChanged: (listener) => {
        changed = listener;
        return () => undefined;
      },
    };
  });
}

function openPage() {
  let storeReleased = false;
  const transport = createPage(({ dbName }) =>
    stubOwnerRuntime(dbName, () => {
      storeReleased = true;
    })
  );
  const tab = createInMemoryPage();
  let reloads = 0;
  releaseOnPageHide(
    tab.page,
    { disconnect: () => new Promise<void>(() => undefined) },
    transport,
    () => {
      reloads += 1;
    }
  );
  return {
    connect: (): Promise<ConnectResult> => transport.connect(),
    pageHide: () => tab.leave(true),
    pageShow: (persisted: boolean) => tab.comeBack(persisted),
    storeReleased: () => storeReleased,
    reloads: () => reloads,
  };
}

describe('shared-worker transport across page loads', () => {
  afterEach(uninstallSharedWorker);

  // regression: sqlite-released-page-starts-new-owner
  test('a released page cannot reconnect or issue another database request', async () => {
    installSharedWorker();
    let created = 0;
    const page = createPage(({ dbName }) => {
      created++;
      return stubOwnerRuntime(dbName, noop);
    });
    await page.connect();
    page.leaveOnUnload();
    await expect(page.connect()).rejects.toThrow('SQLite page released');
    await expect(
      page.request('query', { sql: 'SELECT 1', values: [] })
    ).rejects.toThrow('SQLite page released');
    expect(created).toBe(1);
  });

  test('an ordinary disconnect still permits an explicit reconnect', async () => {
    installSharedWorker();
    const page = createPage(({ dbName }) => stubOwnerRuntime(dbName, noop));
    await page.connect();
    await page.disconnect();
    expect((await page.connect()).role).toBe('owner');
    page.leaveOnUnload();
  });
});

describe('shared-worker transport leaving a page', () => {
  afterEach(uninstallSharedWorker);

  // regression: sqlite-web-navigation-during-open
  test('leaving while the database opens releases the pending owner', async () => {
    installSharedWorker();
    const opening = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    let released = false;
    const markReleased = () => {
      released = true;
    };
    const first = createPage(({ dbName }) => ({
      ...stubOwnerRuntime(dbName, markReleased),
      open: () => {
        entered.resolve();
        return opening.promise;
      },
    }));
    void first.connect();
    await entered.promise;
    first.leaveOnUnload();
    expect(released).toBe(true);
    expect((await openPage().connect()).role).toBe('owner');
  });

  // regression: sqlite-broker-connect-outlives-disconnect
  test('a broker response arriving after unload cannot start an owner', async () => {
    installSharedWorker();
    let created = 0;
    const first = createPage(({ dbName }) => {
      created += 1;
      return stubOwnerRuntime(dbName, noop);
    });
    const opening = first.connect().catch(() => undefined);
    first.leaveOnUnload();
    await opening;
    expect(created).toBe(0);
    expect(first.isOwner()).toBe(false);
    expect((await openPage().connect()).role).toBe('owner');
  });
});

describe('shared-worker transport page visibility and handoff', () => {
  afterEach(uninstallSharedWorker);

  // regression: sqlite-web-navigation-dead-owner
  test('the next page in the tab owns the database at once', async () => {
    installSharedWorker();
    const first = openPage();
    expect((await first.connect()).role).toBe('owner');

    first.pageHide();
    const next = openPage();

    expect((await next.connect()).role).toBe('owner');
    expect(first.storeReleased()).toBe(true);
  });

  test('a frozen page leaves the database and reloads when resumed', async () => {
    installSharedWorker();
    let released = false;
    const markReleased = () => {
      released = true;
    };
    const transport = createPage(({ dbName }) =>
      stubOwnerRuntime(dbName, markReleased)
    );
    const tab = createInMemoryPage();
    let reloads = 0;
    releaseOnFreeze(
      tab.page,
      { disconnect: () => new Promise<void>(() => undefined) },
      transport,
      () => {
        reloads += 1;
      }
    );
    expect((await transport.connect()).role).toBe('owner');

    tab.resume();
    expect(reloads).toBe(0);

    tab.freeze();
    expect(released).toBe(true);
    expect((await openPage().connect()).role).toBe('owner');

    tab.resume();
    expect(reloads).toBe(1);
  });

  test('a page restored from the back/forward cache reloads', () => {
    const page = openPage();

    page.pageShow(false);
    expect(page.reloads()).toBe(0);

    page.pageShow(true);
    expect(page.reloads()).toBe(1);
  });
});

describe('shared-worker transport owner handoff', () => {
  afterEach(uninstallSharedWorker);

  // regression: sqlite-proxy-request-arrives-after-promotion
  test('a request sent as a proxy completes after that page becomes the owner', async () => {
    installSharedWorker();
    const page = () =>
      createPage(({ dbName }) => ({
        ...stubOwnerRuntime(dbName, noop),
        handleRequest: async (request) => ({
          id: request.id,
          ok: true,
          result: [{ kept: 1 }],
        }),
      }));
    const first = page();
    const next = page();
    try {
      expect((await first.connect()).role).toBe('owner');
      expect((await next.connect()).role).toBe('proxy');
      first.leaveOnUnload();
      expect(
        await next.request('query', { sql: 'SELECT 1 AS kept', values: [] })
      ).toEqual([{ kept: 1 }]);
    } finally {
      next.leaveOnUnload();
      first.leaveOnUnload();
    }
  });
});

describe('shared-worker transport owner promotion', () => {
  afterEach(uninstallSharedWorker);

  // regression: sqlite-promoted-owner-drops-requests-during-open
  test('requests during owner promotion wait for the opening database', async () => {
    installSharedWorker();
    const opening = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const first = gatedPage(opening.promise, () => undefined);
    const next = gatedPage(opening.promise, () => entered.resolve(), true);
    const reader = gatedPage(opening.promise, () => undefined);
    const errors: unknown[] = [];
    const notifications: string[] = [];
    reader.onChanged((notify) => notifications.push(notify.dbName));
    let result: unknown = 'unanswered';
    try {
      expect((await first.connect()).role).toBe('owner');
      expect((await next.connect()).role).toBe('proxy');
      expect((await reader.connect()).role).toBe('proxy');
      first.leaveOnUnload();
      await entered.promise;
      void reader
        .request('query', { sql: 'SELECT 1 AS kept', values: [] })
        .then(
          (value) => {
            result = value;
          },
          (error) => {
            errors.push(error);
          }
        );
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
      expect(result).toBe('unanswered');
      opening.resolve();
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
      expect(errors).toEqual([]);
      expect(result).toEqual([{ kept: 1 }]);
      expect(notifications).toEqual(['app']);
    } finally {
      opening.resolve();
      reader.leaveOnUnload();
      next.leaveOnUnload();
      first.leaveOnUnload();
    }
  });
});

describe('shared-worker transport owner liveness', () => {
  afterEach(uninstallSharedWorker);

  // regression: sqlite-throttled-owner-reaped
  test('a background owner whose heartbeats stop keeps serving the next tab', async () => {
    let now = 0;
    const locks = createInMemoryTabLocks();
    const broker = installSharedWorker({
      liveness: watchOf(locks),
      now: () => now,
    });
    const page = (name: string) =>
      createPage(
        ({ dbName }) => ({
          ...stubOwnerRuntime(dbName, noop),
          handleRequest: async (request) => ({
            id: request.id,
            ok: true,
            result: [{ servedBy: name }],
          }),
        }),
        locks
      );
    const background = page('background');
    const foreground = page('foreground');
    try {
      expect((await background.connect()).role).toBe('owner');
      now = 60_000;
      broker.tickHeartbeatReaper();

      expect((await foreground.connect()).role).toBe('proxy');
      expect(
        await foreground.request('query', { sql: 'SELECT 1', values: [] })
      ).toEqual([{ servedBy: 'background' }]);

      background.leaveOnUnload();
      for (let turn = 0; turn < 20; turn++) await Promise.resolve();

      expect(foreground.isOwner()).toBe(true);
      expect(await locks.held()).toHaveLength(1);
    } finally {
      foreground.leaveOnUnload();
      background.leaveOnUnload();
    }
  });
});

test('no page ever holds the liveness lock of a page before it', async () => {
  const locks = createInMemoryTabLocks();
  const gone = await holdLivenessLock(locks, 'page');
  gone?.release();
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  expect(await locks.held()).toEqual([]);

  const next = await holdLivenessLock(locks, 'page');
  expect(next?.name).not.toBe(gone?.name);
  expect(next?.name).toStartWith('page:');
  expect(await locks.held()).toHaveLength(1);
});

describe('shared-worker transport orphaned transactions', () => {
  afterEach(uninstallSharedWorker);

  test('a late beginTx response arriving after RPC timeout is rolled back immediately', async () => {
    installSharedWorker();
    const clock = createHarnessClock();
    const deferred = Promise.withResolvers<void>();
    const rolledBack: string[] = [];
    const owner = createPage(({ dbName }) => ({
      ...stubOwnerRuntime(dbName, noop),
      handleRequest: async (request) => {
        if (request.op === 'beginTx') {
          await deferred.promise;
          return { id: request.id, ok: true, result: { txId: 'tx_late_1' } };
        }
        if (
          request.op === 'rollbackTx' &&
          typeof request.payload === 'object' &&
          request.payload !== null &&
          'txId' in request.payload &&
          typeof request.payload.txId === 'string'
        ) {
          rolledBack.push(request.payload.txId);
        }
        return { id: request.id, ok: true, result: null };
      },
    }));
    const proxy = createSharedWorkerTransport({
      dbName: 'app',
      logger: createNoopLogger(),
      timers: clock.timers,
      workerUrl: '/db-host-shared-worker.js',
      createOwnerRuntimeFn: ({ dbName }) => stubOwnerRuntime(dbName, noop),
    });
    try {
      expect((await owner.connect()).role).toBe('owner');
      expect((await proxy.connect()).role).toBe('proxy');
      const timedOut = proxy.request('beginTx', {}).then(
        () => 'ok',
        (error: unknown) => error
      );
      clock.clock.advance(15_000);
      expect(await timedOut).toBeInstanceOf(Error);

      deferred.resolve();
      for (let turn = 0; turn < 30; turn++) await Promise.resolve();
      expect(rolledBack).toEqual(['tx_late_1']);
    } finally {
      proxy.leaveOnUnload();
      owner.leaveOnUnload();
    }
  });
});

describe('canUseSharedWorker', () => {
  test('disables SharedWorker on custom native schemes such as capacitor:', () => {
    const stub = () => undefined;
    expect(
      canUseSharedWorker({
        SharedWorker: stub,
        location: { protocol: 'capacitor:' },
      })
    ).toBe(false);
    expect(
      canUseSharedWorker({
        SharedWorker: stub,
        location: { protocol: 'file:' },
      })
    ).toBe(false);
    expect(
      canUseSharedWorker({
        SharedWorker: stub,
        location: { protocol: 'https:' },
      })
    ).toBe(true);
    expect(
      canUseSharedWorker({
        SharedWorker: stub,
        location: { protocol: 'http:' },
      })
    ).toBe(true);
    expect(canUseSharedWorker({ SharedWorker: stub })).toBe(true);
    expect(canUseSharedWorker({ location: { protocol: 'https:' } })).toBe(
      false
    );
  });
});
