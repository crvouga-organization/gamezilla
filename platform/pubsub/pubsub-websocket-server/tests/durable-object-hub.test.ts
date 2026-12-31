import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@platform/pubsub-websocket-server/durable-object-hub';
import {
  encodeHubGrants,
  HUB_GRANTS_HEADER,
  hubPublishBatchRequest,
  hubPublishRequest,
} from '@platform/pubsub-websocket-server/hub-http';
import {
  decodeHubListenOnly,
  HUB_LISTEN_ONLY_HEADER,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import {
  encodeFrame,
  parseHubFrame,
} from '@platform/pubsub-websocket-shared/wire';

type FakeHibernatableSocket = WebSocket & {
  readonly sent: string[];
  readonly closes: {
    readonly code?: number | undefined;
    readonly reason?: string | undefined;
  }[];
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

function createFakeSocket(): FakeHibernatableSocket {
  let attachment: unknown = null;
  const sent: string[] = [];
  const closes: {
    readonly code?: number | undefined;
    readonly reason?: string | undefined;
  }[] = [];
  const base = Object.create(null);
  return Object.assign(base, {
    sent,
    closes,
    send(raw: string) {
      sent.push(raw);
    },
    close(code?: number, reason?: string) {
      closes.push({ code, reason });
    },
    serializeAttachment(value: unknown) {
      attachment = structuredClone(value);
    },
    deserializeAttachment() {
      return structuredClone(attachment);
    },
  });
}

function createFakeState() {
  const storageCalls = { get: 0, put: 0, delete: 0, list: 0 };
  const sockets: { ws: WebSocket; tags: readonly string[] }[] = [];
  const state: HubDurableObjectState = {
    storage: {
      get: async () => {
        storageCalls.get += 1;
        return undefined;
      },
      put: async () => {
        storageCalls.put += 1;
      },
      delete: async () => {
        storageCalls.delete += 1;
        return 0;
      },
      list: async () => {
        storageCalls.list += 1;
        return new Map();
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
  const original = Reflect.get(globalThis, 'WebSocketPair');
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

function createDoorbellHubFixture() {
  const fake = createFakeState();
  let positionCalls = 0;
  const { timers } = createHarnessClock();
  const HubClass = createHubDurableObjectClass({
    createId: () => 'door-1',
    logger: createNoopLogger(),
    positions: {
      read: async () => {
        positionCalls += 1;
        return {};
      },
      timers,
      onFailure: () => undefined,
    },
  });
  return { fake, HubClass, positionCalls: () => positionCalls };
}

test('listen-only doorbell sockets keep hibernation, reject pub/look, and reject oversized frames', async () => {
  await withFakeWebSocketPair(async (servers) => {
    const { fake, HubClass, positionCalls } = createDoorbellHubFixture();
    const hub = new HubClass(fake.state);
    const upgrade = await hub.fetch(
      new Request('https://hub.internal/connect', {
        headers: {
          Upgrade: 'websocket',
          [HUB_GRANTS_HEADER]: encodeHubGrants(['doorbell:space:s1']),
          [HUB_LISTEN_ONLY_HEADER]: '1',
        },
      })
    );
    expect(upgrade.status).toBe(101);
    expect(decodeHubListenOnly('1')).toBe(true);
    const serverWs = servers[0];
    expect(serverWs).toBeDefined();
    if (serverWs === undefined) return;
    await hub.webSocketMessage(
      serverWs,
      encodeFrame({ op: 'sub', topic: 'doorbell:space:s1' })
    );
    const wokenHub = new HubClass(fake.state);
    await wokenHub.fetch(
      hubPublishRequest('doorbell:space:s1', { rung: true })
    );
    await wokenHub.webSocketMessage(
      serverWs,
      encodeFrame({ op: 'look', patiently: false })
    );
    await wokenHub.webSocketMessage(
      serverWs,
      encodeFrame({
        op: 'pub',
        topic: 'doorbell:space:s1',
        data: '{"spam":true}',
      })
    );
    await wokenHub.webSocketMessage(serverWs, 'x'.repeat(64 * 1024 + 1));
    expect(positionCalls()).toBe(0);
    expect(serverWs.sent.map((raw) => parseHubFrame(raw))).toEqual([
      { op: 'grants', topics: ['doorbell:space:s1'] },
      { op: 'suback', topic: 'doorbell:space:s1' },
      { op: 'msg', topic: 'doorbell:space:s1', data: '{"rung":true}' },
    ]);
    expect(serverWs.closes).toEqual([
      { code: 1008, reason: 'listen only' },
      { code: 1008, reason: 'listen only' },
      { code: 1009, reason: 'message too large' },
    ]);
  });
});
