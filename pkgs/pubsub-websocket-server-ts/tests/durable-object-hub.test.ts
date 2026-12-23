import { expect, test } from 'bun:test';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@pkgs/pubsub-websocket-server-ts/durable-object-hub';
import {
  encodeHubGrants,
  HUB_GRANTS_HEADER,
  hubPublishBatchRequest,
  hubPublishRequest,
} from '@pkgs/pubsub-websocket-server-ts/hub-http';
import {
  encodeFrame,
  parseHubFrame,
} from '@pkgs/pubsub-websocket-shared-ts/wire';

type FakeHibernatableSocket = WebSocket & {
  readonly sent: string[];
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

function createFakeSocket(): FakeHibernatableSocket {
  let attachment: unknown = null;
  const sent: string[] = [];
  const binaryType: BinaryType = 'blob';
  return Object.assign(new EventTarget(), {
    CONNECTING: WebSocket.CONNECTING,
    OPEN: WebSocket.OPEN,
    CLOSING: WebSocket.CLOSING,
    CLOSED: WebSocket.CLOSED,
    binaryType,
    bufferedAmount: 0,
    extensions: '',
    onclose: null,
    onerror: null,
    onmessage: null,
    onopen: null,
    protocol: '',
    readyState: WebSocket.OPEN,
    url: 'wss://hub.internal/connect',
    sent,
    send(raw: string): void {
      sent.push(raw);
    },
    close(): void {
      return undefined;
    },
    serializeAttachment(value: unknown): void {
      attachment = structuredClone(value);
    },
    deserializeAttachment(): unknown {
      return structuredClone(attachment);
    },
  });
}

function createFakeState() {
  const storageCalls = { get: 0, put: 0, delete: 0, list: 0 };
  const sockets: { ws: WebSocket; tags: readonly string[] }[] = [];
  const state: HubDurableObjectState = {
    storage: {
      get: () => {
        storageCalls.get += 1;
        return Promise.resolve(undefined);
      },
      put: () =>
        new Promise<void>((resolve) => {
          storageCalls.put += 1;

          resolve();
        }),
      delete: () =>
        new Promise((resolve) => {
          storageCalls.delete += 1;
          resolve(0);
        }),
      list: () => {
        storageCalls.list += 1;
        return Promise.resolve(new Map());
      },
    },
    acceptWebSocket(ws, tags = []) {
      sockets.push({ ws, tags });
    },
    getWebSockets(tag) {
      if (tag === undefined) return sockets.map((entry) => entry.ws);
      return sockets
        .filter((entry) => entry.tags.includes(tag))
        .map((entry) => entry.ws);
    },
  };
  return {
    state,
    storageCalls,
    removeSocket(ws: WebSocket) {
      const index = sockets.findIndex((entry) => entry.ws === ws);
      if (index >= 0) sockets.splice(index, 1);
    },
  };
}

function withFakeWebSocketPair<T>(
  work: (created: FakeHibernatableSocket[]) => Promise<T>
): Promise<T> {
  const created: FakeHibernatableSocket[] = [];
  const original: unknown = Reflect.get(globalThis, 'WebSocketPair');
  class FakeWebSocketPair {
    0: FakeHibernatableSocket;
    1: FakeHibernatableSocket;
    constructor() {
      const client = createFakeSocket();
      const server = createFakeSocket();
      created.push(server);
      this[0] = client;
      this[1] = server;
    }
    [Symbol.iterator]() {
      return [this[0], this[1]][Symbol.iterator]();
    }
  }
  Reflect.set(globalThis, 'WebSocketPair', FakeWebSocketPair);
  return work(created).finally(() => {
    if (original === undefined) {
      Reflect.deleteProperty(globalThis, 'WebSocketPair');
    } else {
      Reflect.set(globalThis, 'WebSocketPair', original);
    }
  });
}

test('PubSubHub DO performs zero KV storage calls across open, sub, publish, wake, unsub, and close', async () => {
  await withFakeWebSocketPair(async (servers) => {
    const fake = createFakeState();
    let nextId = 0;
    const HubClass = createHubDurableObjectClass({
      createId: () => `conn-${String(++nextId)}`,
      logger: createNoopLogger(),
    });
    const hub = new HubClass(fake.state);

    const upgrade = await hub.fetch(
      new Request('https://hub.internal/connect', {
        headers: {
          Upgrade: 'websocket',
          [HUB_GRANTS_HEADER]: encodeHubGrants(['room:1', 'user:a']),
        },
      })
    );
    expect(upgrade.status).toBe(101);
    const serverWs = servers[0];
    expect(serverWs).toBeDefined();
    if (serverWs === undefined) return;

    await hub.webSocketMessage(
      serverWs,
      encodeFrame({ op: 'sub', topic: 'room:1' })
    );
    await hub.webSocketMessage(
      serverWs,
      encodeFrame({ op: 'sub', topic: 'user:b' })
    );

    const pub = await hub.fetch(hubPublishRequest('room:1', { hello: true }));
    expect(pub.status).toBe(204);

    const wokenHub = new HubClass(fake.state);
    const batch = await wokenHub.fetch(
      hubPublishBatchRequest([
        { topic: 'room:1', data: { afterWake: 1 } },
        { topic: 'user:a', data: { unsubscribed: true } },
      ])
    );
    expect(batch.status).toBe(204);

    await wokenHub.webSocketMessage(
      serverWs,
      encodeFrame({ op: 'unsub', topic: 'room:1' })
    );
    await wokenHub.fetch(hubPublishRequest('room:1', { ignored: true }));
    await wokenHub.webSocketClose(serverWs);
    fake.removeSocket(serverWs);

    expect(serverWs.sent.map((raw) => parseHubFrame(raw))).toEqual([
      { op: 'grants', topics: ['room:1', 'user:a'] },
      { op: 'suback', topic: 'room:1' },
      { op: 'refused', topic: 'user:b' },
      { op: 'msg', topic: 'room:1', data: '{"hello":true}' },
      { op: 'msg', topic: 'room:1', data: '{"afterWake":1}' },
    ]);
    expect(fake.storageCalls).toEqual({ get: 0, put: 0, delete: 0, list: 0 });
  });
});
