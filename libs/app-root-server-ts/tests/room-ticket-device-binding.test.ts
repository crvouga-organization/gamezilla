import { expect, test } from 'bun:test';
import { createRoomApp } from '@libs/app-root-server-ts/room-route';
import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';
import { ANON_ID_HEADER } from '@libs/auth-shared-ts/session-middleware';
import {
  ACCOUNT_ID,
  INSTALL_ID,
  SESSION_BEARER,
  withTicketFixture,
} from './room-gateway.fixture';

const TOPIC = 'space:the-space';
const app = createRoomApp(async ({ actor }) =>
  actor.accountId === ACCOUNT_ID ? ['spaces:participate'] : []
);

async function issueTicket() {
  const response = await app.request('/room/ticket', {
    method: 'POST',
    headers: {
      [ANON_ID_HEADER]: INSTALL_ID,
      Authorization: `Bearer ${SESSION_BEARER}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ topic: TOPIC }),
  });
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  if (
    typeof body !== 'object' ||
    body === null ||
    !('ticket' in body) ||
    typeof body.ticket !== 'string'
  ) {
    throw new Error('expected a room ticket');
  }
  return body.ticket;
}

function recordingRoomHost() {
  const names: string[] = [];
  const forwarded: Request[] = [];
  return {
    names,
    forwarded,
    ROOM: {
      idFromName: (name: string) => {
        names.push(name);
        return { name };
      },
      get: () => ({
        fetch: (request: Request) => {
          forwarded.push(request);
          return Promise.resolve(new Response(null, { status: 200 }));
        },
      }),
    },
  };
}

test.each([
  ['a different UUID', 'e4123597-6aaa-4593-9014-b531afad2370'],
  ['an invalid UUID', 'invalid-device'],
  ['a missing device ID', null],
])('rejects %s without consuming the room ticket', async (_name, deviceId) => {
  await withTicketFixture(async ({ store }) => {
    await apiRequestAsyncLocalStorage.run(store, async () => {
      const ticket = await issueTicket();
      const params = new URLSearchParams({ topic: TOPIC, ticket });
      if (deviceId !== null) params.set('anonId', deviceId);
      const host = recordingRoomHost();
      const env = { ROOM: host.ROOM };
      const admission = await app.request(`/room?${params}`, {}, env);
      const upgrade = await app.request(
        `/room?${params}`,
        { headers: { upgrade: 'websocket' } },
        env
      );
      expect(admission.status).toBe(401);
      expect(upgrade.status).toBe(401);
      expect(host.names).toEqual([]);
      expect(host.forwarded).toEqual([]);

      params.set('anonId', INSTALL_ID);
      const admitted = await app.request(`/room?${params}`, {}, env);
      expect(admitted.status).toBe(204);
      const replay = await app.request(
        `/room?${params}`,
        { headers: { upgrade: 'websocket' } },
        env
      );
      expect(replay.status).toBe(401);
      expect(host.names).toEqual([]);
      expect(host.forwarded).toEqual([]);
    });
  });
});
