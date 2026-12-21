import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@pkgs/pubsub-websocket-server-ts/durable-object-hub';
import { createHubPublisher } from '@pkgs/pubsub-websocket-server-ts/hub-publisher';

const IDLE_MS = 120_000;

const emptyHubState: HubDurableObjectState = {
  storage: {
    get: () => Promise.resolve(undefined),
    put: () => Promise.resolve(undefined),
    delete: () => Promise.resolve(0),
    list: async () => {
      return new Map();
    },
  },
  acceptWebSocket: () => undefined,
  getWebSockets: () => [],
};

// regression: idle-pubsub-hub-slows-readiness
test('a hub holds one timer until it has been idle, so it is not hibernated between publishes', async () => {
  const { clock, timers } = createHarnessClock();
  const HubClass = createHubDurableObjectClass({
    createId: () => 'conn-1',
    logger: createLogger({ name: 'test-hub', now: clock.now }),
    residency: { timers, idleMs: IDLE_MS },
  });
  const hub = new HubClass(emptyHubState);
  const pubsub = createHubPublisher({
    idFromName: (name) => ({ name }),
    get: () => ({ fetch: (request) => hub.fetch(request) }),
  });

  await pubsub.publish('health-ping', { ok: true });
  clock.advance(IDLE_MS - 1);
  await pubsub.publish('health-ping', { ok: true });

  expect(clock.pendingOneShotCount()).toBe(1);
  expect(clock.nextDueAt()).toBe(clock.now() + IDLE_MS);
  clock.advance(IDLE_MS);
  expect(clock.pendingOneShotCount()).toBe(0);
});
