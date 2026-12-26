import { afterEach, expect, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { installSyncPerformance } from '@platform/observability-shared/metric-contract';
import { createSyncHttpClient } from '@platform/sync-engine-client/sync-http-client';
import decodeEntry from '@platform/sync-engine-wire-client/sync-decode.actor';
import wireEntry from '@platform/sync-engine-wire-client/sync-wire.actor';
import {
  decodeSync,
  queryChunks,
} from '@platform/sync-engine-wire-client/sync-wire-client';

afterEach(() => metrics.disable());

const query = { name: 'notes', params: {} };

function installTrackedActors(onOpen: (name: string) => void) {
  const servers: ReturnType<typeof localPorts>[1][] = [];
  const uninstall = installActorHost((name) => {
    const start =
      name === 'sync-wire'
        ? wireEntry
        : name === 'sync-decode'
          ? decodeEntry
          : undefined;
    if (!start) return null;
    onOpen(name);
    const [client, server] = localPorts();
    servers.push(server);
    start(server);
    return client;
  });
  return {
    closeServers() {
      for (const server of servers.splice(0)) server.close();
    },
    async [Symbol.asyncDispose]() {
      uninstall();
      for (const server of servers.splice(0)) server.close();
      await queryChunks([query]);
      await decodeSync(
        Response.json({ responses: [{ status: 'not_modified' }] }),
        1
      );
    },
  };
}

function captureReadOutcomes() {
  const outcomes = new Map<string, string>();
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: (name: string) => ({
      add: (_value: number, attributes?: MetricAttributes) => {
        if (name !== 'sync.work.target') return;
        outcomes.set(
          String(attributes?.['app.sync.target']),
          String(attributes?.['app.outcome'])
        );
      },
    }),
    createHistogram: () => ({ record: () => {} }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return outcomes;
}

test('primeReads warms sync-decode before the first measured load so decode boot stays outside 150 ms', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const events: string[] = [];
  await using _actors = installTrackedActors((name) => {
    events.push(`open:${name}`);
    if (name === 'sync-decode') clock.advance(200);
  });
  const outcomes = captureReadOutcomes();
  const stop = installSyncPerformance(clock.now, {
    cohort: () => 'foreground',
  });
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://sync.test',
    fetchFn: async (_url, init) => {
      events.push(`fetch:${init?.method ?? 'GET'}`);
      if (init?.method === 'OPTIONS')
        return new Response(null, { status: 204 });
      clock.advance(80);
      return Response.json({ responses: [{ status: 'not_modified' }] });
    },
    auth: {
      getAccountId: () => null,
      getDeviceId: () => 'device-1',
      getSessionToken: () => null,
    },
    now: clock.now,
    timers,
  });
  try {
    await client.primeReads();
    expect(events).toContain('open:sync-wire');
    expect(events).toContain('open:sync-decode');

    const replies = await client.postQueries([query]);
    expect(replies).toEqual([{ status: 'not_modified' }]);
    expect(events.filter((event) => event === 'open:sync-decode')).toHaveLength(
      1
    );
    expect(outcomes.get('read-fast')).toBe('good');
    expect(outcomes.get('read-tail')).toBe('good');
  } finally {
    stop();
  }
});

test('query planning opens sync-decode before POST /api/query and recovers after an idle decoder close', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const events: string[] = [];
  await using actors = installTrackedActors((name) => {
    events.push(`open:${name}`);
  });
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://sync.test',
    fetchFn: async () => {
      events.push('fetch:POST');
      return Response.json({ responses: [{ status: 'not_modified' }] });
    },
    auth: {
      getAccountId: () => null,
      getDeviceId: () => 'device-1',
      getSessionToken: () => null,
    },
    now: clock.now,
    timers,
  });

  await client.postQueries([query]);
  const firstOpenIndex = events.indexOf('open:sync-decode');
  const firstFetchIndex = events.indexOf('fetch:POST');
  expect(firstOpenIndex).toBeGreaterThanOrEqual(0);
  expect(firstOpenIndex).toBeLessThan(firstFetchIndex);

  actors.closeServers();
  events.length = 0;

  await client.postQueries([query]);
  const reopenedIndex = events.indexOf('open:sync-decode');
  const secondFetchIndex = events.indexOf('fetch:POST');
  expect(reopenedIndex).toBeGreaterThanOrEqual(0);
  expect(reopenedIndex).toBeLessThan(secondFetchIndex);
});
