import { expect, mock, test } from 'bun:test';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { createRoomApp } from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import {
  INSTALL_ID,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
  SESSION_BEARER,
  strangersSqlClient,
  TrackingSessionAuth,
} from './room-gateway.fixture';

test.each([
  `Bearer ${SESSION_BEARER}`,
  'Bearer unknown-session',
  `bearer ${SESSION_BEARER}`,
])('requires a room ticket for %s', async (authorization) => {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  const auth = new TrackingSessionAuth(NO_BEARER_AUTH_SERVER, time);
  const store = requestStore(time, strangersSqlClient, auth);
  const host = recordingRoomHost();
  const grants = ['spaces:participate'];
  const decideGrants = mock(() => Promise.resolve(grants));
  const app = createRoomApp(decideGrants);
  const params = new URLSearchParams({
    topic: 'space:the-space',
    anonId: INSTALL_ID,
  });

  for (const upgrade of [false, true]) {
    const headers = new Headers({ Authorization: authorization });
    if (upgrade) headers.set('Upgrade', 'websocket');
    const response = await apiRequestAsyncLocalStorage.run(store, () =>
      app.request(`/room?${params}`, { headers }, { ROOM: host.ROOM })
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'invalid room ticket' });
  }
  expect(auth.bearers).toEqual([]);
  expect(decideGrants).not.toHaveBeenCalled();
  expect(host.names).toEqual([]);
  expect(host.forwarded).toEqual([]);
});
