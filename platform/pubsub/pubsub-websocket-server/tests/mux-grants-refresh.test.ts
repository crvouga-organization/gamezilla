import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { PubSubMuxAuthRevoked } from '@platform/pubsub-shared/interface';
import {
  type HubMuxHandler,
  type HubSocket,
  PubSubHub,
  WS_CLOSE_AUTH_REVOKED,
} from '@platform/pubsub-websocket-server/hub';
import type {
  HubMuxGrantsOutcome,
  HubMuxIdentity,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import { createMemoryHubStore } from '@platform/pubsub-websocket-server/memory-hub-store';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import type { SocketHandlers } from '@platform/pubsub-websocket-shared/socket';
import {
  encodeFrame,
  MUX_PROTOCOL_VERSION,
  parseClientFrame,
  parseHubFrame,
} from '@platform/pubsub-websocket-shared/wire';

const ALICE: HubMuxIdentity = {
  actorId: 'alice',
  deviceId: 'dev-alice',
  accountId: 'alice',
};

const REQUEST_NAME = 'reserveOpponentSearchV1';

async function settle(turns = 128): Promise<void> {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

type FixtureOptions = {
  readonly initialGrants?: readonly string[];
  readonly refreshGrants?: (
    identity: HubMuxIdentity,
    connId?: string
  ) => Promise<HubMuxGrantsOutcome>;
  readonly authRebind?: HubMuxHandler['authRebind'];
  readonly syncQuery?: HubMuxHandler['syncQuery'];
  readonly omitRefreshGrants?: boolean;
};

function createTestMuxHandler(
  options: FixtureOptions | undefined,
  getGrants: () => readonly string[]
): HubMuxHandler {
  return {
    requestNames: [REQUEST_NAME],
    syncQuery:
      options?.syncQuery ??
      (async (_id, req) => ({
        kind: 'ok',
        status: 200,
        results: { ok: true, id: req.id },
      })),
    syncMutate: async (_id, req) => ({
      kind: 'ok',
      status: 200,
      results: { ok: true, id: req.id },
    }),
    obsBeat: async () => ({ kind: 'ok' }),
    obsEnd: async () => ({ kind: 'ok' }),
    obsTelemetry: async () => ({ kind: 'ok' }),
    authRebind: options?.authRebind ?? (async () => ({ kind: 'ok' })),
    ...(options?.omitRefreshGrants === true
      ? {}
      : {
          refreshGrants:
            options?.refreshGrants ??
            (async () => ({ kind: 'ok', topics: [...getGrants()] })),
        }),
  };
}

type SocketRecord = {
  readonly connId: string;
  readonly clientSent: string[];
  readonly hubSent: string[];
  readonly closes: { readonly code: number; readonly reason: string }[];
  closed: boolean;
};

function openLoopbackSocket(args: {
  readonly connId: string;
  readonly handlers: SocketHandlers;
  readonly hub: PubSubHub;
  readonly hubSockets: Map<string, HubSocket>;
  readonly sockets: SocketRecord[];
  readonly getGrants: () => readonly string[];
}) {
  const { connId, handlers, hub, hubSockets, sockets, getGrants } = args;
  const record: SocketRecord = {
    connId,
    clientSent: [],
    hubSent: [],
    closes: [],
    closed: false,
  };
  sockets.push(record);
  hubSockets.set(connId, {
    send: (raw) => {
      record.hubSent.push(raw);
      if (!record.closed) handlers.onMessage(raw);
    },
    close: (code, reason) => {
      record.closes.push({ code, reason });
      if (!record.closed) {
        record.closed = true;
        handlers.onClose(code);
      }
    },
  });
  queueMicrotask(() => {
    if (record.closed) return;
    handlers.onOpen();
    void hub.open(connId, [...getGrants()], { mux: true, identity: ALICE });
  });
  return {
    send: (raw: string) => {
      record.clientSent.push(raw);
      void hub.message(connId, raw);
    },
    close: () => {
      if (record.closed) return;
      record.closed = true;
      void hub.close(connId);
    },
  };
}

function createConnectedFixture(options?: FixtureOptions) {
  const time = createHarnessClock({ startMs: 1_000 });
  const logger = createNoopLogger();
  const store = createMemoryHubStore();
  let nextConn = 0;
  let activeConnId: string | null = null;
  const sockets: SocketRecord[] = [];
  const hubSockets = new Map<string, HubSocket>();
  let serverGrants: readonly string[] = options?.initialGrants ?? [
    'user:alice',
  ];

  const hub = new PubSubHub({
    store,
    logger,
    now: time.clock.now,
    socket: (id) => hubSockets.get(id) ?? null,
    mux: createTestMuxHandler(options, () => serverGrants),
  });

  let token = 'tok-1';
  const pubsub = createWebSocketPubSub({
    url: 'wss://api.example.test/api/pubsub',
    credentials: async () => ({ token, anonId: ALICE.deviceId }),
    timers: time.timers,
    random: () => 0,
    logger,
    keepaliveMs: 60_000,
    openSocket: (_url, handlers: SocketHandlers) => {
      const connId = `c${String(++nextConn)}`;
      activeConnId = connId;
      return openLoopbackSocket({
        connId,
        handlers,
        hub,
        hubSockets,
        sockets,
        getGrants: () => serverGrants,
      });
    },
  });

  return {
    hub,
    pubsub,
    time,
    store,
    sockets,
    activeConnId: () => activeConnId,
    setServerGrants: (next: readonly string[]) => {
      serverGrants = next;
    },
    setToken: (next: string) => {
      token = next;
    },
  };
}

test('new room topic grants refresh in-band over open WS with zero reconnect and zero in-flight mux drop', async () => {
  const queryGate = Promise.withResolvers<void>();
  const f = createConnectedFixture({
    initialGrants: ['user:alice'],
    syncQuery: async (_id, req) => {
      await queryGate.promise;
      return { kind: 'ok', status: 200, results: { answered: req.id } };
    },
  });
  try {
    const userMsgs: unknown[] = [];
    const roomMsgs: unknown[] = [];
    f.pubsub.subscribe('user:alice', (data) => userMsgs.push(data));
    await settle();
    expect(f.pubsub.status()).toBe('connected');
    expect(f.sockets).toHaveLength(1);
    expect(f.pubsub.liveRequest?.supports(REQUEST_NAME)).toBe(true);
    const firstConnection = f.pubsub.connection?.();

    // Start an in-flight sync query right before a match starts and adds room:match-1
    const inFlight = f.pubsub.mux?.syncRequest({
      op: 'sync.q',
      batch: { queries: [{ name: 'activeMatch' }] },
    });
    f.setServerGrants(['user:alice', 'room:match-1']);
    f.pubsub.subscribe('room:match-1', (data) => roomMsgs.push(data));
    await settle();

    // Same healthy socket stayed open; only room:match-1 was newly subscribed
    expect(f.sockets).toHaveLength(1);
    expect(f.sockets[0]?.closed).toBe(false);
    expect(f.pubsub.connection?.()).toBe(firstConnection);
    expect(f.pubsub.status()).toBe('connected');
    expect(f.pubsub.mux?.isEnabled()).toBe(true);
    expect(f.pubsub.liveRequest?.supports(REQUEST_NAME)).toBe(true);

    const sentOps = f.sockets[0]?.clientSent.map(
      (raw) => parseClientFrame(raw)?.op
    );
    expect(sentOps).toEqual(['sub', 'sync.q', 'grants.refresh', 'sub']);

    // In-flight sync.q resolves over WS #1 without fallback_closed
    queryGate.resolve();
    expect(await inFlight).toEqual({
      kind: 'ok',
      status: 200,
      results: { answered: 'm1' },
    });

    // Both old and new topics deliver live messages on the same socket
    await f.hub.publish('user:alice', '{"kind":"u"}');
    await f.hub.publish('room:match-1', '{"kind":"r"}');
    await settle();
    expect(userMsgs).toEqual([{ kind: 'u' }]);
    expect(roomMsgs).toEqual([{ kind: 'r' }]);
    expect(f.time.clock.pendingOneShotCount()).toBe(0);
  } finally {
    f.pubsub.close();
  }
});

test('in-band grant refresh prunes revoked topic subscriptions on the server immediately', async () => {
  const f = createConnectedFixture({
    initialGrants: ['user:alice', 'room:old'],
  });
  try {
    const oldMsgs: unknown[] = [];
    const newMsgs: unknown[] = [];
    f.pubsub.subscribe('user:alice', () => undefined);
    f.pubsub.subscribe('room:old', (d) => oldMsgs.push(d));
    await settle();
    await f.hub.publish('room:old', '{"v":1}');
    await settle();
    expect(oldMsgs).toEqual([{ v: 1 }]);

    // Server revokes room:old and grants room:new
    f.setServerGrants(['user:alice', 'room:new']);
    f.pubsub.subscribe('room:new', (d) => newMsgs.push(d));
    await settle();
    expect(f.sockets).toHaveLength(1);

    // Server must no longer deliver room:old even though client never sent unsub
    expect(await f.hub.publish('room:old', '{"v":2}')).toBe(0);
    expect(await f.hub.publish('room:new', '{"v":3}')).toBe(1);
    await settle();
    expect(oldMsgs).toEqual([{ v: 1 }]);
    expect(newMsgs).toEqual([{ v: 3 }]);
  } finally {
    f.pubsub.close();
  }
});

test('tampered grants.refresh payloads are dropped and ungranted topics never loop', async () => {
  expect(
    parseClientFrame(
      JSON.stringify({ op: 'grants.refresh', topics: ['room:victim'] })
    )
  ).toBeNull();
  expect(
    parseClientFrame(
      JSON.stringify({ op: 'grants.refresh', grants: ['room:victim'] })
    )
  ).toBeNull();
  expect(
    parseClientFrame(
      JSON.stringify({ op: 'grants.refresh', accountId: 'victim' })
    )
  ).toBeNull();
  expect(parseClientFrame(JSON.stringify({ op: 'grants.refresh' }))).toEqual({
    op: 'grants.refresh',
  });

  let refreshes = 0;
  const f = createConnectedFixture({
    initialGrants: ['user:alice'],
    refreshGrants: async () => {
      refreshes += 1;
      return { kind: 'ok', topics: ['user:alice'] };
    },
  });
  try {
    f.pubsub.subscribe('user:alice', () => undefined);
    await settle();

    // Asking for an unauthorized topic refreshes once, leaves it out, and never reconnects or loops
    f.pubsub.subscribe('room:not-mine', () => undefined);
    await settle();
    f.time.clock.advance(30_000);
    await settle();
    expect(refreshes).toBe(1);
    expect(f.sockets).toHaveLength(1);
    expect(f.pubsub.status()).toBe('connected');
    expect(await f.hub.publish('room:not-mine', '{"secret":true}')).toBe(0);
  } finally {
    f.pubsub.close();
  }
});

test('revoked session during grants.refresh emits auth.revoked, closes 4401, and forgets connection', async () => {
  const f = createConnectedFixture({
    initialGrants: ['user:alice'],
    refreshGrants: async () => ({
      kind: 'revoked',
      reason: 'session_revoked',
      epoch: 3,
    }),
  });
  try {
    const revoked: PubSubMuxAuthRevoked[] = [];
    f.pubsub.mux?.onAuthRevoked((event) => revoked.push(event));
    f.pubsub.subscribe('user:alice', () => undefined);
    await settle();

    f.pubsub.subscribe('room:match-1', () => undefined);
    await settle();
    expect(revoked).toEqual([{ reason: 'session_revoked', epoch: 3 }]);
    expect(f.sockets[0]?.closes).toEqual([
      { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
    ]);
    expect(
      await f.store.get(`conn|${f.sockets[0]?.connId ?? ''}`)
    ).toBeUndefined();
  } finally {
    f.pubsub.close();
  }
});

test('post-hibernation grants.retry rebind recovers in-band via auth.rebind with zero reconnect', async () => {
  let hasToken = false;
  let rebinds = 0;
  const f = createConnectedFixture({
    initialGrants: ['user:alice'],
    authRebind: async (_id, tok) => {
      rebinds += 1;
      if (tok === 'tok-1') {
        hasToken = true;
        return { kind: 'ok' };
      }
      return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
    },
    refreshGrants: async () => {
      if (!hasToken) return { kind: 'retry', rebind: true };
      return { kind: 'ok', topics: ['user:alice', 'room:after-hibernate'] };
    },
  });
  try {
    const msgs: unknown[] = [];
    f.pubsub.subscribe('user:alice', () => undefined);
    await settle();
    f.pubsub.subscribe('room:after-hibernate', (d) => msgs.push(d));
    await settle();

    expect(rebinds).toBe(1);
    expect(f.sockets).toHaveLength(1);
    expect(f.sockets[0]?.closed).toBe(false);
    expect(f.pubsub.status()).toBe('connected');
    await f.hub.publish('room:after-hibernate', '{"ok":1}');
    await settle();
    expect(msgs).toEqual([{ ok: 1 }]);
  } finally {
    f.pubsub.close();
  }
});

test('two-release compatibility: new client against old hub without grantsRefresh falls back to reconnect', async () => {
  const f = createConnectedFixture({
    initialGrants: ['user:alice'],
    omitRefreshGrants: true,
  });
  try {
    const msgs: unknown[] = [];
    f.pubsub.subscribe('user:alice', () => undefined);
    await settle();
    const admission = parseHubFrame(f.sockets[0]?.hubSent[0] ?? '');
    expect(admission).toEqual({
      op: 'grants',
      topics: ['user:alice'],
      mux: MUX_PROTOCOL_VERSION,
      requestNames: [REQUEST_NAME],
    });

    f.setServerGrants(['user:alice', 'room:old-server']);
    f.pubsub.subscribe('room:old-server', (d) => msgs.push(d));
    await settle();
    expect(
      f.sockets[0]?.clientSent.some(
        (raw) => parseClientFrame(raw)?.op === 'grants.refresh'
      )
    ).toBe(false);

    f.time.clock.advance(1_000);
    await settle();
    expect(f.sockets).toHaveLength(2);
    expect(f.pubsub.status()).toBe('connected');
    await f.hub.publish('room:old-server', '{"compat":true}');
    await settle();
    expect(msgs).toEqual([{ compat: true }]);
  } finally {
    f.pubsub.close();
  }
});

test('concurrent post-hibernation syncHttpDetailed requests send one auth.rebind and preserve liveRequest', async () => {
  let hasToken = true;
  let rebinds = 0;
  const f = createConnectedFixture({
    initialGrants: ['user:alice'],
    authRebind: async (_id, tok) => {
      rebinds += 1;
      hasToken = tok === 'tok-1';
      return { kind: 'ok' };
    },
    syncQuery: async (_id, req) => {
      if (!hasToken) return { kind: 'http', reason: 'busy', rebind: true };
      return { kind: 'ok', status: 200, results: { id: req.id } };
    },
  });
  try {
    f.pubsub.subscribe('user:alice', () => undefined);
    await settle();
    const mux = f.pubsub.mux;
    if (!mux?.syncHttpDetailed) throw new Error('expected mux');

    const paths = { queryPath: '/api/query', mutationsPath: '/api/mutations' };
    const warm = await mux.syncHttpDetailed({
      method: 'POST',
      path: '/api/query',
      body: JSON.stringify({ queries: [] }),
      ...paths,
      bearer: 'tok-1',
    });
    expect(warm.kind).toBe('response');
    expect(rebinds).toBe(1);

    // Simulate DO hibernation clearing in-memory token store
    hasToken = false;
    const batch = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        mux.syncHttpDetailed?.({
          method: 'POST',
          path: '/api/query',
          body: JSON.stringify({ queries: [{ n }] }),
          ...paths,
          bearer: 'tok-1',
        })
      )
    );
    expect(batch.every((r) => r?.kind === 'response')).toBe(true);
    // Only ONE additional auth.rebind sent for all 4 concurrent requests (total 2, not 5!)
    expect(rebinds).toBe(2);
    // liveRequest stays alive because the same token recovered after hibernation
    expect(f.pubsub.liveRequest?.supports(REQUEST_NAME)).toBe(true);
  } finally {
    f.pubsub.close();
  }
});

test('grants.refresh rate limit sheds grants.retry and timeout falls back cleanly to reconnect', async () => {
  let stalled = false;
  const never = Promise.withResolvers<HubMuxGrantsOutcome>();
  const f = createConnectedFixture({
    initialGrants: ['user:alice'],
    refreshGrants: async () => {
      if (stalled) return never.promise;
      return { kind: 'ok', topics: ['user:alice'] };
    },
  });
  try {
    f.pubsub.subscribe('user:alice', () => undefined);
    await settle();
    const connId = f.activeConnId();
    if (connId === null) throw new Error('expected connId');

    // Burn all 12 grants.refresh rate-limit tokens in 60s window
    for (let i = 0; i < 12; i += 1) {
      await f.hub.message(connId, encodeFrame({ op: 'grants.refresh' }));
    }
    const beforeLimited = f.sockets[0]?.hubSent.length ?? 0;
    await f.hub.message(connId, encodeFrame({ op: 'grants.refresh' }));
    expect(parseHubFrame(f.sockets[0]?.hubSent[beforeLimited] ?? '')).toEqual({
      op: 'grants.retry',
    });

    // Advance past 60s rate window and verify unanswered refresh times out and reconnects
    f.time.clock.advance(61_000);
    await settle();
    stalled = true;
    f.setServerGrants(['user:alice', 'room:timeout-fallback']);
    f.pubsub.subscribe('room:timeout-fallback', () => undefined);
    await settle();
    expect(f.sockets).toHaveLength(1);
    f.time.clock.advance(6_000);
    await settle();
    expect(f.sockets).toHaveLength(2);
    expect(f.pubsub.status()).toBe('connected');
    never.resolve({ kind: 'retry' });
  } finally {
    f.pubsub.close();
  }
});
