import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@platform/pubsub-websocket-server/durable-object-hub';
import {
  type HubMuxHandler,
  type HubSocket,
  MAX_CONCURRENT_MUX_LIMIT,
  MAX_SOCKET_MUX_IN_FLIGHT,
  PubSubHub,
} from '@platform/pubsub-websocket-server/hub';
import {
  HUB_LISTEN_ONLY_HEADER,
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
} from '@platform/pubsub-websocket-server/hub-headers';
import {
  encodeHubGrants,
  HUB_GRANTS_HEADER,
} from '@platform/pubsub-websocket-server/hub-http';
import {
  encodeHubMuxIdentity,
  type HubMuxIdentity,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import { createMemoryHubStore } from '@platform/pubsub-websocket-server/memory-hub-store';
import {
  encodeFrame,
  type HubFrame,
  MUX_PROTOCOL_VERSION,
  parseHubFrame,
} from '@platform/pubsub-websocket-shared/wire';

const ALICE: HubMuxIdentity = {
  actorId: 'alice',
  deviceId: 'dev-alice',
  accountId: 'alice',
};

const BOB: HubMuxIdentity = {
  actorId: 'bob',
  deviceId: 'dev-bob',
  accountId: 'bob',
};

type FakeSocket = HubSocket & {
  readonly sent: string[];
  frames(): (HubFrame | null)[];
};

function createFakeSocket(): FakeSocket {
  const sent: string[] = [];
  return {
    sent,
    send: (raw) => void sent.push(raw),
    close: () => undefined,
    frames: () => sent.map((raw) => parseHubFrame(raw)),
  };
}

function noopMux(overrides: Partial<HubMuxHandler> = {}): HubMuxHandler {
  return {
    syncQuery: async (_id, req) => ({
      kind: 'ok',
      status: 200,
      results: [{ id: req.id }],
    }),
    syncMutate: async (_id, req) => ({
      kind: 'ok',
      status: 200,
      results: [{ id: req.id }],
    }),
    obsBeat: async () => ({ kind: 'ok' }),
    obsEnd: async () => ({ kind: 'ok' }),
    obsTelemetry: async () => ({ kind: 'ok' }),
    authRebind: async () => ({ kind: 'ok' }),
    ...overrides,
  };
}

function hubFixture(mux: HubMuxHandler, maxConcurrentMux?: number) {
  const time = createHarnessClock({ startMs: 1_000 });
  const sockets = new Map<string, FakeSocket>();
  const hub = new PubSubHub({
    store: createMemoryHubStore(),
    socket: (connId) => sockets.get(connId) ?? null,
    logger: createNoopLogger(),
    now: time.clock.now,
    mux,
    ...(maxConcurrentMux === undefined ? {} : { maxConcurrentMux }),
  });
  const connect = async (connId: string, identity: HubMuxIdentity) => {
    const ws = createFakeSocket();
    sockets.set(connId, ws);
    await hub.open(connId, [`user:${identity.actorId}`], {
      mux: true,
      identity,
    });
    return ws;
  };
  return { hub, clock: time.clock, connect };
}

test('shard concurrency cap clamps at 16 and sheds excess calls with sync.http busy', async () => {
  const gate = Promise.withResolvers<void>();
  const reachedCap = Promise.withResolvers<void>();
  let inFlight = 0;
  const f = hubFixture(
    noopMux({
      syncQuery: async (_id, req) => {
        inFlight += 1;
        if (inFlight === MAX_CONCURRENT_MUX_LIMIT) reachedCap.resolve();
        await gate.promise;
        return { kind: 'ok', status: 200, results: [{ id: req.id }] };
      },
    }),
    999
  );
  const conns = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      f.connect(`s-${String(i)}`, {
        actorId: `u${String(i)}`,
        deviceId: `d-${String(i)}`,
        accountId: `u${String(i)}`,
      })
    )
  );
  const work: Promise<void>[] = [];
  for (let i = 0; i < 5; i += 1) {
    for (let j = 0; j < MAX_SOCKET_MUX_IN_FLIGHT; j += 1) {
      work.push(
        f.hub.message(
          `s-${String(i)}`,
          encodeFrame({
            op: 'sync.q',
            id: `q-${String(i)}-${String(j)}`,
            batch: {},
          })
        )
      );
    }
  }
  await reachedCap.promise;
  for (let tick = 0; tick < 60; tick += 1) await Promise.resolve();
  expect(inFlight).toBe(MAX_CONCURRENT_MUX_LIMIT);
  expect(conns[4]?.frames().slice(1)).toEqual(
    Array.from({ length: 4 }, (_, j) => ({
      op: 'sync.http',
      id: `q-4-${String(j)}`,
      reason: 'busy',
    }))
  );
  gate.resolve();
  await Promise.all(work);
});

test('per-socket in-flight cap isolates one abusive socket from another user', async () => {
  const gate = Promise.withResolvers<void>();
  const f = hubFixture(
    noopMux({
      syncQuery: async (identity, req) => {
        if (identity.actorId === 'alice') await gate.promise;
        return { kind: 'ok', status: 200, results: [{ id: req.id }] };
      },
    }),
    12
  );
  const alice = await f.connect('c-alice', ALICE);
  const bob = await f.connect('c-bob', BOB);
  const aliceCalls = Array.from(
    { length: MAX_SOCKET_MUX_IN_FLIGHT + 1 },
    (_, i) =>
      f.hub.message(
        'c-alice',
        encodeFrame({ op: 'sync.q', id: `a-${String(i)}`, batch: {} })
      )
  );
  await f.hub.message(
    'c-bob',
    encodeFrame({ op: 'sync.q', id: 'b-0', batch: {} })
  );
  expect(bob.frames().at(-1)).toEqual({
    op: 'sync.qr',
    id: 'b-0',
    status: 200,
    results: [{ id: 'b-0' }],
  });
  expect(alice.frames().at(-1)).toEqual({
    op: 'sync.http',
    id: 'a-4',
    reason: 'busy',
  });
  gate.resolve();
  await Promise.all(aliceCalls);
});

test('per-socket rate limit sheds busy, resets after window, and throwing handler fails closed', async () => {
  let shouldThrow = false;
  const f = hubFixture(
    noopMux({
      syncQuery: async (_id, req) => {
        if (shouldThrow) throw new Error('secret db password');
        return { kind: 'ok', status: 200, results: [{ id: req.id }] };
      },
    })
  );
  const ws = await f.connect('c-rate', ALICE);
  for (let i = 0; i < 30; i += 1) {
    await f.hub.message(
      'c-rate',
      encodeFrame({ op: 'sync.q', id: `r-${String(i)}`, batch: {} })
    );
  }
  await f.hub.message(
    'c-rate',
    encodeFrame({ op: 'sync.q', id: 'r-over', batch: {} })
  );
  expect(ws.frames().at(-1)).toEqual({
    op: 'sync.http',
    id: 'r-over',
    reason: 'busy',
  });
  f.clock.advance(10_000);
  shouldThrow = true;
  await f.hub.message(
    'c-rate',
    encodeFrame({ op: 'sync.q', id: 'r-err', batch: {} })
  );
  expect(ws.frames().at(-1)).toEqual({
    op: 'sync.http',
    id: 'r-err',
    reason: 'busy',
  });
  expect(ws.sent.at(-1)).not.toContain('secret');
});

type AttachmentWs = WebSocket & {
  readonly sent: string[];
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
};

function withFakeWebSocketPair<T>(
  work: (created: AttachmentWs[]) => Promise<T>
): Promise<T> {
  const original = Reflect.get(globalThis, 'WebSocketPair');
  const created: AttachmentWs[] = [];
  class FakePair {
    0: AttachmentWs;
    1: AttachmentWs;
    constructor() {
      const make = (): AttachmentWs => {
        let attachment: unknown = null;
        const sent: string[] = [];
        return Object.assign(Object.create(null), {
          sent,
          send: (raw: string) => void sent.push(raw),
          close: () => undefined,
          serializeAttachment: (v: unknown) => {
            attachment = structuredClone(v);
          },
          deserializeAttachment: () => structuredClone(attachment),
        });
      };
      this[0] = make();
      const server = make();
      created.push(server);
      this[1] = server;
    }
    [Symbol.iterator]() {
      return [this[0], this[1]][Symbol.iterator]();
    }
  }
  Reflect.set(globalThis, 'WebSocketPair', FakePair);
  return work(created).finally(() => {
    if (original === undefined)
      Reflect.deleteProperty(globalThis, 'WebSocketPair');
    else Reflect.set(globalThis, 'WebSocketPair', original);
  });
}

function hibernationState() {
  const sockets: { ws: WebSocket; tags: string[] }[] = [];
  const state: HubDurableObjectState = {
    storage: {
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => 0,
      list: async () => new Map(),
    },
    acceptWebSocket: (ws, tags = []) => void sockets.push({ ws, tags }),
    getWebSockets: (tag) =>
      tag === undefined
        ? sockets.map((s) => s.ws)
        : sockets.filter((s) => s.tags.includes(tag)).map((s) => s.ws),
  };
  return { state, sockets };
}

async function checkDisabledHub(
  state: HubDurableObjectState,
  created: AttachmentWs[]
) {
  const OffHub = createHubDurableObjectClass({
    createId: () => 'off-1',
    logger: createNoopLogger(),
  });
  await new OffHub(state).fetch(
    new Request('https://hub.internal/connect', {
      headers: {
        Upgrade: 'websocket',
        [HUB_GRANTS_HEADER]: encodeHubGrants(['user:alice']),
        [HUB_MUX_HEADER]: '1',
        [HUB_MUX_IDENTITY_HEADER]: encodeHubMuxIdentity(ALICE),
      },
    })
  );
  expect(parseHubFrame(created[0]?.sent[0] ?? '')).toEqual({
    op: 'grants',
    topics: ['user:alice'],
  });
}

test('DO hub ignores spoofed mux headers when unset and preserves mux identity across hibernation', async () => {
  await withFakeWebSocketPair(async (created) => {
    const { state, sockets } = hibernationState();
    await checkDisabledHub(state, created);
    sockets.length = 0;
    const seen: HubMuxIdentity[] = [];
    const { clock } = createHarnessClock({ startMs: 1_000 });
    const OnHub = createHubDurableObjectClass({
      createId: () => 'on-1',
      logger: createNoopLogger(),
      now: clock.now,
      mux: noopMux({
        obsBeat: async (identity) => {
          seen.push(identity);
          return { kind: 'ok' };
        },
      }),
    });
    await new OnHub(state).fetch(
      new Request('https://hub.internal/connect', {
        headers: {
          Upgrade: 'websocket',
          [HUB_GRANTS_HEADER]: encodeHubGrants(['user:alice']),
          [HUB_MUX_HEADER]: '1',
          [HUB_MUX_IDENTITY_HEADER]: encodeHubMuxIdentity(ALICE),
          [HUB_LISTEN_ONLY_HEADER]: '0',
        },
      })
    );
    const serverWs = created[1];
    expect(serverWs).toBeDefined();
    if (serverWs === undefined) return;
    expect(parseHubFrame(serverWs.sent[0] ?? '')).toEqual({
      op: 'grants',
      topics: ['user:alice'],
      mux: MUX_PROTOCOL_VERSION,
    });
    await new OnHub(state).webSocketMessage(
      serverWs,
      encodeFrame({
        op: 'obs.beat',
        place: 'spaces',
        activity: 'browsing',
        game: null,
        ts: 1_000,
      })
    );
    expect(seen).toEqual([ALICE]);
  });
});
