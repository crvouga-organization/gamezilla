import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import type { SocketHandlers } from '@platform/pubsub-websocket-shared/socket';
import {
  encodeFrame,
  MUX_PROTOCOL_VERSION,
  parseClientFrame,
} from '@platform/pubsub-websocket-shared/wire';

function socketHarness(options?: { readonly mux?: boolean }) {
  const time = createHarnessClock({ startMs: 1_000 });
  const sockets: {
    readonly sent: string[];
    readonly handlers: SocketHandlers;
    closed: boolean;
  }[] = [];
  const pubsub = createWebSocketPubSub({
    url: 'wss://api.example.test/api/pubsub',
    credentials: async () => ({ token: 'tok-1', anonId: 'dev-1' }),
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
    keepaliveMs: 60_000,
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
  const mux = pubsub.mux;
  if (mux === undefined) throw new Error('Expected mux support');
  return { pubsub, mux, time, sockets, admit };
}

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

test('mux stays enabled during benign topic-reauthorize backoff until the old socket actually closes', async () => {
  const f = socketHarness({ mux: true });
  const ws = await f.admit(0);
  expect(f.pubsub.status()).toBe('connected');
  expect(f.mux.isEnabled()).toBe(true);

  const unsub = f.pubsub.subscribe('room:newly-created', () => undefined);
  expect(f.pubsub.status()).toBe('connecting');
  expect(f.mux.isEnabled()).toBe(true);
  ws.sent.length = 0;

  const pending = f.mux.syncRequest({ op: 'sync.q', batch: { queries: [] } });
  const frame = parseClientFrame(ws.sent[0] ?? '');
  if (frame?.op !== 'sync.q')
    throw new Error('expected sync.q during reauthorize backoff');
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

  f.time.clock.advance(5_000);
  await Promise.resolve();
  expect(f.mux.isEnabled()).toBe(false);
  expect(f.mux.unavailableReason?.()).toBe('reconnecting');
  unsub();
  f.pubsub.close();
});
