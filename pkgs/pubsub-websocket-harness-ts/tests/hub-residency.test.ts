import { expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@pkgs/pubsub-websocket-server-ts/durable-object-hub';
import { createHubPublisher } from '@pkgs/pubsub-websocket-server-ts/hub-publisher';

const emptyHubState: HubDurableObjectState = {
  storage: {
    get: async () => undefined,
    put: async () => undefined,
    delete: async () => 0,
    list: async () => new Map(),
  },
  acceptWebSocket: () => undefined,
  getWebSockets: () => [],
};

// regression: hub-billed-around-the-clock
// regression: idle-pubsub-hub-slows-readiness
test('a hub holds no timer after a publish, so it hibernates and stops being billed', async () => {
  const { clock } = createHarnessClock();
  const timeout = spyOn(globalThis, 'setTimeout');
  const interval = spyOn(globalThis, 'setInterval');
  try {
    const HubClass = createHubDurableObjectClass({
      createId: () => 'conn-1',
      logger: createLogger({ name: 'test-hub', now: clock.now }),
    });
    const hub = new HubClass(emptyHubState);
    const pubsub = createHubPublisher({
      idFromName: (name) => ({ name }),
      get: () => ({ fetch: (request) => hub.fetch(request) }),
    });
    await pubsub.publish('health-ping', { ok: true });
    expect(timeout).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
  } finally {
    timeout.mockRestore();
    interval.mockRestore();
  }
});
