import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import type { RoomGrantsCtx } from '@product/app-module-shared/server';
import {
  createRoomApp,
  ROOM_ACTOR_GRANTS_HEADER,
  ROOM_ACTOR_ID_HEADER,
} from '@product/app-root-server/room-route';
import type { ApiRequestAsyncStore } from '@product/app-root-shared/request-scope';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { AnonUserService } from '@product/auth-shared/anon-user-service';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import {
  ACCOUNT_ID,
  INSTALL_ID,
  knowsNobody,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
  SESSION_BEARER,
  TrackingSessionAuth,
  unusedSqlClient,
  withTicketFixture,
} from './room-gateway.fixture';

const TOPIC = 'space:the-space';
const START_MS = 1_000;

function plainStore(): ApiRequestAsyncStore {
  const time = createHarnessAdapters({ seed: 1, startMs: START_MS });
  return requestStore(
    time,
    knowsNobody,
    new SessionAuth(NO_BEARER_AUTH_SERVER, time)
  );
}

const store = plainStore();

async function withBoundDevice(
  anonymous: boolean,
  body: (store: ApiRequestAsyncStore) => Promise<void>
): Promise<void> {
  const time = createHarnessAdapters({ seed: 1, startMs: START_MS });
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...AUTH_TABLES, ...OUTBOX_TABLES])
    );
    await new AnonUserService(db, time).ensureForDevice({
      deviceId: INSTALL_ID,
      userId: ACCOUNT_ID,
    });
    if (!anonymous)
      await db.run(
        sql`UPDATE auth_users SET is_anon = 0 WHERE id = ${ACCOUNT_ID}`
      );
    await body(
      requestStore(time, db, new SessionAuth(NO_BEARER_AUTH_SERVER, time))
    );
  } finally {
    await db.disconnect();
  }
}

function grantingAndRecording(seen: RoomGrantsCtx[]) {
  return (ctx: RoomGrantsCtx): Promise<readonly string[]> => {
    seen.push(ctx);
    return Promise.resolve(['spaces:participate', 'spaces:select-game']);
  };
}

function grantsOnlyForAccount(ctx: RoomGrantsCtx): Promise<readonly string[]> {
  return Promise.resolve(
    ctx.actor.accountId === ACCOUNT_ID ? ['spaces:participate'] : []
  );
}

async function upgrade(
  grantsFor: (ctx: RoomGrantsCtx) => Promise<readonly string[]>,
  headers: Record<string, string>,
  requestStore = store,
  query = ''
) {
  const host = recordingRoomHost();
  const app = createRoomApp(grantsFor);
  const response = await apiRequestAsyncLocalStorage.run(requestStore, () =>
    app.request(
      `/room?topic=${encodeURIComponent(TOPIC)}&anonId=${INSTALL_ID}${query}`,
      { headers: { upgrade: 'websocket', ...headers } },
      { ROOM: host.ROOM }
    )
  );
  return { response, forwarded: host.forwarded, names: host.names };
}

describe('room gateway: the grants a connection is admitted with', () => {
  // regression: room-guest-identity-uses-install
  test('a guest connects as the same account that started their space', async () => {
    await withBoundDevice(true, async (boundStore) => {
      const seen: RoomGrantsCtx[] = [];
      const result = await upgrade(grantingAndRecording(seen), {}, boundStore);
      expect(result.response.status).toBe(200);
      expect(result.forwarded[0]?.headers.get(ROOM_ACTOR_ID_HEADER)).toBe(
        ACCOUNT_ID
      );
      expect(seen[0]?.actor).toEqual({
        memberId: ACCOUNT_ID,
        accountId: ACCOUNT_ID,
        deviceId: INSTALL_ID,
      });
    });
  });

  test('an unauthenticated device cannot claim its bound signed-in account', async () => {
    await withBoundDevice(false, async (boundStore) => {
      const result = await upgrade(grantsOnlyForAccount, {}, boundStore);
      expect(result.response.status).toBe(403);
      expect(result.forwarded).toEqual([]);
    });
  });

  test('a client cannot forge grants: its own value is replaced', async () => {
    const result = await upgrade(() => Promise.resolve([]), {
      [ROOM_ACTOR_GRANTS_HEADER]: 'spaces:select-game',
    });
    expect(result.response.status).toBe(403);
    expect(await result.response.json()).toEqual({ error: 'not in the space' });
    expect(result.forwarded).toEqual([]);
  });
});

describe('room gateway: the decisions forwarded to the space', () => {
  test('forwards what the subs decided for the resolved actor', async () => {
    const seen: RoomGrantsCtx[] = [];
    const result = await upgrade((ctx) => {
      seen.push(ctx);
      return Promise.resolve(['spaces:participate', 'spaces:select-game']);
    }, {});
    expect(result.response.status).toBe(200);
    expect(result.forwarded).toHaveLength(1);
    const request = present(result.forwarded[0], 'result.forwarded[0]');
    expect(request.headers.get(ROOM_ACTOR_GRANTS_HEADER)).toBe(
      'spaces:participate,spaces:select-game'
    );
    expect(request.headers.get(ROOM_ACTOR_ID_HEADER)).toBe(INSTALL_ID);
    const askedBeforeAndAfterConnecting = [
      TOPIC,
      { memberId: INSTALL_ID, deviceId: INSTALL_ID, accountId: null },
      START_MS,
    ];
    expect(seen.map((ctx) => [ctx.topic, ctx.actor, ctx.nowMs])).toEqual([
      askedBeforeAndAfterConnecting,
      askedBeforeAndAfterConnecting,
    ]);
  });

  test('a failed decision opens no connection to the space, and is no refusal', async () => {
    const result = await upgrade(() => Promise.reject(new Error('db down')), {
      [ROOM_ACTOR_GRANTS_HEADER]: 'spaces:select-game',
    });
    expect(result.response.status).toBe(503);
    expect(result.forwarded).toEqual([]);
  });
});

async function askAdmission(
  grantsFor: (ctx: RoomGrantsCtx) => Promise<readonly string[]>,
  query: string,
  requestStore = store,
  headers: Record<string, string> = {}
) {
  const host = recordingRoomHost();
  const app = createRoomApp(grantsFor);
  const response = await apiRequestAsyncLocalStorage.run(requestStore, () =>
    app.request(
      `/room?topic=${encodeURIComponent(TOPIC)}&anonId=${INSTALL_ID}${query}`,
      { headers },
      { ROOM: host.ROOM }
    )
  );
  return { response, forwarded: host.forwarded, names: host.names };
}

class RejectingSessionAuth extends SessionAuth {
  override async resolveAuthContext(): Promise<
    Readonly<Record<string, unknown>>
  > {
    throw new Error('auth:expired');
  }
}

describe('room gateway: whether a device would be admitted, without connecting', () => {
  test('a device in the space is admitted', async () => {
    const result = await askAdmission(
      () => Promise.resolve(['spaces:participate']),
      ''
    );
    expect(result.response.status).toBe(204);
    expect(result.forwarded).toEqual([]);
  });

  test('a device not in the space is refused, saying why', async () => {
    const result = await askAdmission(() => Promise.resolve([]), '');
    expect(result.response.status).toBe(403);
    expect(await result.response.json()).toEqual({ error: 'not in the space' });
    expect(result.forwarded).toEqual([]);
  });

  test('a session the gateway does not recognise is not a refusal by the room', async () => {
    const time = createHarnessAdapters({ seed: 1, startMs: START_MS });
    const result = await askAdmission(
      grantsOnlyForAccount,
      '',
      requestStore(
        time,
        unusedSqlClient,
        new RejectingSessionAuth(NO_BEARER_AUTH_SERVER, time)
      ),
      { Authorization: 'Bearer expired-session' }
    );
    expect(result.response.status).toBe(401);
    expect(result.forwarded).toEqual([]);
  });

  test('a decision that failed is not a refusal', async () => {
    const result = await askAdmission(
      () => Promise.reject(new Error('db down')),
      ''
    );
    expect(result.response.status).toBe(503);
    expect(result.forwarded).toEqual([]);
  });

  test('a host without room bindings still answers', async () => {
    const app = createRoomApp(() => Promise.resolve(['spaces:participate']));
    const response = await apiRequestAsyncLocalStorage.run(store, () =>
      app.request(
        `/room?topic=${encodeURIComponent(TOPIC)}&anonId=${INSTALL_ID}`
      )
    );
    expect(response.status).toBe(204);
  });
});

function requestTicket(
  store: ApiRequestAsyncStore,
  topic: string,
  authorization?: string
): Promise<Response> {
  const app = createRoomApp(grantsOnlyForAccount);
  const headers = new Headers({
    [ANON_ID_HEADER]: INSTALL_ID,
    'Content-Type': 'application/json',
  });
  if (authorization !== undefined) headers.set('Authorization', authorization);
  return apiRequestAsyncLocalStorage.run(store, async () =>
    app.request('/room/ticket', {
      method: 'POST',
      headers,
      body: JSON.stringify({ topic }),
    })
  );
}

async function issueTicket(
  store: ApiRequestAsyncStore,
  topic = TOPIC
): Promise<string> {
  const response = await requestTicket(
    store,
    topic,
    `Bearer ${SESSION_BEARER}`
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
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

function ticketQuery(ticket: string): string {
  return `&ticket=${encodeURIComponent(ticket)}`;
}

async function expectInvalidTicket(
  store: ApiRequestAsyncStore,
  ticket: string
) {
  const admission = await askAdmission(
    grantingAndRecording([]),
    ticketQuery(ticket),
    store
  );
  const connection = await upgrade(
    grantingAndRecording([]),
    {},
    store,
    ticketQuery(ticket)
  );
  for (const result of [admission, connection]) {
    expect(result.response.status).toBe(401);
    expect(result.names).toEqual([]);
    expect(result.forwarded).toEqual([]);
  }
}

test('a query token cannot authenticate a session that works in a header', async () => {
  const time = createHarnessAdapters({ seed: 1, startMs: START_MS });
  const auth = new TrackingSessionAuth(NO_BEARER_AUTH_SERVER, time);
  const store = requestStore(time, unusedSqlClient, auth);
  const query = `&token=${SESSION_BEARER}`;
  const admission = await askAdmission(grantsOnlyForAccount, query, store);
  const connection = await upgrade(grantsOnlyForAccount, {}, store, query);
  expect(admission.response.status).toBe(403);
  expect(admission.forwarded).toEqual([]);
  expect(connection.response.status).toBe(403);
  expect(connection.forwarded).toEqual([]);
  expect(auth.bearers).toEqual([null, null]);

  const header = await upgrade(
    grantsOnlyForAccount,
    { Authorization: `Bearer ${SESSION_BEARER}` },
    store
  );
  expect(header.response.status).toBe(401);
  expect(await header.response.json()).toEqual({
    error: 'invalid room ticket',
  });
  expect(header.names).toEqual([]);
  expect(header.forwarded).toEqual([]);
  expect(auth.bearers).toEqual([null, null]);
});

describe('room gateway authentication', () => {
  test('an admission ticket supplies the account and is refused on reuse', async () => {
    await withTicketFixture(async ({ store, auth }) => {
      const ticket = await issueTicket(store);
      const admission = await askAdmission(
        grantsOnlyForAccount,
        ticketQuery(ticket),
        store
      );
      expect(admission.response.status).toBe(204);
      await expectInvalidTicket(store, ticket);
      expect(auth.bearers).toEqual([`Bearer ${SESSION_BEARER}`]);
    });
  });

  test('an upgrade ticket supplies the account and is refused on reuse', async () => {
    await withTicketFixture(async ({ store, auth }) => {
      const ticket = await issueTicket(store);
      const connection = await upgrade(
        grantsOnlyForAccount,
        {},
        store,
        ticketQuery(ticket)
      );
      expect(connection.response.status).toBe(200);
      const forwarded = present(connection.forwarded[0], 'forwarded request');
      expect(forwarded.headers.get(ROOM_ACTOR_ID_HEADER)).toBe(ACCOUNT_ID);
      expect(new URL(forwarded.url).searchParams.has('ticket')).toBe(false);
      await expectInvalidTicket(store, ticket);
      expect(auth.bearers).toEqual([`Bearer ${SESSION_BEARER}`]);
    });
  });

  test('minting refuses missing and unknown sessions for a bound guest', async () => {
    await withBoundDevice(true, async (store) => {
      const missing = await requestTicket(store, TOPIC);
      const unknown = await requestTicket(store, TOPIC, 'Bearer unknown');
      expect(missing.status).toBe(401);
      expect(unknown.status).toBe(401);
    });
  });
});

test('redeeming a ticket keeps its id for one lifetime after expiry', async () => {
  await withTicketFixture(async ({ store, time }) => {
    const admit = async (ticket: string) =>
      (await askAdmission(grantsOnlyForAccount, ticketQuery(ticket), store))
        .response.status;
    expect(await admit(await issueTicket(store))).toBe(204);
    time.clock.advance(30_000);
    const liveTicket = await issueTicket(store);
    expect(await admit(liveTicket)).toBe(204);
    time.clock.advance(90_000);
    expect(await admit(await issueTicket(store))).toBe(204);
    const retained = await store.sqlClient.query(sql<{ id: string }>`
      SELECT id FROM auth_consumed_room_tickets
    `);
    expect(retained).toHaveLength(2);
    await expectInvalidTicket(store, liveTicket);
  });
});

describe('room gateway rejects invalid tickets', () => {
  test('a ticket for another topic is refused', async () => {
    await withTicketFixture(async ({ store }) => {
      await expectInvalidTicket(
        store,
        await issueTicket(store, 'space:elsewhere')
      );
    });
  });

  test('a ticket expires at 60 seconds', async () => {
    await withTicketFixture(async ({ store, time }) => {
      const ticket = await issueTicket(store);
      time.clock.advance(60_000);
      await expectInvalidTicket(store, ticket);
    });
  });

  test('a ticket with a changed signature is refused', async () => {
    await withTicketFixture(async ({ store }) => {
      const ticket = await issueTicket(store);
      const sigStart = ticket.indexOf('.') + 1;
      const changed = ticket[sigStart] === 'A' ? 'B' : 'A';
      await expectInvalidTicket(
        store,
        `${ticket.slice(0, sigStart)}${changed}${ticket.slice(sigStart + 1)}`
      );
    });
  });
});

function countingRoomNamespace() {
  const calls: string[] = [];
  return {
    calls,
    ROOM: {
      idFromName: (name: string) => {
        calls.push(`idFromName:${name}`);
        return { name };
      },
      get: () => {
        calls.push('get');
        return {
          fetch: () => {
            calls.push('fetch');
            return Promise.resolve(new Response(null, { status: 200 }));
          },
        };
      },
    },
  };
}

async function askTopic(
  topic: string,
  grants: readonly string[],
  upgrade: boolean
) {
  const host = countingRoomNamespace();
  const app = createRoomApp(() => Promise.resolve(grants));
  const response = await apiRequestAsyncLocalStorage.run(store, () =>
    app.request(
      `/room?topic=${encodeURIComponent(topic)}&anonId=${INSTALL_ID}`,
      upgrade ? { headers: { upgrade: 'websocket' } } : {},
      { ROOM: host.ROOM }
    )
  );
  return { response, calls: host.calls };
}

describe('room gateway: topics that are not a space or a match', () => {
  test('an unknown prefix or an empty id is refused and no room is created', async () => {
    const tooLong = `space:${'a'.repeat(251)}`;
    expect(tooLong.length).toBe(257);
    for (const topic of [
      'other:abc',
      'space:',
      'space:a:b',
      'chess-match:',
      'chess-match:rematch:',
      'chess-match:rematch:rematch:rematch:abc',
      'chess-match:foo:bar',
      tooLong,
    ]) {
      for (const upgrade of [true, false]) {
        const result = await askTopic(topic, ['spaces:participate'], upgrade);
        expect(result.response.status).toBe(403);
        expect(await result.response.json()).toEqual({ error: 'unknown room' });
        expect(result.calls).toEqual([]);
      }
    }
  });

  test('a match id or a rematch of one still reaches the room', async () => {
    const gameId = '68148fea-7fbd-4134-ae05-4b35fbfa1bcb';
    for (const topic of [
      `chess-match:${gameId}`,
      `chess-match:rematch:${gameId}`,
      `chess-match:rematch:rematch:${gameId}`,
      'chess-match:alice+bob',
    ]) {
      const result = await askTopic(topic, ['chess:multiplayer-watch'], true);
      expect(result.response.status).toBe(200);
      expect(result.calls[0]).toBe(`idFromName:${topic}`);
    }
  });

  test('a space id of 256 characters still reaches the room', async () => {
    const topic = `space:${'a'.repeat(250)}`;
    expect(topic.length).toBe(256);
    const result = await askTopic(topic, ['spaces:participate'], true);
    expect(result.response.status).toBe(200);
    expect(result.calls[0]).toBe(`idFromName:${topic}`);
  });
});

describe('room gateway: edge rate limit', () => {
  test('rejects WebSocket upgrades with 429 and hashed key before grant lookup', async () => {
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

  test('fails open when ROOM_LIMITER throws', async () => {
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
});
