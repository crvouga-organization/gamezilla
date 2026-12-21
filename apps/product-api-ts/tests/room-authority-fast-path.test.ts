import { expect, test } from 'bun:test';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  createLazyRoomServerDurableObject,
  type DurableObjectInstanceState,
} from '@libs/room-app-server-ts/lazy-room-server-durable-object';
import {
  authorityIndexRequest,
  ROOM_AUTHORITY_INDEX_TOPIC,
} from '@libs/room-app-shared-ts/authority-index';
import { createRoomService } from '@libs/room-app-shared-ts/create-room-service';
import { SPACE_ROOM_MODULE_NAME } from '@libs/sub-shared-ts/room-schema';
import { SPACE_ROOM_AUTHORITY_GRANT } from '../src/room';

type KvStorage = DurableObjectInstanceState['storage'];

class MemoryStorage implements KvStorage {
  private readonly entries = new Map<string, unknown>();

  async get<T = unknown>(key: string): Promise<T | undefined>;
  async get(key: string): Promise<unknown> {
    return this.entries.get(key);
  }

  async put(key: string, value: unknown): Promise<void>;
  async put(entries: Record<string, unknown>): Promise<void>;
  async put(
    keyOrEntries: string | Record<string, unknown>,
    value?: unknown
  ): Promise<void> {
    if (typeof keyOrEntries === 'string') {
      this.entries.set(keyOrEntries, value);
      return;
    }
    for (const [k, v] of Object.entries(keyOrEntries)) {
      this.entries.set(k, v);
    }
  }

  async delete(key: string): Promise<boolean> {
    return this.entries.delete(key);
  }

  async list<T = unknown>(options?: {
    prefix?: string;
  }): Promise<Map<string, T>>;
  async list(options?: { prefix?: string }): Promise<Map<string, unknown>> {
    const prefix = options?.prefix ?? '';
    const out = new Map<string, unknown>();
    for (const [k, v] of this.entries) {
      if (k.startsWith(prefix)) out.set(k, v);
    }
    return out;
  }

  async transaction<T>(body: (inner: KvStorage) => Promise<T>): Promise<T> {
    return body(this);
  }
}

type HibernatableSocket = WebSocket & {
  accept(): void;
  deserializeAttachment(): unknown;
  serializeAttachment(value: unknown): void;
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

function createState(args: {
  readonly storage?: KvStorage;
  readonly sockets?: readonly WebSocket[];
  readonly waitUntilPromises?: Promise<unknown>[];
}): DurableObjectInstanceState {
  const storage = args.storage ?? new MemoryStorage();
  const sockets = [...(args.sockets ?? [])];
  return {
    storage,
    acceptWebSocket: () => undefined,
    getWebSockets: () => sockets,
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: (promise) => {
      args.waitUntilPromises?.push(promise);
    },
  };
}

function authorityRequest(moduleName: string, topic: string): Request {
  return new Request(
    `https://room-service/room-service?module=${moduleName}&topic=${topic}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'authority' }),
    }
  );
}

function disconnectRequest(
  moduleName: string,
  topic: string,
  identity: string | null
): Request {
  return new Request(
    `https://room-service/room-service?module=${moduleName}&topic=${topic}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'disconnect', identity }),
    }
  );
}

function namedNamespace(
  handle: (target: string, request: Request) => Promise<Response>
) {
  const names = new WeakMap<object, string>();
  return {
    idFromName(name: string): object {
      const token = {};
      names.set(token, name);
      return token;
    },
    get(id: object) {
      const target = names.get(id) ?? '';
      return { fetch: (request: Request) => handle(target, request) };
    },
  };
}

const SPACE_LAZY_OPTIONS = {
  isKnownModule: (name: string) => name === SPACE_ROOM_MODULE_NAME,
  hasAuthorityGrants: (name: string, grants: readonly string[]) =>
    name === SPACE_ROOM_MODULE_NAME &&
    grants.includes(SPACE_ROOM_AUTHORITY_GRANT),
};

test('SPACE_ROOM_AUTHORITY_GRANT stays pinned to PERMISSION.spacesRunRoom', () => {
  expect(SPACE_ROOM_AUTHORITY_GRANT).toBe(PERMISSION.spacesRunRoom);
});

test('cold empty rooms answer authority and disconnect probes without loading room-boot', async () => {
  let loads = 0;
  const RoomDo = createLazyRoomServerDurableObject(async () => {
    loads += 1;
    throw new Error('inner room loaded');
  }, SPACE_LAZY_OPTIONS);

  const empty = new RoomDo(createState({}), {});
  const emptyAuth = await empty.fetch(
    authorityRequest(SPACE_ROOM_MODULE_NAME, 'space:cold-1')
  );
  expect(emptyAuth.status).toBe(200);
  expect(await emptyAuth.json()).toEqual({ authority: false });

  const emptyDisconnect = await empty.fetch(
    disconnectRequest(SPACE_ROOM_MODULE_NAME, 'space:cold-1', 'actor-1')
  );
  expect(emptyDisconnect.status).toBe(204);
  expect(loads).toBe(0);

  await expect(
    empty.fetch(authorityRequest('unknown-module', 'unknown:1'))
  ).rejects.toThrow('inner room loaded');
  expect(loads).toBe(1);
});

test('hibernated rooms answer authority probes from socket attachments without loading room-boot', async () => {
  let loads = 0;
  const RoomDo = createLazyRoomServerDurableObject(async () => {
    loads += 1;
    throw new Error('room-boot must not load for hibernated authority probe');
  }, SPACE_LAZY_OPTIONS);

  const guestOnly = new RoomDo(
    createState({
      sockets: [
        fakeHibernatedSocket({
          topic: 'space:guest-1',
          moduleName: SPACE_ROOM_MODULE_NAME,
          grants: [PERMISSION.spacesParticipate],
        }),
      ],
    }),
    {}
  );
  expect(
    await (
      await guestOnly.fetch(
        authorityRequest(SPACE_ROOM_MODULE_NAME, 'space:guest-1')
      )
    ).json()
  ).toEqual({ authority: false });

  const withHost = new RoomDo(
    createState({
      sockets: [
        fakeHibernatedSocket({
          topic: 'space:host-1',
          moduleName: SPACE_ROOM_MODULE_NAME,
          grants: [PERMISSION.spacesRunRoom],
        }),
      ],
    }),
    {}
  );
  expect(
    await (
      await withHost.fetch(
        authorityRequest(SPACE_ROOM_MODULE_NAME, 'space:host-1')
      )
    ).json()
  ).toEqual({ authority: true });
  expect(loads).toBe(0);
});

test('authority index persists active topics without loading room-boot and works end-to-end with createRoomService', async () => {
  let loads = 0;
  const indexStorage = new MemoryStorage();
  const RoomDo = createLazyRoomServerDurableObject(async () => {
    loads += 1;
    throw new Error(
      'room-boot must not load for authority index or cold probes'
    );
  }, SPACE_LAZY_OPTIONS);

  const indexFirstBoot = new RoomDo(createState({ storage: indexStorage }), {});
  const setRes = await indexFirstBoot.fetch(
    authorityIndexRequest({
      operation: 'set',
      topic: 'space:live-1',
      online: true,
    })
  );
  expect(setRes.status).toBe(204);

  const indexRestarted = new RoomDo(createState({ storage: indexStorage }), {});
  const probedRooms: string[] = [];
  const liveSocket = fakeHibernatedSocket({
    topic: 'space:live-1',
    moduleName: SPACE_ROOM_MODULE_NAME,
    grants: [PERMISSION.spacesRunRoom],
  });
  const service = createRoomService(
    namedNamespace(async (name, request) => {
      if (name === ROOM_AUTHORITY_INDEX_TOPIC) {
        return indexRestarted.fetch(request);
      }
      probedRooms.push(name);
      const room = new RoomDo(
        createState({
          sockets: name === 'space:live-1' ? [liveSocket] : [],
        }),
        {}
      );
      return room.fetch(request);
    })
  );

  const topics = [
    'space:live-1',
    ...Array.from({ length: 39 }, (_, i) => `space:offline-${i}`),
  ];
  const online = await service.hasAuthorities?.(topics);
  expect([...(online ?? [])]).toEqual(['space:live-1']);
  expect(probedRooms).toEqual(['space:live-1']);
  expect(loads).toBe(0);
});

test('hibernated webSocketClose clears the authority index when the last host socket disconnects', async () => {
  const events: { topic: string; online: boolean }[] = [];
  let loads = 0;
  const RoomDo = createLazyRoomServerDurableObject(
    async () => {
      loads += 1;
      throw new Error('room-boot must not load on hibernated close');
    },
    {
      ...SPACE_LAZY_OPTIONS,
      onAuthorityChange: (_env, topic, online) => {
        events.push({ topic, online });
      },
    }
  );

  const hostWs = fakeHibernatedSocket({
    topic: 'space:hibernated-1',
    moduleName: SPACE_ROOM_MODULE_NAME,
    grants: [PERMISSION.spacesRunRoom],
  });
  const guestWs = fakeHibernatedSocket({
    topic: 'space:hibernated-1',
    moduleName: SPACE_ROOM_MODULE_NAME,
    grants: [PERMISSION.spacesParticipate],
  });
  const waitUntilPromises: Promise<unknown>[] = [];
  const room = new RoomDo(
    createState({ sockets: [hostWs, guestWs], waitUntilPromises }),
    {}
  );

  await room.webSocketClose?.(guestWs, 1000, 'bye');
  await Promise.all(waitUntilPromises);
  expect(events).toEqual([]);

  await room.webSocketClose?.(hostWs, 1000, 'host left');
  await Promise.all(waitUntilPromises);
  expect(events).toEqual([{ topic: 'space:hibernated-1', online: false }]);
  expect(loads).toBe(0);
});
