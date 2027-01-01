import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { clientConfigTopic } from '@product/app-config-shared/sync-topics';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { sessionPubSubCredentials } from '@product/app-env-client/create-client-pubsub';
import { userTopic } from '@product/app-module-shared/sync';
import { createOfflineClientEnv } from '@product/app-root-client/offline-client-env';
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';
import { ensureAnonAuth } from '@product/auth-shared/ensure-anon-auth-fetch';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { PubSubTraffic } from '@product/test-world-harness/in-process-pubsub';
import {
  type OpenHarness,
  openHarness,
} from '@product/test-world-harness/open-harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { HARNESS_PRIMARY_SERVER_ID } from '@product/test-world-harness/server-nodes';
import { composeHarnessSlices } from '@product/test-world-harness/slices';

const PATH = '/api/pubsub';

function openWorld(name: string, traffic: PubSubTraffic[]) {
  const system = defineProductSystem(composeHarnessSlices(name, []), {
    inProcessPubSub: { onTraffic: (event) => traffic.push(event) },
  });
  return openHarness(system, { mode: 'fast' });
}

function linkArgs(env: ClientEnv, deviceId: string) {
  return {
    url: PATH,
    timers: env.timers,
    random: env.random,
    logger: createNoopLogger(),
    credentials: sessionPubSubCredentials({
      auth: {
        getSessionToken: () => null,
        getAccountId: () => null,
        getDeviceId: () => deviceId,
      },
    }),
  };
}

const opsOf = (events: readonly PubSubTraffic[]) =>
  events.map((event) => (event.kind === 'upgrade' ? event.status : event.op));

async function settle(run: OpenHarness, ms = 200) {
  await run.advanceTime(ms);
  await run.read(({ session }) => session.waitForIdle());
}

async function expectLiveRequestRefusal(
  run: OpenHarness,
  port: NonNullable<ClientEnv['events']['liveRequest']>,
  traffic: readonly PubSubTraffic[]
) {
  expect(port.supports(RESERVE_OPPONENT_SEARCH)).toBe(true);
  expect(port.supports('unknown')).toBe(false);
  const refusal = port.send(RESERVE_OPPONENT_SEARCH, { phase: 'activate' });
  await settle(run);
  expect(await refusal).toMatchObject({ kind: 'ok', status: 400 });
  expect(traffic.slice(-2)).toMatchObject([
    { kind: 'toHub', op: 'sync.m' },
    { kind: 'toClient', op: 'sync.mr' },
  ]);
}

async function guest(run: OpenHarness) {
  const harness = await run.read(async (s) => s.harness);
  const env = await harness.client('alice');
  const deviceId = env.createId();
  const { userId } = await ensureAnonAuth({
    deviceId,
    apiUrl: env.serverUrl,
    fetchFn: env.server,
  });
  const routes: string[] = [];
  harness.loadBalancer.onRoute(({ from, method, path }) => {
    if (path === PATH) routes.push(`${from} ${method}`);
  });
  return {
    harness,
    env,
    args: linkArgs(env, deviceId),
    topic: userTopic(userId),
    routes,
  };
}

test(
  'one credentialed, lazy socket places granted topics, fans out and returns from a partition',
  async () => {
    const traffic: PubSubTraffic[] = [];
    await using run = await openWorld('duplex-positions', traffic);
    const { harness, env, args, topic, routes } = await guest(run);
    const publisher = present(harness.server.events, 'server events');
    const before = harness.pubSubBus.listInstances().length;
    const events = present(env.createPubSub(args), 'configured pubsub');
    expect(env.events).toBe(events);
    const stop = events.onStatus(() => {});
    await settle(run);
    expect(traffic).toEqual([]);
    const received: unknown[] = [];
    const leave = events.subscribe(topic, (value) => received.push(value));
    const leaveConfig = events.subscribe(clientConfigTopic(), () => {});
    await settle(run);
    expect(events.status()).toBe('connected');
    expect(events.mux).toBeUndefined();
    expect(harness.pubSubBus.listInstances()).toHaveLength(before);
    expect(routes).toEqual(['alice GET']);
    expect(opsOf(traffic)).toEqual([
      101,
      'grants',
      'sub',
      'sub',
      'suback',
      'suback',
    ]);
    const placed = events.connection?.()?.positions;
    expect(placed?.has(topic)).toBe(true);
    expect(placed?.has(clientConfigTopic())).toBe(true);
    const look = events.look?.('now');
    await settle(run);
    expect(await look).toBe(true);
    const message = { hello: '🍎' };
    await publisher.publish(topic, message);
    await settle(run);
    expect(received).toEqual([message]);
    expect(received[0]).not.toBe(message);
    expect(opsOf(traffic.slice(-3))).toEqual(['look', 'seen', 'msg']);
    expect(
      traffic.every((event) => event.kind === 'upgrade' || event.bytes > 0)
    ).toBe(true);
    harness.partition('alice:events', HARNESS_PRIMARY_SERVER_ID);
    expect(events.status()).toBe('down');
    expect(events.liveRequest).toBeUndefined();
    await publisher.publish(topic, { lost: true });
    await settle(run);
    expect(routes).toHaveLength(1);
    harness.heal('alice:events', HARNESS_PRIMARY_SERVER_ID);
    await settle(run, 2_000);
    expect(events.status()).toBe('connected');
    expect(routes).toEqual(['alice GET', 'alice GET']);
    expect(events.connection?.()?.positions?.has(topic)).toBe(true);
    await publisher.publish(topic, 'again');
    await settle(run);
    expect(received).toEqual([message, 'again']);
    leave();
    leaveConfig();
    stop();
    events.close();
    await settle(run, 30_000);
    expect(routes).toHaveLength(2);
    expect(events.status()).toBe('down');
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'work offline revokes the old link, reconnects existing subscriptions and applies real topic grants',
  async () => {
    const traffic: PubSubTraffic[] = [];
    await using run = await openWorld('duplex-offline', traffic);
    const { harness, env: source, args, topic, routes } = await guest(run);
    const { env, offline } = createOfflineClientEnv(source);
    await offline.ready();
    offline.setOffline(true);
    const events = present(
      env.directMessages.heardFrom(env.createPubSub(args)),
      'offline pubsub'
    );
    const received: unknown[] = [];
    events.subscribe(topic, (event) => received.push(event));
    await settle(run);
    expect(routes).toHaveLength(0);
    offline.setOffline(false);
    await settle(run);
    expect(routes).toHaveLength(1);
    expect(events.status()).toBe('connected');
    expect(env.directMessages.mux).toBeUndefined();
    const previous = source.events;
    const port = present(
      env.directMessages.liveRequest,
      'negotiated live requests'
    );
    expect(previous.liveRequest).toBe(port);
    expect(events.liveRequest).toBe(port);
    await expectLiveRequestRefusal(run, port, traffic);
    expect(routes).toHaveLength(1);
    const other = userTopic(env.createId());
    events.subscribe(other, (event) => received.push(event));
    await settle(run, 1_000);
    expect(events.connection?.()?.positions?.has(other)).toBe(false);
    const pub = present(harness.server.events, 'server events');
    await pub.publish(other, 'private');
    await pub.publish(topic, 'mine');
    await settle(run);
    expect(received).toEqual(['mine']);
    offline.setOffline(true);
    expect(previous.status()).toBe('down');
    expect(env.directMessages.liveRequest).toBeUndefined();
    expect(port.supports(RESERVE_OPPONENT_SEARCH)).toBe(false);
    const before = routes.length;
    await settle(run, 1_000);
    expect(routes).toHaveLength(before);
    offline.setOffline(false);
    await settle(run, 2_000);
    expect(source.events).not.toBe(previous);
    expect(events.status()).toBe('connected');
    expect(
      env.directMessages.liveRequest?.supports(RESERVE_OPPONENT_SEARCH)
    ).toBe(true);
    await pub.publish(topic, 'back');
    await settle(run);
    expect(received).toEqual(['mine', 'back']);
    expect(routes.length).toBeGreaterThan(before);
    expect(traffic.filter((e) => e.kind === 'upgrade')).toHaveLength(
      routes.length
    );
    events.close();
    await offline.persisted();
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'rejected identities and outdated builds pay for every upgrade and get no grants',
  async () => {
    const traffic: PubSubTraffic[] = [];
    await using run = await openWorld('duplex-rejected', traffic);
    const { harness, env, args, topic, routes } = await guest(run);
    const anonymous = present(
      env.createPubSub(linkArgs(env, env.createId())),
      'unregistered device'
    );
    anonymous.subscribe(topic, () => {});
    await settle(run);
    expect(anonymous.liveRequest).toBeUndefined();
    expect(traffic[0]).toEqual({
      kind: 'upgrade',
      clientId: 'alice',
      status: 401,
    });
    await harness.appBuilds.set('alice', 'outdated');
    const old = present(env.createPubSub(args), 'old build');
    old.subscribe(topic, () => {});
    await settle(run, 1_000);
    expect(anonymous.status()).toBe('down');
    expect(old.liveRequest).toBeUndefined();
    expect(traffic).toContainEqual({
      kind: 'upgrade',
      clientId: 'alice',
      status: 403,
    });
    expect(traffic.every((e) => e.kind === 'upgrade')).toBe(true);
    expect(traffic.length).toBe(routes.length);
    await harness.appBuilds.set('alice', 'current');
    await settle(run, 6_000);
    expect(old.status()).toBe('connected');
    expect(traffic.filter((e) => e.kind === 'upgrade')).toHaveLength(
      routes.length
    );
    const looking = old.look?.('patiently');
    old.close();
    expect(await looking).toBe(false);
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'closing during an upgrade cancels the pending GET without losing the charge or reviving the old socket',
  async () => {
    const traffic: PubSubTraffic[] = [];
    await using run = await openWorld('duplex-close-during-upgrade', traffic);
    const { harness, env, args, topic, routes } = await guest(run);
    const controls = harness.loadBalancer.requests;
    controls.set('alice', 'GET', PATH, 'hold');
    const opening = present(env.createPubSub(args), 'opening link');
    try {
      opening.subscribe(topic, () => {});
      await settle(run);
      expect(routes).toEqual(['alice GET']);
      expect(traffic).toHaveLength(0);
      opening.close();
      await settle(run);
      expect(traffic).toEqual([
        { clientId: 'alice', kind: 'upgrade', status: null },
      ]);
    } finally {
      controls.set('alice', 'GET', PATH, null);
    }
    const next = present(env.createPubSub(args), 'replacement link');
    next.subscribe(topic, () => {});
    await settle(run);
    expect(opening.status()).toBe('down');
    expect(opening.liveRequest).toBeUndefined();
    expect(next.status()).toBe('connected');
    expect(routes).toEqual(['alice GET', 'alice GET']);
    expect(
      traffic.filter((e) => e.kind === 'toClient' && e.op === 'grants')
    ).toHaveLength(1);
    next.close();
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
