import { expect, spyOn, test } from 'bun:test';
import { PubSubHub } from '@apps/product-api-ts/pubsub-hub';
import { hubPublishRequest } from '@pkgs/pubsub-websocket-server-ts/hub-http';

test('the deployed hub does not schedule an idle residency timer so it hibernates cleanly', async () => {
  const scheduled = spyOn(globalThis, 'setTimeout');
  try {
    const hub = new PubSubHub({
      storage: {
        get: async () => undefined,
        put: async () => undefined,
        delete: async () => 0,
        list: async () => new Map(),
      },
      acceptWebSocket: () => undefined,
      getWebSockets: () => [],
    });

    const answer = await hub.fetch(
      hubPublishRequest('health-ping', { ok: true })
    );

    expect(answer.status).toBe(204);
    expect(scheduled.mock.calls).toHaveLength(0);
  } finally {
    scheduled.mockRestore();
  }
});
