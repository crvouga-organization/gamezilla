import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createLeaderTransport } from '@platform/sql-client-sqlite-web-client/db-host-leader';

type Wish = { readonly signal: AbortSignal; withdrawn: boolean };

type StubChannel = {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage: (message: unknown) => void;
  close: () => void;
};

function stubTakenLock() {
  const previousNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator'
  );
  const previousChannel = globalThis.BroadcastChannel;
  const wishes: Wish[] = [];
  const channels = new Map<string, StubChannel>();
  const locks = {
    request: (
      name: string,
      options: { ifAvailable?: boolean; signal?: AbortSignal },
      callback: (lock: Lock | null) => unknown
    ) => {
      if (!name.startsWith('db-owner:'))
        return Promise.resolve(callback({ name, mode: 'exclusive' }));
      if (options.ifAvailable === true) return Promise.resolve(callback(null));
      const { signal } = options;
      if (signal === undefined)
        return Promise.reject(new Error('a tab in line can stop waiting'));
      const wish: Wish = { signal, withdrawn: false };
      wishes.push(wish);
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          wish.withdrawn = true;
          reject(signal.reason);
        });
      });
    },
  };
  class Channel implements StubChannel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor(name: string) {
      channels.set(name, this);
    }
    postMessage = () => undefined;
    close = () => undefined;
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { locks },
  });
  Reflect.set(globalThis, 'BroadcastChannel', Channel);
  return {
    wishes,
    channels,
    restore: () => {
      Reflect.set(globalThis, 'BroadcastChannel', previousChannel);
      if (previousNavigator === undefined)
        Reflect.deleteProperty(globalThis, 'navigator');
      else Object.defineProperty(globalThis, 'navigator', previousNavigator);
    },
  };
}

async function inLine(stub: ReturnType<typeof stubTakenLock>) {
  const time = createHarnessClock();
  const transport = createLeaderTransport({
    dbName: 'app',
    tabId: 'tab',
    timers: time.timers,
    createOwnerRuntime: () => {
      throw new Error('a tab in line opens no database');
    },
  });
  expect((await transport.connect()).role).toBe('proxy');
  await Promise.resolve();
  expect(stub.wishes.length).toBe(1);
  return { time, transport };
}

async function settled(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

// regression: a-tab-in-line-waited-for-a-kept-page
test('a tab that hears of no owner asks for the lock again, so a browser gives up a kept page that holds it', async () => {
  const stub = stubTakenLock();
  try {
    const { time, transport } = await inLine(stub);
    time.clock.advance(999);
    await settled();
    expect(stub.wishes.map(({ withdrawn }) => withdrawn)).toEqual([false]);
    time.clock.advance(1);
    await settled();
    expect(stub.wishes.map(({ withdrawn }) => withdrawn)).toEqual([
      true,
      false,
    ]);
    transport.leaveOnUnload();
    await settled();
    expect(stub.wishes.map(({ withdrawn }) => withdrawn)).toEqual([true, true]);
    time.clock.advance(5_000);
    await settled();
    expect(stub.wishes.length).toBe(2);
  } finally {
    stub.restore();
  }
});

test('a tab that knows its owner keeps its place in line', async () => {
  const stub = stubTakenLock();
  try {
    const { time, transport } = await inLine(stub);
    stub.channels.get('db-rpc:app')?.onmessage?.({
      data: { type: 'owner-ready', dbName: 'app', owner: 'owner' },
    });
    time.clock.advance(5_000);
    await settled();
    expect(stub.wishes.map(({ withdrawn }) => withdrawn)).toEqual([false]);
    transport.leaveOnUnload();
  } finally {
    stub.restore();
  }
});
