import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  type HubMuxHandler,
  type HubSocket,
  PubSubHub,
} from '@platform/pubsub-websocket-server/hub';
import type { HubMuxIdentity } from '@platform/pubsub-websocket-server/hub-listen-only';
import { createMemoryHubStore } from '@platform/pubsub-websocket-server/memory-hub-store';
import {
  encodeFrame,
  type HubFrame,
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

function orderedRebindFixture() {
  const rebind1 = Promise.withResolvers<void>();
  const events: string[] = [];
  const tokens = new Map<string, string>();
  const f = hubFixture({
    obsBeat: async () => ({ kind: 'ok' }),
    obsEnd: async () => ({ kind: 'ok' }),
    obsTelemetry: async () => ({ kind: 'ok' }),
    authRebind: async (_id, token, connId) => {
      events.push(`rebind-start:${token}`);
      if (token === 't1') await rebind1.promise;
      if (connId !== undefined) tokens.set(connId, token);
      events.push(`rebind-end:${token}`);
      return { kind: 'ok' };
    },
    syncMutate: async (_id, req, connId) => {
      const tok =
        connId === undefined ? 'none' : (tokens.get(connId) ?? 'none');
      events.push(`mutate:${req.id}:${tok}`);
      return { kind: 'ok', status: 200, results: { tok } };
    },
    syncQuery: async (id, req) => {
      events.push(`query:${id.actorId}:${req.id}`);
      return { kind: 'ok', status: 200, results: {} };
    },
  });
  return { f, events, rebind1 };
}

test('auth.rebind serializes before subsequent mux frames per connection without blocking siblings', async () => {
  const { f, events, rebind1 } = orderedRebindFixture();
  const alice = await f.connect('c-alice', ALICE);
  const bob = await f.connect('c-bob', BOB);

  const p1 = f.hub.message(
    'c-alice',
    encodeFrame({ op: 'auth.rebind', token: 't1' })
  );
  const p2 = f.hub.message(
    'c-alice',
    encodeFrame({ op: 'auth.rebind', token: 't2' })
  );
  const pm = f.hub.message(
    'c-alice',
    encodeFrame({ op: 'sync.m', id: 'm1', batch: {} })
  );
  await f.hub.message(
    'c-bob',
    encodeFrame({ op: 'sync.q', id: 'q-bob', batch: {} })
  );
  expect(bob.frames().at(-1)).toEqual({
    op: 'sync.qr',
    id: 'q-bob',
    status: 200,
    results: {},
  });
  expect(events).toEqual(['rebind-start:t1', 'query:bob:q-bob']);

  rebind1.resolve();
  await Promise.all([p1, p2, pm]);
  expect(events).toEqual([
    'rebind-start:t1',
    'query:bob:q-bob',
    'rebind-end:t1',
    'rebind-start:t2',
    'rebind-end:t2',
    'mutate:m1:t2',
  ]);
  expect(alice.frames().at(-1)).toEqual({
    op: 'sync.mr',
    id: 'm1',
    status: 200,
    results: { tok: 't2' },
  });
});

test('queued mux frames skip execution when preceding auth.rebind is revoked or connection closes', async () => {
  const gate = Promise.withResolvers<void>();
  let mutateCalls = 0;
  const f = hubFixture({
    obsBeat: async () => ({ kind: 'ok' }),
    obsEnd: async () => ({ kind: 'ok' }),
    obsTelemetry: async () => ({ kind: 'ok' }),
    syncQuery: async () => ({ kind: 'ok', status: 200, results: {} }),
    authRebind: async (_id, token) => {
      if (token === 'slow') await gate.promise;
      return token === 'bad'
        ? { kind: 'revoked', reason: 'session_revoked', epoch: 3 }
        : { kind: 'ok' };
    },
    syncMutate: async () => {
      mutateCalls += 1;
      return { kind: 'ok', status: 200, results: {} };
    },
  });
  await f.connect('c1', ALICE);
  await Promise.all([
    f.hub.message('c1', encodeFrame({ op: 'auth.rebind', token: 'bad' })),
    f.hub.message('c1', encodeFrame({ op: 'sync.m', id: 'm1', batch: {} })),
  ]);
  expect(mutateCalls).toBe(0);

  await f.connect('c2', ALICE);
  const slow = f.hub.message(
    'c2',
    encodeFrame({ op: 'auth.rebind', token: 'slow' })
  );
  const queued = f.hub.message(
    'c2',
    encodeFrame({ op: 'sync.m', id: 'm2', batch: {} })
  );
  await f.hub.close('c2');
  gate.resolve();
  await Promise.all([slow, queued]);
  expect(mutateCalls).toBe(0);
});

function createSaturatedFixture() {
  const syncGate = Promise.withResolvers<void>();
  const rebind1Gate = Promise.withResolvers<void>();
  const saturated = Promise.withResolvers<void>();
  let activeSync = 0;
  const rebindTokens: string[] = [];
  const holdSync = async (
    _id: HubMuxIdentity,
    req: { readonly id: string }
  ) => {
    activeSync += 1;
    if (activeSync === 8) saturated.resolve();
    await syncGate.promise;
    return { kind: 'ok' as const, status: 200, results: [{ id: req.id }] };
  };
  const f = hubFixture(
    {
      obsBeat: async () => ({ kind: 'ok' }),
      obsEnd: async () => ({ kind: 'ok' }),
      obsTelemetry: async () => ({ kind: 'ok' }),
      syncQuery: holdSync,
      syncMutate: holdSync,
      authRebind: async (_id, token) => {
        rebindTokens.push(token);
        if (token === 't1') await rebind1Gate.promise;
        return { kind: 'ok' };
      },
    },
    8
  );
  return { ...f, syncGate, rebind1Gate, saturated, rebindTokens };
}

test('auth.rebind uses dedicated +1 slot while socket and shard are saturated, and stays rate-limited', async () => {
  const f = createSaturatedFixture();
  const alice = await f.connect('c-alice', ALICE);
  await f.connect('c-bob', BOB);

  const inFlightWork = [
    ...['aq1', 'aq2'].map((id) =>
      f.hub.message('c-alice', encodeFrame({ op: 'sync.q', id, batch: {} }))
    ),
    ...['am1', 'am2'].map((id) =>
      f.hub.message('c-alice', encodeFrame({ op: 'sync.m', id, batch: {} }))
    ),
    ...['bq1', 'bq2', 'bq3', 'bq4'].map((id) =>
      f.hub.message('c-bob', encodeFrame({ op: 'sync.q', id, batch: {} }))
    ),
  ];
  await f.saturated.promise;

  await f.hub.message(
    'c-alice',
    encodeFrame({ op: 'sync.q', id: 'aq-shed', batch: {} })
  );
  await f.hub.message(
    'c-alice',
    encodeFrame({ op: 'sync.m', id: 'am-shed', batch: {} })
  );
  expect(alice.frames().slice(1)).toEqual([
    { op: 'sync.http', id: 'aq-shed', reason: 'busy' },
    { op: 'sync.http', id: 'am-shed', reason: 'busy' },
  ]);

  const t1 = f.hub.message(
    'c-alice',
    encodeFrame({ op: 'auth.rebind', token: 't1' })
  );
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  expect(f.rebindTokens).toEqual(['t1']);
  f.rebind1Gate.resolve();
  await t1;

  for (const token of ['t2', 't3', 't4', 't5-limited']) {
    await f.hub.message('c-alice', encodeFrame({ op: 'auth.rebind', token }));
  }
  expect(f.rebindTokens).toEqual(['t1', 't2', 't3', 't4']);

  f.syncGate.resolve();
  await Promise.all(inFlightWork);
  await f.hub.message(
    'c-alice',
    encodeFrame({ op: 'auth.rebind', token: 't5-still-limited' })
  );
  expect(f.rebindTokens).toEqual(['t1', 't2', 't3', 't4']);

  f.clock.advance(60_000);
  await f.hub.message(
    'c-alice',
    encodeFrame({ op: 'auth.rebind', token: 't6-after-window' })
  );
  expect(f.rebindTokens).toEqual(['t1', 't2', 't3', 't4', 't6-after-window']);
});
