import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { OwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import type { BrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';
import { createBrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';

import type { BrokerToTabMessage } from '@platform/sql-client-sqlite-web-shared/rpc';

type DropMessage = (message: BrokerToTabMessage) => boolean;

type Sent = { readonly postMessage: (data: unknown) => void };
type Inbox = { onmessage: ((event: { data: unknown }) => void) | null };
type Granted = (lock: { readonly name: string } | null) => unknown;

function fakeLocks() {
  const held = new Set<string>();
  const lines = new Map<string, (() => void)[]>();
  const grant = async (name: string, granted: Granted): Promise<void> => {
    held.add(name);
    try {
      await granted({ name });
    } finally {
      held.delete(name);
      lines.get(name)?.shift()?.();
    }
  };
  const waitInLine = (
    name: string,
    { signal }: LockOptions,
    granted: Granted
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      const line = lines.get(name) ?? [];
      const turn = (): void => {
        grant(name, granted).then(resolve, reject);
      };
      lines.set(name, line);
      line.push(turn);
      signal?.addEventListener('abort', () => {
        if (!line.includes(turn)) return;
        line.splice(line.indexOf(turn), 1);
        reject(signal.reason);
      });
    });
  return {
    request: async (name: string, how: LockOptions, granted: Granted) => {
      if (!held.has(name)) await grant(name, granted);
      else if (how.ifAvailable === true) await granted(null);
      else await waitInLine(name, how, granted);
    },
    query: async () => ({ held: [...held].map((name) => ({ name })) }),
  };
}

function fakeChannels() {
  const rooms = new Map<string, Set<Inbox>>();
  return function FakeChannel(name: string) {
    const room = rooms.get(name) ?? new Set<Inbox>();
    rooms.set(name, room);
    const channel = {
      onmessage: null,
      postMessage: (data: unknown) => {
        for (const other of room)
          if (other !== channel)
            queueMicrotask(() => other.onmessage?.({ data }));
      },
      close: () => {
        room.delete(channel);
      },
    } satisfies Inbox & Sent & { readonly close: () => void };
    room.add(channel);
    return channel;
  };
}

function fakeSharedWorkers(silent: Set<string>, drop?: DropMessage) {
  const brokers = new Map<string, BrokerCore>();
  const ports = { count: 0 };
  return function FakeSharedWorker(
    _url: string,
    { name }: { readonly name: string }
  ) {
    const broker =
      brokers.get(name) ??
      createBrokerCore({
        setTimeout: () => 0,
        clearTimeout: () => undefined,
        now: () => 0,
      });
    brokers.set(name, broker);
    ports.count += 1;
    const id = `port_${ports.count}`;
    const state = { isOpen: true };
    const port: Inbox &
      Record<'start' | 'close', () => void> & {
        postMessage: (data: unknown) => void;
      } = {
      onmessage: null,
      start: () => undefined,
      close: () => {
        state.isOpen = false;
      },
      postMessage: (data) => {
        if (!silent.has(name))
          queueMicrotask(() => broker.handleMessage(id, data));
      },
    };
    broker.attachPort({
      id,
      postMessage: (data) => {
        queueMicrotask(() => {
          if (state.isOpen && !drop?.(data)) port.onmessage?.({ data });
        });
      },
    });
    return { onerror: null, port };
  };
}

export function installFakeBrowser(drop?: DropMessage) {
  const { clock, timers } = createHarnessClock();
  const locks = fakeLocks();
  const silent = new Set<string>();
  const fakes = {
    navigator: { locks },
    BroadcastChannel: fakeChannels(),
    SharedWorker: fakeSharedWorkers(silent, drop),
  };
  const before = Object.keys(fakes).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
  );
  for (const [name, value] of Object.entries(fakes))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  return {
    clock,
    timers,
    silent,
    [Symbol.dispose]: () => {
      for (const [name, descriptor] of before)
        if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
        else Object.defineProperty(globalThis, name, descriptor);
    },
  };
}

export type FakeBrowser = ReturnType<typeof installFakeBrowser>;

export function fakeOwnerRuntime(
  parts: Partial<OwnerRuntime> = {}
): OwnerRuntime {
  return {
    dbName: 'app',
    open: () => Promise.resolve(),
    close: () => Promise.resolve(),
    release: () => undefined,
    getClient: () => {
      throw new Error('not used');
    },
    handleRequest: ({ id }) => Promise.resolve({ id, ok: true, result: null }),
    onChanged: () => () => undefined,
    resetDatabase: () => Promise.resolve(),
    settled: () => Promise.resolve(),
    hasActiveTx: () => false,
    ...parts,
  };
}

const TURNS = 60;

export async function settle(): Promise<void> {
  for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
}

export async function passTime(
  { clock }: FakeBrowser,
  ms: number,
  sliceMs = 1_000
): Promise<void> {
  for (const slice of Array(Math.ceil(ms / sliceMs)).fill(sliceMs)) {
    await settle();
    clock.advance(slice);
  }
  await settle();
}

export function outcomeOf(answer: Promise<unknown>) {
  const outcome: { value: unknown } = { value: 'unanswered' };
  answer.then(
    (value) => {
      outcome.value = value;
    },
    (error: unknown) => {
      outcome.value = error;
    }
  );
  return outcome;
}
