import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { loopbackHub } from './loopback-hub';

const ME = 'user:me';
const SPACE = 'room:space';

type Read = (topics: readonly Topic[]) => Promise<Record<Topic, string>>;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 64; turn++) await Promise.resolve();
}

function connected(standing: Record<Topic, string>, read?: Read) {
  const { clock, timers } = createHarnessClock();
  const readings: string[][] = [];
  const failures: unknown[] = [];
  const loop = loopbackHub(createNoopLogger(), {
    positions: {
      timers,
      onFailure: (error) => failures.push(error),
      read:
        read ??
        (async (topics) => {
          readings.push([...topics].sort());
          return Object.fromEntries(
            topics.map((topic) => [topic, standing[topic] ?? '0'])
          );
        }),
    },
  });
  const pubsub = createWebSocketPubSub({
    url: 'wss://app.example/api/pubsub',
    credentials: async () => ({ grants: `${ME},${SPACE}` }),
    openSocket: loop.openSocket,
    timers,
    random: () => 0,
    logger: createNoopLogger(),
  });
  const pass = async (ms: number) => {
    for (let step = 0; step < 10; step++) {
      await settle();
      clock.advance(ms / 10);
    }
    await settle();
  };
  const positions = () =>
    Object.fromEntries(pubsub.connection?.()?.positions ?? []);
  return { failures, loop, pass, positions, pubsub, readings };
}

test('a connection is ready once every followed topic says where it stands', async () => {
  const c = connected({ [ME]: '4', [SPACE]: '9' });
  try {
    c.pubsub.subscribe(ME, () => {});
    c.pubsub.subscribe(SPACE, () => {});
    await settle();
    expect(c.pubsub.status()).toBe('connecting');
    await c.pass(20);
    expect(c.pubsub.status()).toBe('connected');
    expect(c.positions()).toEqual({ [ME]: '4', [SPACE]: '9' });
    expect(c.readings).toEqual([[SPACE, ME].sort()]);
  } finally {
    c.pubsub.close();
  }
});

test('nothing said after the reading of a position goes unheard', async () => {
  const standing = { [ME]: '4' };
  const c = connected(standing);
  const heard: unknown[] = [];
  try {
    c.pubsub.subscribe(ME, (data) => heard.push(data));
    await settle();
    standing[ME] = '5';
    await c.loop.hub.publish(ME, '5');
    await c.pass(20);
    expect(c.positions()).toEqual({ [ME]: '5' });
    standing[ME] = '6';
    await c.loop.hub.publish(ME, '6');
    await settle();
    expect(heard).toEqual([5, 6]);
  } finally {
    c.pubsub.close();
  }
});

test.each([
  ['fails', async () => await Promise.reject(new Error('no database'))],
  ['never ends', () => new Promise<never>(() => {})],
] satisfies [string, Read][])(
  'a reading that %s delays the connection only a little',
  async (_, read) => {
    const c = connected({}, read);
    try {
      c.pubsub.subscribe(ME, () => {});
      await c.pass(3_000);
      expect(c.pubsub.status()).toBe('connected');
      expect(c.positions()).toEqual({});
    } finally {
      c.pubsub.close();
    }
  }
);

test('looking again tells where every topic stands now', async () => {
  const standing = { [ME]: '4', [SPACE]: '9' };
  const c = connected(standing);
  try {
    c.pubsub.subscribe(ME, () => {});
    c.pubsub.subscribe(SPACE, () => {});
    await c.pass(20);
    standing[SPACE] = '11';
    const looked = c.pubsub.look?.('now');
    await c.pass(20);
    expect(await looked).toBe(true);
    expect(c.positions()).toEqual({ [ME]: '4', [SPACE]: '11' });
  } finally {
    c.pubsub.close();
  }
});

test('patient looks of many people share one reading', async () => {
  const c = connected({ [ME]: '4', [SPACE]: '9' });
  try {
    c.pubsub.subscribe(ME, () => {});
    await c.pass(20);
    c.readings.length = 0;
    const looks = [1, 2, 3].map(() => c.pubsub.look?.('patiently'));
    await c.pass(1_100);
    expect(await Promise.all(looks)).toEqual([true, true, true]);
    expect(c.readings).toEqual([[ME]]);
  } finally {
    c.pubsub.close();
  }
});

test('a connection that no longer answers is replaced', async () => {
  const c = connected({ [ME]: '4' });
  const statuses: string[] = [];
  try {
    c.pubsub.subscribe(ME, () => {});
    await c.pass(20);
    c.pubsub.onStatus((status) => statuses.push(status));
    c.loop.goSilent();
    const looked = c.pubsub.look?.('now');
    await c.pass(6_000);
    expect(await looked).toBe(false);
    await c.pass(100);
    expect(statuses).toEqual(['down', 'connecting', 'connected']);
  } finally {
    c.pubsub.close();
  }
});

test('a topic nobody follows any more stands nowhere', async () => {
  const c = connected({ [ME]: '4', [SPACE]: '9' });
  try {
    c.pubsub.subscribe(ME, () => {});
    const leave = c.pubsub.subscribe(SPACE, () => {});
    await settle();
    leave();
    await c.pass(20);
    expect(c.positions()).toEqual({ [ME]: '4' });
  } finally {
    c.pubsub.close();
  }
});

test('a hub that reads no positions is not asked to look', async () => {
  const { timers } = createHarnessClock();
  const loop = loopbackHub(createNoopLogger());
  const pubsub = createWebSocketPubSub({
    url: 'wss://app.example/api/pubsub',
    credentials: async () => ({}),
    openSocket: loop.openSocket,
    timers,
    random: () => 0,
    logger: createNoopLogger(),
  });
  try {
    pubsub.subscribe(ME, () => {});
    await settle();
    expect(pubsub.status()).toBe('connected');
    expect(pubsub.connection?.()?.positions?.size).toBe(0);
    expect(await pubsub.look?.('now')).toBe(false);
    expect(pubsub.status()).toBe('connected');
  } finally {
    pubsub.close();
  }
});
