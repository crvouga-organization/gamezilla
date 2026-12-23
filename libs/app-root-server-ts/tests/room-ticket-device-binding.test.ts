import { expect, test } from 'bun:test';
import { createRoomApp } from '@libs/app-root-server-ts/room-route';
import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';
import { ANON_ID_HEADER } from '@libs/auth-shared-ts/session-middleware';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  ACCOUNT_ID,
  INSTALL_ID,
  recordingRoomHost,
  SESSION_BEARER,
  withTicketFixture,
} from './room-gateway.fixture';

const TOPIC = 'space:the-space';
const app = createRoomApp(
  ({ actor }) =>
    new Promise((resolve) => {
      resolve(actor.accountId === ACCOUNT_ID ? ['spaces:participate'] : []);
    })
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

test('the signed room ticket payload omits the minting install ID', async () => {
  await withTicketFixture(async ({ store }) => {
    await apiRequestAsyncLocalStorage.run(store, async () => {
      const ticket = await issueTicket();
      const encoded = ticket.slice(0, ticket.indexOf('.'));
      const payload = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
      const claims: unknown = JSON.parse(payload);
      expect(claims).toMatchObject({
        accountId: ACCOUNT_ID,
        topic: TOPIC,
      });
      if (
        typeof claims !== 'object' ||
        claims === null ||
        !('jti' in claims) ||
        !('expiresAtMs' in claims)
      ) {
        throw new Error('Expected ticket claims');
      }
      expect(Object.keys(claims).sort()).toEqual([
        'accountId',
        'expiresAtMs',
        'jti',
        'topic',
      ]);
      expect(typeof claims.jti).toBe('string');
      expect(typeof claims.expiresAtMs).toBe('number');
      expect(payload).not.toContain(INSTALL_ID);
    });
  });
});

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
      const consumed = await store.sqlClient.query(sql<{ id: string }>`
        SELECT id FROM auth_consumed_room_tickets
      `);
      expect(consumed).toEqual([]);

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

test('a valid ticket cannot admit an outdated space schema', async () => {
  await withTicketFixture(async ({ store }) => {
    await apiRequestAsyncLocalStorage.run(store, async () => {
      const params = new URLSearchParams({
        topic: TOPIC,
        module: 'space',
        ticket: await issueTicket(),
        anonId: INSTALL_ID,
      });
      const host = recordingRoomHost();
      const env = { ROOM: host.ROOM };
      const upgrade = { headers: { upgrade: 'websocket' } };
      for (const init of [{}, upgrade]) {
        const refusal = await app.request(`/room?${params}`, init, env);
        expect(refusal.status).toBe(403);
        expect(await refusal.json()).toEqual({ error: 'upgrade_required' });
      }
      params.set('roomSchema', '1');
      expect((await app.request(`/room?${params}`, upgrade, env)).status).toBe(
        403
      );
      expect(host.forwarded).toEqual([]);
      params.set('roomSchema', '2');
      const accepted = await app.request(`/room?${params}`, upgrade, env);
      expect(accepted.status).toBe(200);
      expect(host.forwarded[0]?.url).toContain('roomSchema=2');
    });
  });
});

test('a missing issued binding rejects a valid ticket without consuming it', async () => {
  await withTicketFixture(async ({ store }) => {
    await apiRequestAsyncLocalStorage.run(store, async () => {
      const ticket = await issueTicket();
      await store.sqlClient.run(sql`DELETE FROM auth_issued_room_tickets`);
      const params = new URLSearchParams({
        topic: TOPIC,
        ticket,
        anonId: INSTALL_ID,
      });
      const admission = await app.request(`/room?${params}`);
      expect(admission.status).toBe(401);
      const consumed = await store.sqlClient.query(sql<{ id: string }>`
        SELECT id FROM auth_consumed_room_tickets
      `);
      expect(consumed).toEqual([]);
    });
  });
});

test('minting retains issued bindings for one lifetime after expiry', async () => {
  await withTicketFixture(async ({ store, time }) => {
    const originalExpiry = new Date(time.clock.now() + 60_000).toISOString();
    const originalBinding = () =>
      store.sqlClient.query(sql<{ id: string }>`
      SELECT id FROM auth_issued_room_tickets WHERE expires_at = ${originalExpiry}
    `);
    await apiRequestAsyncLocalStorage.run(store, async () => {
      await issueTicket();
      time.clock.advance(119_999);
      await issueTicket();
      expect(await originalBinding()).toHaveLength(1);
      time.clock.advance(1);
      await issueTicket();
      expect(await originalBinding()).toEqual([]);
    });
  });
});

test('minting and consuming a ticket run read committed so racing prunes never conflict', async () => {
  await withTicketFixture(async ({ store }) => {
    const modes: (string | undefined)[] = [];
    const inner = store.sqlClient;
    const watched = {
      ...inner,
      query: inner.query.bind(inner),
      run: inner.run.bind(inner),
      prepare: inner.prepare.bind(inner),
      transaction: <T>(
        fn: Parameters<typeof inner.transaction<T>>[0],
        mode?: Parameters<typeof inner.transaction<T>>[1]
      ) => {
        modes.push(mode);
        return inner.transaction(fn, mode);
      },
    };
    await apiRequestAsyncLocalStorage.run(
      { ...store, sqlClient: watched },
      async () => {
        const ticket = await issueTicket();
        const params = new URLSearchParams({
          topic: TOPIC,
          ticket,
          anonId: INSTALL_ID,
        });
        const admitted = await app.request(
          `/room?${params}`,
          {},
          {
            ROOM: recordingRoomHost().ROOM,
          }
        );
        expect(admitted.status).toBe(204);
        expect(modes).toEqual(['read-committed', 'read-committed']);
      }
    );
  });
});
