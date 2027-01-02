import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type {
  PubSubMux,
  PubSubMuxAuthRevoked,
} from '@platform/pubsub-shared/interface';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import {
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
} from '@platform/pubsub-websocket-shared/frame-limits';
import { createLazyWebSocketPubSub } from '@platform/pubsub-websocket-shared/lazy-websocket-pubsub';
import type { SocketHandlers } from '@platform/pubsub-websocket-shared/socket';
import {
  encodeFrame,
  MUX_PROTOCOL_VERSION,
  parseClientFrame,
  WS_CLOSE_AUTH_REVOKED,
} from '@platform/pubsub-websocket-shared/wire';

function socketHarness(options?: {
  readonly mux?: boolean;
  readonly keepaliveMs?: number;
}) {
  const time = createHarnessClock({ startMs: 1_000 });
  const sockets: {
    readonly sent: string[];
    readonly handlers: SocketHandlers;
    closed: boolean;
  }[] = [];
  let credCalls = 0;
  const freshFlags: boolean[] = [];
  const pubsub = createWebSocketPubSub({
    url: 'wss://api.example.test/api/pubsub',
    credentials: async (fresh) => {
      credCalls += 1;
      freshFlags.push(fresh);
      return { token: `tok-${String(credCalls)}`, anonId: 'dev-1' };
    },
    openSocket: (_url, handlers) => {
      const sent: string[] = [];
      const entry = { sent, handlers, closed: false };
      sockets.push(entry);
      return {
        send: (raw) => void entry.sent.push(raw),
        close: () => {
          entry.closed = true;
        },
      };
    },
    timers: time.timers,
    random: () => 0.5,
    logger: createNoopLogger(),
    keepaliveMs: options?.keepaliveMs ?? 60_000,
  });
  const admit = async (index = 0) => {
    for (let i = 0; i < 10 && sockets.length <= index; i += 1) {
      await Promise.resolve();
    }
    const ws = sockets[index];
    if (ws === undefined) throw new Error(`missing socket ${String(index)}`);
    ws.handlers.onOpen();
    ws.handlers.onMessage(
      encodeFrame({
        op: 'grants',
        topics: ['user:alice'],
        ...(options?.mux === true ? { mux: MUX_PROTOCOL_VERSION } : {}),
      })
    );
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    return ws;
  };
  const support = requiredMux(pubsub.mux);
  return { pubsub, time, sockets, freshFlags, admit, ...support };
}

function requiredMux(mux: PubSubMux | undefined) {
  if (!mux?.syncHttp) throw new Error('Expected mux support');
  return { mux, syncHttp: mux.syncHttp.bind(mux) };
}

test('client mux stays disabled when grants.mux !== 1 and while connecting or closed', async () => {
  const f = socketHarness({ mux: false });
  expect(f.pubsub.mux?.isEnabled()).toBe(false);
  expect(
    await f.pubsub.mux?.syncRequest({ op: 'sync.q', batch: { queries: [] } })
  ).toEqual({ kind: 'http', reason: 'unavailable' });
  expect(f.pubsub.mux?.sendObs({ op: 'obs.end' })).toBe(false);

  const ws = await f.admit();
  expect(f.pubsub.mux?.isEnabled()).toBe(false);
  expect(
    await f.pubsub.mux?.syncRequest({ op: 'sync.q', batch: { queries: [] } })
  ).toEqual({ kind: 'http', reason: 'unavailable' });
  expect(f.pubsub.mux?.sendObs({ op: 'obs.end' })).toBe(false);
  expect(f.pubsub.mux?.rebindAuth('tok-1')).toBe(false);
  expect(ws.sent).toEqual([]);
  f.pubsub.close();
});

async function checkOversize(mux: PubSubMux, sent: string[]) {
  const sentBeforeOversize = sent.length;
  expect(
    await mux.syncRequest({
      op: 'sync.m',
      batch: { pad: '漢'.repeat(12_000) },
    })
  ).toEqual({ kind: 'http', reason: 'too_large' });
  expect(
    await mux.syncRequest({
      op: 'sync.m',
      batch: { pad: 'x'.repeat(MAX_MUX_SYNC_BYTES) },
    })
  ).toEqual({ kind: 'http', reason: 'too_large' });
  expect(
    mux.sendObs({
      op: 'obs.tel',
      sample: { pad: 't'.repeat(MAX_MUX_TELEMETRY_BYTES) },
    })
  ).toBe(false);
  expect(sent.length).toBe(sentBeforeOversize);
}

test('client mux handles sync replies, sync.http failover, oversized caps, obs.full, and timeout', async () => {
  const f = socketHarness({ mux: true });
  const ws = await f.admit();
  expect(f.pubsub.mux?.isEnabled()).toBe(true);
  let fullCount = 0;
  f.pubsub.mux?.onObsFull(() => {
    fullCount += 1;
  });

  const qPromise = f.mux.syncRequest({
    op: 'sync.q',
    batch: { queries: [{ name: 'q1' }] },
  });
  const qFrame = parseClientFrame(ws.sent.at(-1) ?? '');
  expect(qFrame?.op).toBe('sync.q');
  if (qFrame?.op !== 'sync.q') return;
  ws.handlers.onMessage(
    encodeFrame({
      op: 'sync.qr',
      id: qFrame.id,
      status: 200,
      results: { responses: [{ ok: true }] },
    })
  );
  expect(await qPromise).toEqual({
    kind: 'ok',
    status: 200,
    results: { responses: [{ ok: true }] },
  });

  const busyPromise = f.mux.syncRequest({
    op: 'sync.m',
    batch: { mutations: [] },
  });
  const mFrame = parseClientFrame(ws.sent.at(-1) ?? '');
  if (mFrame?.op !== 'sync.m') throw new Error('expected sync.m');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.http', id: mFrame.id, reason: 'busy' })
  );
  expect(await busyPromise).toEqual({ kind: 'http', reason: 'busy' });

  await checkOversize(f.mux, ws.sent);
  expect(f.mux.sendObs({ op: 'obs.end' })).toBe(true);
  ws.handlers.onMessage(encodeFrame({ op: 'obs.full' }));
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
  expect(fullCount).toBe(1);

  const timeoutPromise = f.mux.syncRequest(
    { op: 'sync.q', batch: { queries: [] } },
    { timeoutMs: 250 }
  );
  f.time.clock.advance(250);
  expect(await timeoutPromise).toEqual({ kind: 'http', reason: 'timeout' });
  f.pubsub.close();
});

test('auth.revoked and close 4401 fail pending mux requests, fire listener once, and renew credentials', async () => {
  const f = socketHarness({ mux: true });
  const events: PubSubMuxAuthRevoked[] = [];
  f.pubsub.mux?.onAuthRevoked((event) => events.push(event));
  const ws0 = await f.admit(0);
  const p0 = f.mux.syncRequest({
    op: 'sync.q',
    batch: { queries: [] },
  });
  ws0.handlers.onMessage(
    encodeFrame({ op: 'auth.revoked', reason: 'session_revoked', epoch: 5 })
  );
  expect(await p0).toEqual({
    kind: 'revoked',
    reason: 'session_revoked',
    epoch: 5,
  });
  ws0.handlers.onClose(WS_CLOSE_AUTH_REVOKED);
  expect(events).toEqual([{ reason: 'session_revoked', epoch: 5 }]);

  f.time.clock.advance(30_000);
  const ws1 = await f.admit(1);
  expect(f.freshFlags[1]).toBe(true);
  const p1 = f.mux.syncRequest({
    op: 'sync.q',
    batch: { queries: [] },
  });
  ws1.handlers.onClose(WS_CLOSE_AUTH_REVOKED);
  expect(await p1).toEqual({
    kind: 'revoked',
    reason: 'session_revoked',
    epoch: 0,
  });
  expect(events).toHaveLength(2);
  f.pubsub.close();
});

test('lazy pubsub keeps mux undefined before load and exposes it on arrival without eager loading', async () => {
  const time = createHarnessClock({ startMs: 1_000 });
  let loads = 0;
  const fullListeners: (() => void)[] = [];
  const revokeListeners: ((event: PubSubMuxAuthRevoked) => void)[] = [];
  const lazy = createLazyWebSocketPubSub(
    async () => {
      loads += 1;
      const mux: PubSubMux = {
        isEnabled: () => true,
        syncRequest: async () => ({ kind: 'ok', status: 200, results: {} }),
        sendObs: () => true,
        rebindAuth: () => true,
        onObsFull: (cb) => {
          fullListeners.push(cb);
          return () => undefined;
        },
        onAuthRevoked: (cb) => {
          revokeListeners.push(cb);
          return () => undefined;
        },
      };
      return {
        mux,
        publish: async () => undefined,
        subscribe: () => () => undefined,
        status: () => 'connected',
        onStatus: () => () => undefined,
        close: () => undefined,
      };
    },
    { timers: time.timers, random: () => 0.5, logger: createNoopLogger() }
  );
  let full = 0;
  let revoked = 0;
  expect(lazy.mux).toBeUndefined();
  expect(loads).toBe(0);
  lazy.onStatus(() => {
    lazy.mux?.onObsFull(() => {
      full += 1;
    });
    lazy.mux?.onAuthRevoked(() => {
      revoked += 1;
    });
  });

  lazy.subscribe('user:alice', () => undefined);
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  expect(loads).toBe(1);
  expect(lazy.mux?.isEnabled()).toBe(true);
  fullListeners[0]?.();
  revokeListeners[0]?.({ reason: 'signed_out', epoch: 1 });
  expect(full).toBe(1);
  expect(revoked).toBe(1);
  lazy.close();
});

test('syncHttp skips non-POST, non-sync paths, and oversized batches without sending', async () => {
  const f = socketHarness({ mux: true });
  const ws = await f.admit(0);
  const paths = { queryPath: '/api/query', mutationsPath: '/api/mutations' };
  const skipCases = [
    { method: 'GET' as const, path: '/api/query', body: undefined },
    { method: 'POST' as const, path: '/api/other', body: '{}' },
    {
      method: 'POST' as const,
      path: '/api/query',
      body: JSON.stringify({ pad: 'z'.repeat(MAX_MUX_SYNC_BYTES) }),
    },
  ];
  for (const input of skipCases) {
    expect(
      await f.syncHttp({ ...input, ...paths, bearer: 'tok-a' })
    ).toBeNull();
  }
  expect(ws.sent).toHaveLength(0);
  f.pubsub.close();
});

test('syncHttp rebinds once per bearer per socket, handles busy fallback, and maps revocation to 401', async () => {
  const f = socketHarness({ mux: true });
  const ws = await f.admit(0);
  const paths = { queryPath: '/api/query', mutationsPath: '/api/mutations' };
  const p1 = f.syncHttp({
    method: 'POST',
    path: '/api/query',
    ...paths,
    body: JSON.stringify({ queries: [] }),
    bearer: 'tok-a',
  });
  const frames1 = ws.sent.map((raw) => parseClientFrame(raw));
  expect(frames1.map((frame) => frame?.op)).toEqual(['auth.rebind', 'sync.q']);
  const q1 = frames1[1];
  if (q1?.op !== 'sync.q') throw new Error('expected sync.q');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.qr', id: q1.id, status: 200, results: { ok: 1 } })
  );
  const r1 = await p1;
  expect(r1?.status).toBe(200);
  expect(await r1?.json()).toEqual({ ok: 1 });

  const p2 = f.syncHttp({
    method: 'POST',
    path: '/api/mutations',
    ...paths,
    body: JSON.stringify({ mutations: [] }),
    bearer: 'tok-a',
  });
  const m2 = parseClientFrame(ws.sent.at(-1) ?? '');
  if (m2?.op !== 'sync.m') throw new Error('expected sync.m');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.http', id: m2.id, reason: 'busy' })
  );
  expect(await p2).toBeNull();

  const p3 = f.syncHttp({
    method: 'POST',
    path: '/api/query',
    ...paths,
    body: JSON.stringify({ queries: [] }),
    bearer: 'tok-b',
  });
  const frames3 = ws.sent.slice(-2).map((raw) => parseClientFrame(raw));
  expect(frames3.map((frame) => frame?.op)).toEqual(['auth.rebind', 'sync.q']);
  ws.handlers.onMessage(
    encodeFrame({ op: 'auth.revoked', reason: 'session_revoked', epoch: 7 })
  );
  const r3 = await p3;
  expect(r3?.status).toBe(401);
  expect(await r3?.json()).toEqual({ reason: 'revoked' });
  f.pubsub.close();
});

test('explicit rebindAuth records lastReboundToken so next syncHttp skips duplicate rebind', async () => {
  const f = socketHarness({ mux: true });
  const ws = await f.admit(0);
  const paths = { queryPath: '/api/query', mutationsPath: '/api/mutations' };
  expect(f.mux.rebindAuth('tok-explicit')).toBe(true);
  const p = f.syncHttp({
    method: 'POST',
    path: '/api/query',
    ...paths,
    body: JSON.stringify({ queries: [] }),
    bearer: 'tok-explicit',
  });
  const frames = ws.sent.map((raw) => parseClientFrame(raw));
  expect(frames.map((frame) => frame?.op)).toEqual(['auth.rebind', 'sync.q']);
  const q = frames[1];
  if (q?.op !== 'sync.q') throw new Error('expected sync.q');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.qr', id: q.id, status: 200, results: { ok: 1 } })
  );
  expect((await p)?.status).toBe(200);
  f.pubsub.close();
});

test('syncHttp retries once over the socket after a rebind hint and falls back if retry also hints rebind', async () => {
  const f = socketHarness({ mux: true });
  const ws = await f.admit(0);
  const paths = { queryPath: '/api/query', mutationsPath: '/api/mutations' };
  expect(f.mux.rebindAuth('tok-hibernated')).toBe(true);
  ws.sent.length = 0;

  const p1 = f.syncHttp({
    method: 'POST',
    path: '/api/query',
    ...paths,
    body: JSON.stringify({ queries: [] }),
    bearer: 'tok-hibernated',
  });
  const q1 = parseClientFrame(ws.sent[0] ?? '');
  if (q1?.op !== 'sync.q') throw new Error('expected initial sync.q');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.http', id: q1.id, reason: 'busy', rebind: true })
  );
  await Promise.resolve();
  const retryFrames = ws.sent.slice(1).map((raw) => parseClientFrame(raw));
  expect(retryFrames.map((frame) => frame?.op)).toEqual([
    'auth.rebind',
    'sync.q',
  ]);
  const q2 = retryFrames[1];
  if (q2?.op !== 'sync.q') throw new Error('expected retried sync.q');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.qr', id: q2.id, status: 200, results: { ok: 2 } })
  );
  const r1 = await p1;
  expect(r1?.status).toBe(200);
  expect(await r1?.json()).toEqual({ ok: 2 });

  ws.sent.length = 0;
  const p2 = f.syncHttp({
    method: 'POST',
    path: '/api/mutations',
    ...paths,
    body: JSON.stringify({ mutations: [] }),
    bearer: 'tok-hibernated',
  });
  const m1 = parseClientFrame(ws.sent[0] ?? '');
  if (m1?.op !== 'sync.m') throw new Error('expected sync.m');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.http', id: m1.id, reason: 'busy', rebind: true })
  );
  await Promise.resolve();
  const m2 = parseClientFrame(ws.sent.at(-1) ?? '');
  if (m2?.op !== 'sync.m') throw new Error('expected retried sync.m');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.http', id: m2.id, reason: 'busy', rebind: true })
  );
  expect(await p2).toBeNull();
  expect(ws.sent.map((raw) => parseClientFrame(raw)?.op)).toEqual([
    'sync.m',
    'auth.rebind',
    'sync.m',
  ]);
  f.pubsub.close();
});

test('mux stays enabled during pending topic subscribe and disables on refusal or disconnect', async () => {
  const f = socketHarness({ mux: true });
  const ws = await f.admit(0);
  expect(f.pubsub.status()).toBe('connected');
  expect(f.mux.isEnabled()).toBe(true);

  const unsub = f.pubsub.subscribe('user:alice', () => undefined);
  expect(f.pubsub.status()).toBe('connecting');
  expect(f.mux.isEnabled()).toBe(true);
  ws.sent.length = 0;

  const pending = f.mux.syncRequest({ op: 'sync.q', batch: { queries: [] } });
  const frame = parseClientFrame(ws.sent[0] ?? '');
  if (frame?.op !== 'sync.q') throw new Error('expected sync.q during sub');
  ws.handlers.onMessage(
    encodeFrame({
      op: 'sync.qr',
      id: frame.id,
      status: 200,
      results: { ok: true },
    })
  );
  expect(await pending).toEqual({
    kind: 'ok',
    status: 200,
    results: { ok: true },
  });

  ws.handlers.onMessage(encodeFrame({ op: 'refused', topic: 'user:alice' }));
  await Promise.resolve();
  expect(f.mux.isEnabled()).toBe(false);
  expect(f.mux.unavailableReason?.()).toBe('reconnecting');
  unsub();
  f.pubsub.close();
});

test('unavailableReason distinguishes cold_start, mux_not_granted, and reconnecting, and syncHttpDetailed reports fallback causes', async () => {
  const cold = socketHarness({ mux: false });
  expect(cold.mux.isEnabled()).toBe(false);
  expect(cold.mux.unavailableReason?.()).toBe('cold_start');
  await cold.admit(0);
  expect(cold.mux.isEnabled()).toBe(false);
  expect(cold.mux.unavailableReason?.()).toBe('mux_not_granted');
  cold.pubsub.close();

  const f = socketHarness({ mux: true });
  expect(f.mux.unavailableReason?.()).toBe('cold_start');
  const ws = await f.admit(0);
  const paths = { queryPath: '/api/query', mutationsPath: '/api/mutations' };
  const tooLarge = await f.mux.syncHttpDetailed?.({
    method: 'POST',
    path: '/api/query',
    body: JSON.stringify({ pad: 'x'.repeat(33_000) }),
    ...paths,
    bearer: 'tok-a',
  });
  expect(tooLarge).toEqual({ kind: 'fallback', reason: 'too_large' });

  ws.sent.length = 0;
  const rebindPending = f.mux.syncHttpDetailed?.({
    method: 'POST',
    path: '/api/query',
    body: JSON.stringify({ queries: [] }),
    ...paths,
    bearer: 'tok-a',
  });
  const q1 = parseClientFrame(ws.sent.at(-1) ?? '');
  if (q1?.op !== 'sync.q') throw new Error('expected sync.q');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.http', id: q1.id, reason: 'busy', rebind: true })
  );
  await Promise.resolve();
  const q2 = parseClientFrame(ws.sent.at(-1) ?? '');
  if (q2?.op !== 'sync.q') throw new Error('expected retried sync.q');
  ws.handlers.onMessage(
    encodeFrame({ op: 'sync.http', id: q2.id, reason: 'busy', rebind: true })
  );
  expect(await rebindPending).toEqual({ kind: 'fallback', reason: 'rebind' });

  f.pubsub.close();
  expect(f.mux.unavailableReason?.()).toBe('reconnecting');
});
