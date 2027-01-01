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

function hubFixture(mux: HubMuxHandler) {
  const time = createHarnessClock({ startMs: 1_000 });
  const sockets = new Map<string, FakeSocket>();
  const hub = new PubSubHub({
    store: createMemoryHubStore(),
    socket: (connId) => sockets.get(connId) ?? null,
    logger: createNoopLogger(),
    now: time.clock.now,
    mux,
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
  return { hub, connect };
}

test('auth.rebind serializes before subsequent mux frames per connection without blocking siblings', async () => {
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
