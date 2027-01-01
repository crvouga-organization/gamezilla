import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  type HubMuxHandler,
  type HubSocket,
  MAX_CLIENT_FRAME_BYTES,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
  PubSubHub,
  WS_CLOSE_AUTH_REVOKED,
} from '@platform/pubsub-websocket-server/hub';
import {
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
} from '@platform/pubsub-websocket-server/hub-headers';
import {
  encodeHubMuxIdentity,
  type HubMuxIdentity,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import { hubUpgradeRequest } from '@platform/pubsub-websocket-server/hub-upgrade';
import { createMemoryHubStore } from '@platform/pubsub-websocket-server/memory-hub-store';
import {
  encodeFrame,
  type HubFrame,
  MUX_PROTOCOL_VERSION,
  parseClientFrame,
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
  readonly closes: { readonly code: number; readonly reason: string }[];
  frames(): (HubFrame | null)[];
};

function createFakeSocket(): FakeSocket {
  const sent: string[] = [];
  const closes: { readonly code: number; readonly reason: string }[] = [];
  return {
    sent,
    closes,
    send: (raw) => void sent.push(raw),
    close: (code, reason) => void closes.push({ code, reason }),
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

function hubFixture(mux?: HubMuxHandler) {
  const time = createHarnessClock({ startMs: 1_000 });
  const sockets = new Map<string, FakeSocket>();
  const hub = new PubSubHub({
    store: createMemoryHubStore(),
    socket: (connId) => sockets.get(connId) ?? null,
    logger: createNoopLogger(),
    now: time.clock.now,
    ...(mux === undefined ? {} : { mux }),
  });
  const connect = async (
    connId: string,
    grants: readonly string[] | null,
    opts?: {
      readonly listenOnly?: boolean;
      readonly mux?: boolean;
      readonly identity?: HubMuxIdentity;
    }
  ) => {
    const ws = createFakeSocket();
    sockets.set(connId, ws);
    await hub.open(connId, grants, opts);
    return ws;
  };
  return { hub, connect };
}

const FORGED_PAYLOADS = [
  '{not json',
  JSON.stringify({ op: 'sync.drop', id: 'x', batch: {} }),
  '{"op":"sync.q","id":"p","batch":{},"__proto__":{"a":1}}',
  JSON.stringify({ op: 'sync.q', id: 'c', batch: {}, constructor: {} }),
  JSON.stringify({ op: 'sync.q', id: 'a', batch: {}, accountId: 'bob' }),
  JSON.stringify({
    op: 'obs.beat',
    place: 'spaces',
    activity: 'browsing',
    game: null,
    ts: 1,
    actorId: 'bob',
  }),
  JSON.stringify({
    op: 'obs.beat',
    place: 'spaces',
    activity: 'browsing',
    game: null,
    ts: -5,
  }),
  JSON.stringify({ op: 'obs.tel', sample: 'not-an-object' }),
  JSON.stringify({ op: 'sync.m', id: '', batch: {} }),
  JSON.stringify({ op: 'auth.rebind', token: '' }),
];

test('default-off hub omits mux capability, rejects mux frames, and strips spoofed headers', async () => {
  const f = hubFixture();
  const ws = await f.connect('c1', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  expect(ws.frames()).toEqual([{ op: 'grants', topics: ['user:alice'] }]);
  await f.hub.message(
    'c1',
    encodeFrame({ op: 'sync.q', id: 'q1', batch: { queries: [] } })
  );
  expect(ws.closes).toEqual([{ code: 1008, reason: 'mux not enabled' }]);

  const spoofed = new Request('https://api.example/api/pubsub', {
    headers: {
      upgrade: 'websocket',
      [HUB_MUX_HEADER]: '1',
      [HUB_MUX_IDENTITY_HEADER]: encodeHubMuxIdentity(BOB),
    },
  });
  const cleaned = hubUpgradeRequest(spoofed, ['user:alice'], {
    index: 0,
    count: 1,
  });
  expect(cleaned.headers.get(HUB_MUX_HEADER)).toBeNull();
  expect(cleaned.headers.get(HUB_MUX_IDENTITY_HEADER)).toBeNull();
});

test('mux handlers run outside this.tail so slow queries do not block open, sub, publish, or siblings', async () => {
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let started = 0;
  let active = 0;
  let peak = 0;
  const f = hubFixture(
    noopMux({
      syncQuery: async (_identity, req) => {
        const index = started;
        started += 1;
        active += 1;
        peak = Math.max(peak, active);
        await gates[index]?.promise;
        active -= 1;
        return { kind: 'ok', status: 200, results: [{ id: req.id }] };
      },
    })
  );
  const alice = await f.connect('c-alice', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  expect(alice.frames()[0]).toEqual({
    op: 'grants',
    topics: ['user:alice'],
    mux: MUX_PROTOCOL_VERSION,
  });

  const q1 = f.hub.message(
    'c-alice',
    encodeFrame({ op: 'sync.q', id: 'q1', batch: {} })
  );
  const q2 = f.hub.message(
    'c-alice',
    encodeFrame({ op: 'sync.q', id: 'q2', batch: {} })
  );
  for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
  expect(started).toBe(2);
  expect(peak).toBe(2);

  const bob = await f.connect('c-bob', ['user:bob'], {
    mux: true,
    identity: BOB,
  });
  await f.hub.message('c-bob', encodeFrame({ op: 'sub', topic: 'user:bob' }));
  expect(await f.hub.publish('user:bob', '{"hi":1}')).toBe(1);
  expect(bob.frames().at(-1)).toEqual({
    op: 'msg',
    topic: 'user:bob',
    data: '{"hi":1}',
  });

  gates[0]?.resolve();
  gates[1]?.resolve();
  await Promise.all([q1, q2]);
  expect(alice.frames().slice(1)).toEqual([
    { op: 'sync.qr', id: 'q1', status: 200, results: [{ id: 'q1' }] },
    { op: 'sync.qr', id: 'q2', status: 200, results: [{ id: 'q2' }] },
  ]);
});

test('forged mux frames are dropped and valid frames receive server-stored identity', async () => {
  const seen: HubMuxIdentity[] = [];
  const f = hubFixture(
    noopMux({
      syncQuery: async (identity) => {
        seen.push(identity);
        return { kind: 'ok', status: 200, results: [] };
      },
      obsBeat: async (identity) => {
        seen.push(identity);
        return { kind: 'full' };
      },
    })
  );
  const alice = await f.connect('c-alice', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  for (const raw of FORGED_PAYLOADS) {
    expect(parseClientFrame(raw)).toBeNull();
    await f.hub.message('c-alice', raw);
  }
  expect(seen).toEqual([]);
  await f.hub.message(
    'c-alice',
    encodeFrame({
      op: 'obs.beat',
      place: 'spaces',
      activity: 'browsing',
      game: null,
      ts: 1_000,
    })
  );
  expect(seen).toEqual([ALICE]);
  expect(alice.frames().at(-1)).toEqual({ op: 'obs.full' });
});

test('cross-account topic injection and listen-only mux attempts are blocked', async () => {
  const f = hubFixture(noopMux());
  const alice = await f.connect('c-alice', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  const bob = await f.connect('c-bob', ['user:bob'], {
    mux: true,
    identity: BOB,
  });
  await f.hub.message('c-bob', encodeFrame({ op: 'sub', topic: 'user:bob' }));
  await f.hub.message('c-alice', encodeFrame({ op: 'sub', topic: 'user:bob' }));
  await f.hub.message(
    'c-alice',
    encodeFrame({ op: 'pub', topic: 'user:bob', data: '{"spoof":true}' })
  );
  expect(alice.frames().at(-1)).toEqual({ op: 'refused', topic: 'user:bob' });
  expect(bob.frames()).toEqual([
    { op: 'grants', topics: ['user:bob'], mux: MUX_PROTOCOL_VERSION },
    { op: 'suback', topic: 'user:bob' },
  ]);

  const door = await f.connect('c-door', ['doorbell:s1'], {
    listenOnly: true,
    mux: true,
    identity: ALICE,
  });
  await f.hub.message('c-door', encodeFrame({ op: 'obs.end' }));
  expect(door.closes).toEqual([{ code: 1008, reason: 'listen only' }]);
});

function oversizedFixture() {
  let called = 0;
  const f = hubFixture(
    noopMux({
      syncQuery: async () => {
        called += 1;
        return { kind: 'ok', status: 200, results: [] };
      },
      syncMutate: async () => {
        called += 1;
        return { kind: 'ok', status: 200, results: [] };
      },
      obsTelemetry: async () => {
        called += 1;
        return { kind: 'ok' };
      },
      authRebind: async () => {
        called += 1;
        return { kind: 'ok' };
      },
    })
  );
  return { f, calls: () => called };
}

test('oversized sync sheds too_large while oversized telemetry/rebind/raw close 1009', async () => {
  const { f, calls } = oversizedFixture();
  const ws = await f.connect('c-alice', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  await f.hub.message(
    'c-alice',
    encodeFrame({
      op: 'sync.q',
      id: 'big-q',
      batch: { pad: 'a'.repeat(MAX_MUX_SYNC_BYTES) },
    })
  );
  await f.hub.message(
    'c-alice',
    encodeFrame({
      op: 'sync.m',
      id: 'big-utf8',
      batch: { pad: '漢'.repeat(12_000) },
    })
  );
  expect(ws.closes).toEqual([]);
  expect(ws.frames().slice(1)).toEqual([
    { op: 'sync.http', id: 'big-q', reason: 'too_large' },
    { op: 'sync.http', id: 'big-utf8', reason: 'too_large' },
  ]);

  await f.hub.message(
    'c-alice',
    encodeFrame({
      op: 'obs.tel',
      sample: { pad: 't'.repeat(MAX_MUX_TELEMETRY_BYTES) },
    })
  );
  await f.hub.message(
    'c-alice',
    JSON.stringify({
      op: 'auth.rebind',
      token: 'tok-1',
      pad: 'r'.repeat(MAX_MUX_REBIND_BYTES),
    })
  );
  await f.hub.message('c-alice', 'x'.repeat(MAX_CLIENT_FRAME_BYTES + 1));
  expect(calls()).toBe(0);
  expect(ws.closes).toEqual([
    { code: 1009, reason: 'message too large' },
    { code: 1009, reason: 'message too large' },
    { code: 1009, reason: 'message too large' },
  ]);
});

test('revoked auth.rebind and sync.q emit auth.revoked, close 4401, and forget connection', async () => {
  const f = hubFixture(
    noopMux({
      authRebind: async (_id, token) =>
        token === 'bad'
          ? { kind: 'revoked', reason: 'session_revoked', epoch: 7 }
          : { kind: 'ok' },
      syncQuery: async (_id, req) =>
        req.id === 'banned'
          ? { kind: 'revoked', reason: 'account_withdrawn', epoch: 9 }
          : { kind: 'ok', status: 200, results: [] },
    })
  );
  const c1 = await f.connect('c1', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  await f.hub.message('c1', encodeFrame({ op: 'auth.rebind', token: 'bad' }));
  expect(c1.frames().at(-1)).toEqual({
    op: 'auth.revoked',
    reason: 'session_revoked',
    epoch: 7,
  });
  expect(c1.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
  await f.hub.message('c1', encodeFrame({ op: 'sync.q', id: 'x', batch: {} }));
  expect(c1.closes.at(-1)).toEqual({
    code: 1011,
    reason: 'unknown connection',
  });

  const c2 = await f.connect('c2', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  await f.hub.message(
    'c2',
    encodeFrame({ op: 'sync.q', id: 'banned', batch: {} })
  );
  expect(c2.frames().at(-1)).toEqual({
    op: 'auth.revoked',
    reason: 'account_withdrawn',
    epoch: 9,
  });
  expect(c2.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
});

test('auth.revocation publish and publishBatch kick matching account even after unsub', async () => {
  const f = hubFixture(noopMux());
  const alice = await f.connect('c3', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  const bob = await f.connect('c-bob', ['user:bob'], {
    mux: true,
    identity: BOB,
  });
  await f.hub.message('c3', encodeFrame({ op: 'sub', topic: 'user:alice' }));
  await f.hub.message('c3', encodeFrame({ op: 'unsub', topic: 'user:alice' }));
  await f.hub.message('c-bob', encodeFrame({ op: 'sub', topic: 'user:bob' }));
  await f.hub.publish(
    'user:alice',
    JSON.stringify({
      type: 'auth.revocation',
      accountId: 'alice',
      reason: 'session_revoked',
      issuedAtMs: 1_000,
      epoch: 12,
    })
  );
  expect(alice.frames().at(-1)).toEqual({
    op: 'auth.revoked',
    reason: 'session_revoked',
    epoch: 12,
  });
  expect(alice.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
  expect(bob.closes).toEqual([]);

  const c4 = await f.connect('c4', ['user:alice'], {
    mux: true,
    identity: ALICE,
  });
  await f.hub.message('c4', encodeFrame({ op: 'sub', topic: 'user:alice' }));
  await f.hub.publishBatch([
    {
      topic: 'user:alice',
      data: JSON.stringify({
        type: 'auth.revocation',
        accountId: 'alice',
        reason: 'account_erased',
        issuedAtMs: 2_000,
      }),
    },
  ]);
  expect(c4.frames().at(-1)).toEqual({
    op: 'auth.revoked',
    reason: 'account_erased',
    epoch: 0,
  });
  expect(c4.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
});
