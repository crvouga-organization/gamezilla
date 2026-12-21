import { expect, spyOn, test } from 'bun:test';
import { PubSubHub } from '@apps/product-api-ts/pubsub-hub';
import { hubPublishRequest } from '@pkgs/pubsub-websocket-server-ts/hub-http';

const CRON_INTERVAL_MS = 60_000;

test('the deployed hub stays in memory for longer than the cron interval', async () => {
  const scheduled = spyOn(globalThis, 'setTimeout');
  try {
    const hub = new PubSubHub({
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
    });

    const answer = await hub.fetch(
      hubPublishRequest('health-ping', { ok: true })
    );

    expect(answer.status).toBe(204);
    const holds = scheduled.mock.calls.map(([, ms]) => ms ?? 0);
    expect(Math.max(0, ...holds)).toBeGreaterThan(CRON_INTERVAL_MS);
  } finally {
    scheduled.mockRestore();
  }
});
