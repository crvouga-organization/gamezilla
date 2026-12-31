import { describe, expect, test } from 'bun:test';
import { PubSubHub } from '@apps/api/pubsub-hub';
import { PUBSUB_HUB_NAME } from '@platform/pubsub-websocket-server/hub-http';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  createLazyRoomServerDurableObject,
  type DurableObjectInstanceState,
} from '@product/room-app-server/lazy-room-server-durable-object';
import {
  queryOnlineRoomAuthorities,
  ROOM_AUTHORITY_HUB_NAME,
  reportRoomAuthority,
} from '@product/room-app-server/room-authority-hub';
import { spaceConnectionView } from '@product/spaces-shared/space-module';

function createMemoryHubStorage() {
  const data = new Map<string, unknown>();
  return {
    get: async (key: string) => data.get(key),
    put: async (entries: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(entries)) {
        data.set(key, value);
      }
    },
    delete: async (keys: string[]) => {
      let removed = 0;
      for (const key of keys) {
        if (data.delete(key)) removed += 1;
      }
      return removed;
    },
    list: async (options: { readonly prefix: string }) => {
      const matched = new Map<string, unknown>();
      for (const [key, value] of data.entries()) {
        if (key.startsWith(options.prefix)) matched.set(key, value);
      }
      return matched;
    },
  };
}

function createHubNamespace(
  storage: ReturnType<typeof createMemoryHubStorage>
) {
  const getOptions: ({ readonly locationHint?: string } | undefined)[] = [];
  const hub = new PubSubHub({
    storage,
    acceptWebSocket: () => undefined,
    getWebSockets: () => [],
  });
  return {
    getOptions,
    idFromName: (name: string) => ({ name }),
    get: (_id: object, options?: { readonly locationHint?: string }) => {
      getOptions.push(options);
      return { fetch: (request: Request) => hub.fetch(request) };
    },
  };
}

type HibernatableSocket = WebSocket & {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

function fakeHibernatedSocket(attachment: Record<string, unknown>): WebSocket {
  const socket: HibernatableSocket = {
    accept: () => undefined,
    binaryType: 'blob',
    bufferedAmount: 0,
    extensions: '',
    onclose: null,
    onerror: null,
    onmessage: null,
    onopen: null,
    protocol: '',
    readyState: 1,
    url: '',
    CONNECTING: 0,
    OPEN: 1,
    CLOSING: 2,
    CLOSED: 3,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
    close: () => undefined,
    send: () => undefined,
    deserializeAttachment: () => attachment,
    serializeAttachment: () => undefined,
  };
  return socket;
}

function authorityProbe(topic: string, moduleName = 'space'): Request {
  return new Request(
    `https://room-service/room-service?module=${moduleName}&topic=${encodeURIComponent(topic)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'authority' }),
    }
  );
}

function createColdRoomState(
  sockets: WebSocket[],
  pending: Promise<unknown>[] = []
): DurableObjectInstanceState {
  const storage: DurableObjectInstanceState['storage'] = {
    get: async () => undefined,
    put: async () => undefined,
    delete: async () => false,
    deleteAll: async () => undefined,
    list: async () => new Map(),
    transaction: async (fn) => fn(storage),
  };
  return {
    storage,
    acceptWebSocket: () => undefined,
    getWebSockets: () => sockets,
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: (work) => {
      pending.push(work);
    },
  };
}

describe('PubSubHub room authority index', () => {
  test('uses the same singleton hub name and space authority grant as runtime modules', () => {
    expect(ROOM_AUTHORITY_HUB_NAME).toBe(PUBSUB_HUB_NAME);
    expect(PERMISSION.spacesRunRoom).toBe('spaces:run-room');
    expect(spaceConnectionView([PERMISSION.spacesRunRoom])).toEqual({
      mode: 'authority',
    });
  });

  test('tracks online room authorities, preserves rank order, and survives hub restart', async () => {
    const storage = createMemoryHubStorage();
    const hubA = createHubNamespace(storage);

    await reportRoomAuthority(hubA, 'space:b', true);
    await reportRoomAuthority(hubA, 'space:a', true);
    await reportRoomAuthority(hubA, 'space:c', true);
    await reportRoomAuthority(hubA, 'space:b', false);

    expect(
      await queryOnlineRoomAuthorities(hubA, [
        'space:c',
        'space:b',
        'space:a',
        'space:a',
      ])
    ).toEqual(['space:c', 'space:a']);

    const hubB = createHubNamespace(storage);
    expect(
      await queryOnlineRoomAuthorities(hubB, ['space:a', 'space:b', 'space:c'])
    ).toEqual(['space:a', 'space:c']);
    expect(hubA.getOptions.every((o) => o?.locationHint === 'enam')).toBe(true);
    expect(hubB.getOptions).toEqual([{ locationHint: 'enam' }]);
  });
});

test('LazyRoomServerDurableObject answers authority probes without loading room-boot when empty or hibernated', async () => {
  let loads = 0;
  const LazyRoom = createLazyRoomServerDurableObject<Record<string, never>>(
    async () => {
      loads += 1;
      throw new Error('should not load room-boot on cold authority probe');
    },
    {
      hasAuthorityGrants: (moduleName, grants) =>
        moduleName === 'space'
          ? grants.includes(PERMISSION.spacesRunRoom)
          : undefined,
    }
  );

  const empty = await new LazyRoom(createColdRoomState([]), {}).fetch(
    authorityProbe('space:empty')
  );
  expect(await empty.json()).toEqual({ authority: false });

  const guestOnly = await new LazyRoom(
    createColdRoomState([
      fakeHibernatedSocket({
        moduleName: 'space',
        topic: 'space:guest',
        grants: [],
      }),
    ]),
    {}
  ).fetch(authorityProbe('space:guest'));
  expect(await guestOnly.json()).toEqual({ authority: false });

  const hosted = await new LazyRoom(
    createColdRoomState([
      fakeHibernatedSocket({
        moduleName: 'space',
        topic: 'space:live',
        grants: [PERMISSION.spacesRunRoom],
      }),
    ]),
    {}
  ).fetch(authorityProbe('space:live'));
  expect(await hosted.json()).toEqual({ authority: true });
  expect(loads).toBe(0);
});

test('LazyRoomServerDurableObject marks authority offline in PubSubHub on cold hibernated webSocketClose without loading room-boot', async () => {
  const storage = createMemoryHubStorage();
  const hub = createHubNamespace(storage);
  await reportRoomAuthority(hub, 'space:hibernated', true);

  let loads = 0;
  const pending: Promise<unknown>[] = [];
  const LazyRoom = createLazyRoomServerDurableObject<{
    readonly PUBSUB_HUB: typeof hub;
  }>(
    async () => {
      loads += 1;
      throw new Error('should not load room-boot on cold webSocketClose');
    },
    {
      hasAuthorityGrants: (moduleName, grants) =>
        moduleName === 'space'
          ? grants.includes(PERMISSION.spacesRunRoom)
          : undefined,
      onAuthorityChange: (env, topic, online) =>
        reportRoomAuthority(env.PUBSUB_HUB, topic, online),
    }
  );

  const hostSocket = fakeHibernatedSocket({
    moduleName: 'space',
    topic: 'space:hibernated',
    grants: [PERMISSION.spacesRunRoom],
  });
  const room = new LazyRoom(createColdRoomState([hostSocket], pending), {
    PUBSUB_HUB: hub,
  });
  await room.webSocketClose?.(hostSocket, 1000, 'bye');
  await Promise.all(pending);

  expect(loads).toBe(0);
  expect(await queryOnlineRoomAuthorities(hub, ['space:hibernated'])).toEqual(
    []
  );
});
