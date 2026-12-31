import { expect, test } from 'bun:test';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { createRoomApp } from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import {
  INSTALL_ID,
  knowsNobody,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
} from './room-gateway.fixture';

const TOPIC = 'space:the-space';
const START_MS = 1_000;
const time = createHarnessAdapters({ seed: 1, startMs: START_MS });
const store = requestStore(
  time,
  knowsNobody,
  new SessionAuth(NO_BEARER_AUTH_SERVER, time)
);

test('room gateway edge rate limit: rejects WebSocket upgrades with 429 and hashed key before grant lookup', async () => {
  const host = recordingRoomHost();
  let grantCalls = 0;
  const seenKeys: string[] = [];
  const ip = '203.0.113.77';
  const app = createRoomApp(() => {
    grantCalls += 1;
    return Promise.resolve(['spaces:participate']);
  });

  const denied = await apiRequestAsyncLocalStorage.run(store, () =>
    app.request(
      `/room?topic=${encodeURIComponent(TOPIC)}&anonId=${INSTALL_ID}`,
      { headers: { upgrade: 'websocket', 'cf-connecting-ip': ip } },
      {
        ROOM: host.ROOM,
        ROOM_LIMITER: {
          limit: ({ key }: { readonly key: string }) => {
            seenKeys.push(key);
            return Promise.resolve({ success: false });
          },
        },
      }
    )
  );
  expect(denied.status).toBe(429);
  expect(denied.headers.get('retry-after')).toBe('60');
  expect(await denied.json()).toEqual({ error: 'rate_limited' });
  expect(grantCalls).toBe(0);
  expect(host.forwarded).toEqual([]);
  expect(seenKeys).toHaveLength(1);
  expect(seenKeys[0]).toMatch(/^room:upgrade:[0-9a-f]{32}$/);
  expect(seenKeys[0]).not.toContain(ip);

  const admission = await apiRequestAsyncLocalStorage.run(store, () =>
    app.request(
      `/room?topic=${encodeURIComponent(TOPIC)}&anonId=${INSTALL_ID}`,
      { headers: { 'cf-connecting-ip': ip } },
      {
        ROOM: host.ROOM,
        ROOM_LIMITER: {
          limit: () => Promise.resolve({ success: false }),
        },
      }
    )
  );
  expect(admission.status).toBe(204);
  expect(grantCalls).toBe(1);
});

test('room gateway edge rate limit: fails open when ROOM_LIMITER throws', async () => {
  const host = recordingRoomHost();
  const app = createRoomApp(() => Promise.resolve(['spaces:participate']));
  const response = await apiRequestAsyncLocalStorage.run(store, () =>
    app.request(
      `/room?topic=${encodeURIComponent(TOPIC)}&anonId=${INSTALL_ID}`,
      { headers: { upgrade: 'websocket' } },
      {
        ROOM: host.ROOM,
        ROOM_LIMITER: {
          limit: () => Promise.reject(new Error('limiter unavailable')),
        },
      }
    )
  );
  expect(response.status).toBe(200);
  expect(host.forwarded).toHaveLength(1);
});
