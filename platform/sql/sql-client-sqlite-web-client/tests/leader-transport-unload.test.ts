import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';

type LockGrant = (lock: Lock | null) => Promise<void> | undefined;

type StubChannel = {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage: (message: unknown) => void;
  close: () => void;
};

function stubLocksAndChannels(
  options: { readonly isOwnedByAnother?: boolean } = {}
) {
  const previousNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator'
  );
  const previousChannel = globalThis.BroadcastChannel;
  const requests: LockGrant[] = [];
  const posted: unknown[] = [];
  const channels = new Map<string, StubChannel>();
  const locks = {
    request: (
      name: string,
      lockOptions: { ifAvailable?: boolean },
      callback: LockGrant
    ) => {
      requests.push(callback);
      if (options.isOwnedByAnother !== true) return Promise.resolve();
      if (!name.startsWith('db-owner:'))
        return Promise.resolve(callback({ name, mode: 'exclusive' }));
      if (lockOptions.ifAvailable) return Promise.resolve(callback(null));
      return new Promise<void>(() => undefined);
    },
  };
  class Channel implements StubChannel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor(name: string) {
      channels.set(name, this);
    }
    postMessage = (message: unknown) => {
      posted.push(message);
    };
    close = () => undefined;
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { locks },
  });
  Reflect.set(globalThis, 'BroadcastChannel', Channel);
  return {
    requests,
    posted,
    channels,
    restore: () => {
      Reflect.set(globalThis, 'BroadcastChannel', previousChannel);
      if (previousNavigator === undefined)
        Reflect.deleteProperty(globalThis, 'navigator');
      else Object.defineProperty(globalThis, 'navigator', previousNavigator);
    },
  };
}

// regression: sqlite-leader-lock-arrives-after-page-unload
test('a Web Lock granted after unload cannot create a leader or retain the lock', async () => {
  const stub = stubLocksAndChannels();
  let created = 0;
  let released = false;
  const time = createHarnessClock();
  const transport = createLeaderTransport({
    dbName: 'app',
    tabId: 'old-page',
    timers: time.timers,
    createOwnerRuntime: () => {
      created += 1;
      throw new Error('A departed page tried to open another owner');
    },
  });
  try {
    const pending = transport.connect().catch(() => undefined);
    transport.leaveOnUnload();
    const grant = stub.requests.at(-1);
    if (grant === undefined)
      throw new Error('The page did not request ownership');
    const lifetime = grant({ name: 'db-owner:app', mode: 'exclusive' });
    void Promise.resolve(lifetime).then(() => {
      released = true;
    });
    await pending;
    expect(created).toBe(0);
    expect(released).toBe(true);
    expect(transport.isOwner()).toBe(false);
    const again = transport.connect().then(
      () => null,
      (error) => error
    );
    expect(stub.requests.length).toBe(1);
    expect(await again).toBeInstanceOf(Error);
  } finally {
    transport.leaveOnUnload();
    stub.restore();
  }
});

test('a late beginTx response after timeout rolls back only this tab request', async () => {
  const stub = stubLocksAndChannels({ isOwnedByAnother: true });
  const time = createHarnessClock();
  const transport = createLeaderTransport({
    dbName: 'app',
    tabId: 'tab',
    timers: time.timers,
    createOwnerRuntime: () => {
      throw new Error('proxy does not open owner runtime');
    },
  });
  try {
    expect((await transport.connect()).role).toBe('proxy');
    const rpcChannel = stub.channels.get('db-rpc:app');
    expect(rpcChannel).toBeDefined();

    const pending = transport.request('beginTx', {}).then(
      () => 'ok',
      (error: unknown) => error
    );
    time.clock.advance(31_000);
    expect(await pending).toBeInstanceOf(Error);
    stub.posted.length = 0;

    rpcChannel?.onmessage?.({
      data: { id: 'lead_tab_2_1', ok: true, result: { txId: 'tx_other' } },
    });
    expect(stub.posted).toEqual([]);

    rpcChannel?.onmessage?.({
      data: { id: 'lead_tab_1', ok: true, result: { txId: 'tx_mine' } },
    });
    expect(stub.posted).toEqual([
      expect.objectContaining({
        dbName: 'app',
        op: 'rollbackTx',
        payload: { txId: 'tx_mine' },
      }),
    ]);
  } finally {
    transport.leaveOnUnload();
    stub.restore();
  }
});
