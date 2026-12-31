import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { PubSubStatus } from '@platform/pubsub-shared/interface';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { createLazyWebSocketPubSub } from '@platform/pubsub-websocket-shared/lazy-websocket-pubsub';
import { loopbackHub } from './loopback-hub';

const MOST_TIMERS = 100_000;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 64; turn++) await Promise.resolve();
}

function onDemand(failures = 0) {
  const { clock, timers } = createHarnessClock();
  const logger = createNoopLogger();
  const hub = loopbackHub(logger);
  const loads: number[] = [];
  const warnings: string[] = [];
  let held: Promise<void> | null = null;
  const options = { timers, random: () => 1 };
  const pubsub = createLazyWebSocketPubSub(
    async () => {
      loads.push(clock.now());
      await held;
      if (loads.length <= failures)
        throw new TypeError('Failed to fetch dynamically imported module: x');
      return createWebSocketPubSub({
        ...options,
        url: 'wss://app.example/api/pubsub',
        credentials: async () => ({}),
        openSocket: hub.openSocket,
        logger,
      });
    },
    {
      ...options,
      logger: { ...logger, warn: (message) => warnings.push(message) },
    }
  );

  async function wait(ms: number): Promise<void> {
    const until = clock.now() + ms;
    await settle();
    for (let timer = 0; timer < MOST_TIMERS; timer += 1) {
      const next = clock.nextDueAt();
      if (next === null || next > until) break;
      clock.set(next);
      await settle();
    }
    clock.set(until);
    await settle();
  }

  return {
    pubsub,
    hub,
    loads,
    warnings,
    wait,
    holdLoading: (): (() => void) => {
      const gate = Promise.withResolvers<void>();
      held = gate.promise;
      return gate.resolve;
    },
  };
}

describe('a live connection whose code is downloaded when it is needed', () => {
  // regression: one-failed-download-ended-live-updates
  test('is tried again, ever more patiently, until the download works', async () => {
    const { pubsub, hub, loads, warnings, wait } = onDemand(4);
    const heard: unknown[] = [];
    const statuses: PubSubStatus[] = [];
    pubsub.onStatus((status) => statuses.push(status));
    pubsub.subscribe('user:me', (data) => heard.push(data));
    await wait(60_000);

    expect(loads).toEqual([0, 500, 1_500, 3_500, 7_500]);
    expect(warnings).toHaveLength(4);
    expect(statuses.at(-1)).toBe('connected');
    await hub.hub.publish('user:me', '{"news":1}');
    await wait(10);
    expect(heard).toEqual([{ news: 1 }]);
    pubsub.close();
  });

  test('is never tried again once nobody wants to hear anything', async () => {
    const { pubsub, loads, wait } = onDemand(Infinity);
    const leave = pubsub.subscribe('user:me', () => undefined);
    await wait(600);
    leave();
    const before = loads.length;
    await wait(600_000);

    expect(loads).toHaveLength(before);
    pubsub.subscribe('user:me', () => undefined);
    await wait(1_000);
    expect(loads.length).toBeGreaterThan(before);
    pubsub.close();
  });

  test('is not opened any more when the app closes it first', async () => {
    const failing = onDemand(Infinity);
    failing.pubsub.subscribe('user:me', () => undefined);
    await failing.wait(600);
    failing.pubsub.close();
    const tried = failing.loads.length;
    await failing.wait(600_000);
    expect(failing.loads).toHaveLength(tried);
    expect(failing.pubsub.status()).toBe('down');

    const slow = onDemand();
    const arrives = slow.holdLoading();
    slow.pubsub.subscribe('user:me', () => undefined);
    await slow.wait(10);
    slow.pubsub.close();
    arrives();
    await slow.wait(60_000);
    expect(slow.hub.connections()).toBe(0);
  });
});

describe('whoever uses a live connection before it was downloaded', () => {
  test('hears that the download failed when they publish something', async () => {
    const { pubsub, loads, wait } = onDemand(1);
    const refused = pubsub.publish('user:me', { news: 1 });
    await expect(refused).rejects.toThrow('Failed to fetch');
    await wait(60_000);
    expect(loads).toHaveLength(1);
    await pubsub.publish('user:me', { news: 2 });
    pubsub.close();
  });

  // regression: a-screen-that-left-early-still-heard-the-connection
  test('hears nothing any more once they left, before or after it arrived', async () => {
    const { pubsub, hub, holdLoading, wait } = onDemand();
    const arrives = holdLoading();
    const heard: string[] = [];
    const leaveEarly = [
      pubsub.onStatus((status) => heard.push(`early ${status}`)),
      pubsub.subscribe('user:me', () => heard.push('early message')),
    ];
    const leaveLate = [
      pubsub.onStatus((status) => heard.push(`late ${status}`)),
      pubsub.subscribe('user:me', () => heard.push('late message')),
    ];
    for (const leave of leaveEarly) leave();
    arrives();
    await wait(1_000);
    expect(new Set(heard)).toEqual(
      new Set(['late connecting', 'late connected'])
    );

    for (const leave of leaveLate) leave();
    heard.length = 0;
    await hub.hub.publish('user:me', '{"news":1}');
    hub.disconnectAll();
    await wait(60_000);
    expect(heard).toEqual([]);
    pubsub.close();
  });
});
