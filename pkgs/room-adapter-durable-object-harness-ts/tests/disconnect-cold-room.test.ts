import { describe, expect, test } from 'bun:test';
import { createDurableObjectAdapter } from '@pkgs/room-adapter-durable-object-server-ts/adapter';
import type { DurableObjectInstanceState } from '@pkgs/room-adapter-durable-object-shared-ts/types';
import { gameRoomModule } from '@pkgs/room-root-harness-ts/game-room';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { fakeHibernatableSocket, type SocketClose } from './fake-socket';
import { MemoryKv } from './memory-kv';

type RecordedSocket = {
  readonly ws: WebSocket;
  readonly sent: unknown[];
  readonly closed: SocketClose[];
};

function hibernatedSocket(
  person: string,
  grants: readonly string[] = []
): RecordedSocket {
  const sent: unknown[] = [];
  const closed: SocketClose[] = [];
  const ws = fakeHibernatableSocket(
    {
      connId: `conn-${person}`,
      identityRaw: person,
      clientId: `client-${person}`,
      moduleName: gameRoomModule.name,
      topic: 'topic-1',
      traceparent: null,
      grants,
    },
    sent,
    closed
  );
  return { ws, sent, closed };
}

class CountingKv extends MemoryKv {
  readonly calls: string[] = [];

  override async get<T>(key: string): Promise<T | undefined>;
  override async get(key: string): Promise<unknown> {
    this.calls.push(`get:${key}`);
    return super.get(key);
  }

  override async put(key: string, value: unknown): Promise<void>;
  override async put(entries: Record<string, unknown>): Promise<void>;
  override async put(
    key: string | Record<string, unknown>,
    value?: unknown
  ): Promise<void> {
    this.calls.push(
      `put:${typeof key === 'string' ? key : Object.keys(key).join(',')}`
    );
    if (typeof key === 'string') return super.put(key, value);
    return super.put(key);
  }

  override async delete(key: string): Promise<boolean> {
    this.calls.push(`delete:${key}`);
    return super.delete(key);
  }

  override async list<T>(options?: {
    prefix?: string;
    startAfter?: string;
    limit?: number;
  }): Promise<Map<string, T>>;
  override async list(options?: {
    prefix?: string;
    startAfter?: string;
    limit?: number;
  }): Promise<Map<string, unknown>> {
    this.calls.push(`list:${options?.prefix ?? ''}`);
    return super.list(options);
  }
}

function coldRoomObject(sockets: readonly RecordedSocket[]) {
  const storage = new CountingKv();
  let readyCalls = 0;
  const state: DurableObjectInstanceState = {
    storage,
    acceptWebSocket: () => undefined,
    getWebSockets: () => sockets.map((s) => s.ws),
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: () => undefined,
  };
  const RoomObject = createDurableObjectAdapter({
    modules: [
      {
        ...gameRoomModule,
        connections: {
          ...gameRoomModule.connections,
          view: (grants) =>
            grants.includes('authority')
              ? { mode: 'authority' }
              : { mode: 'full' },
        },
      },
    ],
    clock: { now: () => 1 },
    createId: () => 'generated-id',
    telemetry: () => ({ flushWith: () => undefined }),
    serviceIdentity: ROOM_SERVICE_IDENTITY,
    ready: async () => {
      readyCalls += 1;
    },
  });
  return {
    room: new RoomObject(state, {}),
    storageCalls: storage.calls,
    readyCalls: () => readyCalls,
  };
}

function disconnectRequest(identity: string | null): Request {
  return new Request(
    `https://room.internal/room-service?module=${gameRoomModule.name}&topic=topic-1`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'disconnect', identity }),
    }
  );
}

// regression: room-do-cold-disconnect-hydrates-room
describe('room Durable Object: cold disconnect service requests', () => {
  test('returns 204 without hydrating or touching storage when no sockets are connected', async () => {
    const { room, storageCalls, readyCalls } = coldRoomObject([]);
    const single = await room.fetch(disconnectRequest('alice'));
    const all = await room.fetch(disconnectRequest(null));
    expect(single.status).toBe(204);
    expect(all.status).toBe(204);
    expect(readyCalls()).toBe(0);
    expect(storageCalls).toEqual([]);
  });

  test('returns 204 without hydrating when only another actor is connected', async () => {
    const bob = hibernatedSocket('bob');
    const { room, storageCalls, readyCalls } = coldRoomObject([bob]);
    const response = await room.fetch(disconnectRequest('alice'));
    expect(response.status).toBe(204);
    expect(readyCalls()).toBe(0);
    expect(storageCalls).toEqual([]);
    expect(bob.closed).toEqual([]);
  });

  test('restores and closes only the matching socket when the actor is connected', async () => {
    const alice = hibernatedSocket('alice');
    const bob = hibernatedSocket('bob');
    const { room, readyCalls } = coldRoomObject([alice, bob]);
    const response = await room.fetch(disconnectRequest('alice'));
    expect(response.status).toBe(204);
    expect(readyCalls()).toBe(1);
    expect(alice.closed).toEqual([
      { code: 4001, reason: 'Space access ended' },
    ]);
    expect(bob.closed).toEqual([]);
  });

  test('restores and closes all connected sockets when disconnecting everyone', async () => {
    const alice = hibernatedSocket('alice');
    const bob = hibernatedSocket('bob');
    const { room, readyCalls } = coldRoomObject([alice, bob]);
    const response = await room.fetch(disconnectRequest(null));
    expect(response.status).toBe(204);
    expect(readyCalls()).toBe(1);
    expect(alice.closed).toEqual([
      { code: 4001, reason: 'Space access ended' },
    ]);
    expect(bob.closed).toEqual([{ code: 4001, reason: 'Space access ended' }]);
  });
});

function authorityRequest(): Request {
  return new Request(
    `https://room.internal/room-service?module=${gameRoomModule.name}&topic=topic-1`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'authority' }),
    }
  );
}

describe('room Durable Object: cold authority service requests', () => {
  test('reports false without hydrating or touching storage when no sockets are connected', async () => {
    const { room, storageCalls, readyCalls } = coldRoomObject([]);
    const response = await room.fetch(authorityRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authority: false });
    expect(readyCalls()).toBe(0);
    expect(storageCalls).toEqual([]);
  });

  test('reports false without hydrating when only non-authority sockets are connected', async () => {
    const bob = hibernatedSocket('bob', []);
    const { room, storageCalls, readyCalls } = coldRoomObject([bob]);
    const response = await room.fetch(authorityRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authority: false });
    expect(readyCalls()).toBe(0);
    expect(storageCalls).toEqual([]);
  });

  test('reports true without hydrating when a hibernated authority socket is connected', async () => {
    const host = hibernatedSocket('alice', ['authority']);
    const { room, storageCalls, readyCalls } = coldRoomObject([host]);
    const response = await room.fetch(authorityRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authority: true });
    expect(readyCalls()).toBe(0);
    expect(storageCalls).toEqual([]);
  });
});

test('room Durable Object notifies onAuthorityChange when disconnecting the last authority socket', async () => {
  const host = hibernatedSocket('alice', ['authority']);
  const events: { topic: string; online: boolean }[] = [];
  const pending: Promise<unknown>[] = [];
  const state: DurableObjectInstanceState = {
    storage: new CountingKv(),
    acceptWebSocket: () => undefined,
    getWebSockets: () => [host.ws],
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: (promise) => {
      pending.push(promise);
    },
  };
  const RoomObject = createDurableObjectAdapter({
    modules: [
      {
        ...gameRoomModule,
        connections: {
          ...gameRoomModule.connections,
          view: (grants) =>
            grants.includes('authority')
              ? { mode: 'authority' }
              : { mode: 'full' },
        },
      },
    ],
    clock: { now: () => 1 },
    createId: () => 'generated-id',
    telemetry: () => ({ flushWith: () => undefined }),
    serviceIdentity: ROOM_SERVICE_IDENTITY,
    onAuthorityChange: (_env, topic, online) => {
      events.push({ topic, online });
    },
  });
  const room = new RoomObject(state, {});
  const response = await room.fetch(disconnectRequest('alice'));
  expect(response.status).toBe(204);
  await Promise.all(pending);
  expect(events).toEqual([{ topic: 'topic-1', online: false }]);
});
