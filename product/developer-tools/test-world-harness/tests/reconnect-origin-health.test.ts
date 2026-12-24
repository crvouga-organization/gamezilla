import { expect, test } from 'bun:test';
import { setOriginAvailability } from '@product/app-root-client/origin-availability-for-env';
import {
  restoreActorConnection,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { harnessClientServerFetch } from '@product/test-world-harness/client-server-fetch';
import { harnessPartitionedError } from '@product/test-world-harness/net';
import { HARNESS_PRIMARY_SERVER_ID } from '@product/test-world-harness/server-nodes';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Capability } from '@platform/test-runtime-shared/runtime-types';
import { virtualScheduler } from './provider-harness-fixture';
import { unwired, unwiredDriver } from './unwired-driver';

type RestoreHarness = Parameters<typeof restoreNetwork.act>[0];

async function flush(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
}

function offlineBoot(servers: readonly string[] = [HARNESS_PRIMARY_SERVER_ID]) {
  const { clock, timers } = createHarnessClock({ startMs: 12_400 });
  let reachable = false;
  const server = harnessClientServerFetch({
    serverUrl: 'https://api.test',
    clock,
    timers,
    fetch: async () => {
      if (!reachable)
        throw harnessPartitionedError('charlie', HARNESS_PRIMARY_SERVER_ID);
      return Response.json({ status: 'ok' });
    },
  });
  const env: object = {};
  setOriginAvailability(env, server.availability);
  const fabricHeals: string[][] = [];
  const s: RestoreHarness = {
    actors: new Map([
      ['charlie', { id: 'charlie', ui: unwiredDriver(), currentPath: unwired }],
    ]),
    runtime: { launchActor: unwired },
    harness: {
      client: async () => env,
      serverIds: () => servers,
      heal: (...ids: string[]) => fabricHeals.push(ids),
    },
    session: {
      caps: new Set<Capability>(['partition']),
      ports: {
        timers,
        ui: { kind: 'bun-webview', webOrigin: 'https://app.test' },
      },
      scheduler: virtualScheduler(),
      advanceTime: () => Promise.resolve(),
      waitForIdle: () => Promise.resolve(),
      network: {
        heal: (serverId: string, actor: string) => {
          expect(servers).toContain(serverId);
          expect(actor).toBe('charlie');
          reachable = true;
        },
        healAll: () => {
          reachable = true;
        },
        partitions: () => [],
      },
    },
  };
  return { clock, server, s, fabricHeals };
}

// regression: harness-reconnect-origin-health
// regression: harness-reconnect-stale-fabric-fixture
test.each(['one', 'all'] as const)(
  'reconnecting %s wakes an offline boot before its backed-off probe',
  async (scope) => {
    const { clock, server, s, fabricHeals } = offlineBoot();
    server.availability.start();
    try {
      await flush();
      for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000]) {
        clock.advance(delay);
        await flush();
      }
      expect(clock.nextDueAt()).toBe(clock.now() + 30_000);
      let resumed = false;
      const recovery = server.availability.waitUntilAvailable().then(() => {
        resumed = true;
      });
      if (scope === 'one')
        await Promise.resolve(restoreActorConnection.act(s, 'charlie'));
      else await Promise.resolve(restoreNetwork.act(s));
      expect(fabricHeals).toEqual(
        scope === 'one' ? [[HARNESS_PRIMARY_SERVER_ID, 'charlie']] : [[]]
      );
      expect(server.availability.getSnapshot().phase).toBe('available');
      await recovery;
      expect(resumed).toBe(true);
    } finally {
      server.availability.stop();
    }
    expect(clock.nextDueAt()).toBeNull();
  }
);

test('reconnecting reaches every server that still runs', async () => {
  const { s, fabricHeals } = offlineBoot(['server-b', 'server-c']);
  await Promise.resolve(restoreActorConnection.act(s, 'charlie'));
  expect(fabricHeals).toEqual([
    ['server-b', 'charlie'],
    ['server-c', 'charlie'],
  ]);
});
