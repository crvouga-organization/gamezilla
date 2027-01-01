import { expect, test } from 'bun:test';
import {
  decodeHubMux,
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
} from '@platform/pubsub-websocket-server/hub-headers';
import { decodeHubMuxIdentity } from '@platform/pubsub-websocket-server/hub-listen-only';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  SYNC_PROTOCOL_PARAM,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { createPubSubApp } from '@product/app-root-server/pubsub-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import {
  INSTALL_ID,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
  SESSION_BEARER,
  TrackingSessionAuth,
} from './room-gateway.fixture';

function recordingSql(statements: string[]): SqlClient {
  return {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async (q) => {
      statements.push(q.sql);
      return [];
    },
    run: async (q) => {
      statements.push(q.sql);
      return { changes: 0, lastInsertRowid: 0 };
    },
    prepare: () => {
      throw new Error('prepare is not used by pubsub route');
    },
    transaction: async () => {
      throw new Error('transaction is not used by pubsub route');
    },
  };
}

test('pubsub WebSocket upgrade does not read client_config', async () => {
  const statements: string[] = [];
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  const auth = new TrackingSessionAuth(NO_BEARER_AUTH_SERVER, time);
  const store = requestStore(time, recordingSql(statements), auth);
  const hub = recordingRoomHost();
  const app = createPubSubApp(composeSubServers([]));
  const params = new URLSearchParams({
    anonId: INSTALL_ID,
    token: SESSION_BEARER,
    [SYNC_PROTOCOL_PARAM]: String(SYNC_PROTOCOL_VERSION),
  });
  const url = `https://api.example.test/pubsub?${params.toString()}`;

  const response = await apiRequestAsyncLocalStorage.run(store, () =>
    app.request(
      url,
      { headers: { upgrade: 'websocket' } },
      { PUBSUB_HUB: hub.ROOM }
    )
  );

  expect(response.status).toBe(200);
  expect(hub.forwarded).toHaveLength(1);
  expect(statements.some((stmt) => stmt.includes('client_config'))).toBe(false);
});

test('mux_session_ws is rolled out to 100%, strips spoofed client mux headers, and honors override off', async () => {
  const time = createHarnessAdapters({ seed: 2, startMs: 2_000 });
  const auth = new TrackingSessionAuth(NO_BEARER_AUTH_SERVER, time);
  const store = requestStore(time, recordingSql([]), auth);
  const hub = recordingRoomHost();
  const app = createPubSubApp(composeSubServers([]));
  const url = muxUrl();

  const defaultOnRes = await apiRequestAsyncLocalStorage.run(store, () =>
    app.request(
      url,
      {
        headers: {
          upgrade: 'websocket',
          [HUB_MUX_IDENTITY_HEADER]: JSON.stringify({
            a: 'spoofed',
            d: 'spoofed',
            u: 'victim',
          }),
        },
      },
      { PUBSUB_HUB: hub.ROOM }
    )
  );
  expect(defaultOnRes.status).toBe(200);
  expect(
    decodeHubMux(hub.forwarded[0]?.headers.get(HUB_MUX_HEADER) ?? null)
  ).toBe(true);
  const identity = decodeHubMuxIdentity(
    hub.forwarded[0]?.headers.get(HUB_MUX_IDENTITY_HEADER) ?? null
  );
  expect(identity).not.toBeNull();
  expect(identity?.actorId).not.toBe('spoofed');
  expect(identity?.accountId).not.toBe('victim');

  const overrideOffRes = await apiRequestAsyncLocalStorage.run(store, () =>
    app.request(
      url,
      {
        headers: {
          upgrade: 'websocket',
          [HUB_MUX_HEADER]: '1',
          [HUB_MUX_IDENTITY_HEADER]: JSON.stringify({
            a: 'spoofed',
            d: 'spoofed',
            u: 'victim',
          }),
        },
      },
      {
        PUBSUB_HUB: hub.ROOM,
        FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: false }),
      }
    )
  );
  expect(overrideOffRes.status).toBe(200);
  expect(hub.forwarded[1]?.headers.get(HUB_MUX_HEADER)).toBeNull();
  expect(hub.forwarded[1]?.headers.get(HUB_MUX_IDENTITY_HEADER)).toBeNull();
});

function muxUrl() {
  const params = new URLSearchParams({
    anonId: INSTALL_ID,
    token: SESSION_BEARER,
    [SYNC_PROTOCOL_PARAM]: String(SYNC_PROTOCOL_VERSION),
  });
  return `https://api.example.test/pubsub?${params.toString()}`;
}
