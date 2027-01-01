import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { PubSubMuxAuthRevoked } from '@platform/pubsub-shared/interface';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { createLazyWebSocketPubSub } from '@platform/pubsub-websocket-shared/lazy-websocket-pubsub';
import type { SocketHandlers } from '@platform/pubsub-websocket-shared/socket';
import {
  encodeFrame,
  MUX_PROTOCOL_VERSION,
  parseClientFrame,
  WS_CLOSE_AUTH_REVOKED,
} from '@platform/pubsub-websocket-shared/wire';

const NAME = 'echoV1';
const GRANT = {
  op: 'grants',
  topics: null,
  mux: MUX_PROTOCOL_VERSION,
  requestNames: [NAME],
} as const;
const UNAVAILABLE = { kind: 'http', reason: 'unavailable' } as const;
const SESSION = { anonId: 'device', token: 'fixture', protocol: '1' };

type Query = Readonly<Record<string, string>>;

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

function fixture(initial: Query = SESSION) {
  const { timers, clock } = createHarnessClock();
  const options = { timers, random: () => 0.5, logger: createNoopLogger() };
  const sockets: { handlers: SocketHandlers; sent: string[] }[] = [];
  const reads: boolean[] = [];
  let current = async (): Promise<Query> => initial;
  const client = createLazyWebSocketPubSub(
    async () =>
      createWebSocketPubSub({
        ...options,
        url: 'wss://example.test/events',
        credentials: (fresh) => {
          reads.push(fresh);
          return current();
        },
        openSocket: (_url, handlers) => {
          const sent: string[] = [];
          sockets.push({ handlers, sent });
          return { send: (raw) => void sent.push(raw), close: () => undefined };
        },
      }),
    options
  );
  const open = async () => {
    await settle();
    const socket = sockets.at(-1);
    if (!socket) throw new Error('missing socket');
    socket.handlers.onOpen();
    return socket;
  };
  const admit = async () => {
    const leave = client.subscribe('user:a', () => undefined);
    const socket = await open();
    socket.handlers.onMessage(encodeFrame(GRANT));
    socket.handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:a' }));
    const port = client.liveRequest;
    if (!port?.supports(NAME)) throw new Error('missing negotiated request');
    return { ...socket, leave, port };
  };
  return {
    client,
    sockets,
    reads,
    clock,
    open,
    admit,
    credentials: (next: () => Promise<Query>) => {
      current = next;
    },
  };
}

test('negotiation waits for the matching subscription and adds no demand', async () => {
  const { client, sockets, reads, open } = fixture();
  expect(client.liveRequest).toBeUndefined();
  await settle();
  expect(sockets).toHaveLength(0);
  const leave = client.subscribe('user:a', () => undefined);
  const { handlers, sent } = await open();
  expect(client.liveRequest?.supports(NAME)).toBeFalsy();
  handlers.onMessage(encodeFrame(GRANT));
  expect(client.liveRequest?.supports(NAME)).toBeFalsy();
  handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:other' }));
  expect(client.liveRequest?.supports(NAME)).toBeFalsy();
  handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:a' }));
  const port = client.liveRequest;
  expect(port?.supports(NAME)).toBe(true);
  expect(port?.supports('echoV2')).toBe(false);
  expect(await port?.send('echoV2', {})).toEqual(UNAVAILABLE);
  expect(reads).toEqual([false]);
  leave();
  expect(sent.map((raw) => parseClientFrame(raw)?.op)).toEqual([
    'sub',
    'unsub',
  ]);
  expect(sockets).toHaveLength(1);
  client.close();
  expect(port?.supports(NAME)).toBe(false);
  expect(client.liveRequest).toBeUndefined();
});

test('a grant without a confirmed socket open cannot establish a binding', async () => {
  const f = fixture();
  f.client.subscribe('user:a', () => undefined);
  await settle();
  const socket = f.sockets[0];
  if (!socket) throw new Error('missing opening socket');
  socket.handlers.onMessage(encodeFrame(GRANT));
  socket.handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:a' }));
  expect(f.client.liveRequest).toBeUndefined();
  socket.handlers.onOpen();
  expect(f.client.liveRequest).toBeUndefined();
  f.client.close();
});

function mutation(raw: string | undefined) {
  const frame = parseClientFrame(raw ?? '');
  if (frame?.op !== 'sync.m') throw new Error('expected a mutation request');
  return frame;
}

test('a confirmed bearer uses one named mutation and only accepts its matching reply', async () => {
  const f = fixture();
  const { port, sent, handlers } = await f.admit();
  const input = { n: 1, nested: { n: 2 } };
  const one = port.send(NAME, input);
  const two = port.send(NAME, { n: 3 });
  await settle();
  expect(f.reads).toEqual([false, false, false]);
  expect(sent).toHaveLength(3);
  const a = mutation(sent[1]);
  const b = mutation(sent[2]);
  expect(a.batch).toEqual({ [NAME]: input });
  expect(Object.keys(a.batch)).toEqual([NAME]);
  expect(b.id).not.toBe(a.id);
  const reply = { op: 'sync.mr', status: 201, results: 'yes' } as const;
  handlers.onMessage(encodeFrame({ ...reply, id: a.id, op: 'sync.qr' }));
  handlers.onMessage(encodeFrame({ ...reply, id: b.id }));
  handlers.onMessage(
    encodeFrame({ ...reply, id: a.id, status: 409, results: 'no' })
  );
  expect(await one).toEqual({ kind: 'ok', status: 409, results: 'no' });
  expect(await two).toEqual({ kind: 'ok', status: 201, results: 'yes' });
  expect(f.clock.pendingOneShotCount()).toBe(0);
  f.client.close();
});

test('ordinary sync still rebinds once and a different explicit binding disables requests', async () => {
  const f = fixture();
  const { port, handlers, sent } = await f.admit();
  const result = f.client.mux?.syncHttp?.({
    method: 'POST',
    path: '/m',
    queryPath: '/q',
    mutationsPath: '/m',
    body: '{}',
    bearer: SESSION.token,
  });
  expect(sent.map((raw) => parseClientFrame(raw)?.op)).toEqual([
    'sub',
    'auth.rebind',
    'sync.m',
  ]);
  const { id } = mutation(sent.at(-1));
  handlers.onMessage(
    encodeFrame({ op: 'sync.mr', id, status: 200, results: {} })
  );
  expect((await result)?.status).toBe(200);
  expect(port.supports(NAME)).toBe(true);
  const pending = port.send(NAME, {});
  expect(f.client.mux?.rebindAuth('different')).toBe(true);
  expect(await pending).toEqual(UNAVAILABLE);
  expect(f.client.mux?.rebindAuth(SESSION.token)).toBe(true);
  expect(port.supports(NAME)).toBe(false);
  expect(sent.map((raw) => parseClientFrame(raw)?.op).slice(3)).toEqual([
    'auth.rebind',
    'auth.rebind',
  ]);
  f.client.close();
});

test('changed device, protocol, token, or sign-in state never transmits on the old binding', async () => {
  const guest = { anonId: SESSION.anonId, protocol: SESSION.protocol };
  const changes: readonly [Query, Query][] = [
    [SESSION, { ...SESSION, token: 'replacement' }],
    [SESSION, { ...SESSION, anonId: 'other' }],
    [SESSION, { ...SESSION, protocol: '2' }],
    [SESSION, guest],
    [guest, SESSION],
  ];
  for (const [initial, current] of changes) {
    const f = fixture(initial);
    const { port, sent } = await f.admit();
    f.credentials(async () => current);
    expect(await port.send(NAME, {})).toEqual(UNAVAILABLE);
    expect(port.supports(NAME)).toBe(false);
    expect(sent).toHaveLength(1);
    expect(f.sockets).toHaveLength(1);
    f.client.close();
  }
});

test('a guest can send and a server rebind hint retires the grant without retrying', async () => {
  const f = fixture({ anonId: 'guest', protocol: '1' });
  const { port, sent, handlers } = await f.admit();
  const result = port.send(NAME, { body: 'hello' });
  await settle();
  const { id } = mutation(sent[1]);
  handlers.onMessage(
    encodeFrame({ op: 'sync.http', id, reason: 'busy', rebind: true })
  );
  expect(await result).toEqual({ kind: 'http', reason: 'busy' });
  expect(port.supports(NAME)).toBe(false);
  expect(await port.send(NAME, {})).toEqual(UNAVAILABLE);
  expect(sent).toHaveLength(2);
  f.client.close();
});

test('a failed credential read or an unsettled subscription prevents transmission', async () => {
  const f = fixture();
  const { port, sent, handlers } = await f.admit();
  f.credentials(async () => {
    throw new Error('signed out');
  });
  expect(await port.send(NAME, {})).toEqual(UNAVAILABLE);
  f.credentials(async () => SESSION);
  const pending = port.send(NAME, {});
  const leave = f.client.subscribe('user:b', () => undefined);
  expect(await pending).toEqual(UNAVAILABLE);
  expect(port.supports(NAME)).toBe(false);
  handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:b' }));
  expect(port.supports(NAME)).toBe(true);
  const previous = port.send(NAME, {});
  handlers.onMessage(encodeFrame({ ...GRANT, requestNames: [NAME, 'echoV2'] }));
  handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:a' }));
  handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:b' }));
  expect(await previous).toEqual(UNAVAILABLE);
  expect(port.supports(NAME)).toBe(false);
  expect(sent.every((raw) => parseClientFrame(raw)?.op === 'sub')).toBe(true);
  leave();
  f.client.close();
});

test('abort and timeout cover credential lookup and never transmit after it resolves', async () => {
  const f = fixture();
  const { port, sent, handlers } = await f.admit();
  const controller = new AbortController();
  const gate = Promise.withResolvers<Query>();
  f.credentials(() => gate.promise);
  const cancelled = port.send(NAME, {}, { signal: controller.signal });
  const timed = port.send(NAME, {}, { timeoutMs: 10 });
  handlers.onMessage(
    encodeFrame({ op: 'sync.mr', id: 'm1', status: 200, results: {} })
  );
  controller.abort();
  expect(await cancelled).toEqual(UNAVAILABLE);
  expect(await port.send(NAME, {}, { signal: controller.signal })).toEqual(
    UNAVAILABLE
  );
  expect(f.reads).toHaveLength(3);
  f.clock.advance(10);
  expect(await timed).toEqual({ kind: 'http', reason: 'timeout' });
  expect(f.clock.pendingOneShotCount()).toBe(0);
  gate.resolve(SESSION);
  await settle();
  expect(sent).toHaveLength(1);
  f.client.close();
});

test('abort and timeout discard late replies and clear the pending requests', async () => {
  const f = fixture();
  const { port, sent, handlers } = await f.admit();
  const controller = new AbortController();
  const pending = port.send(NAME, {}, { signal: controller.signal });
  const timed = port.send(NAME, {}, { timeoutMs: 20 });
  await settle();
  expect(sent).toHaveLength(3);
  controller.abort();
  f.clock.advance(20);
  expect(await pending).toEqual(UNAVAILABLE);
  expect(await timed).toEqual({ kind: 'http', reason: 'timeout' });
  expect(f.clock.pendingOneShotCount()).toBe(0);
  const next = port.send(NAME, {});
  await settle();
  for (const raw of sent.slice(1, 3)) {
    const { id } = mutation(raw);
    handlers.onMessage(
      encodeFrame({ op: 'sync.mr', id, status: 200, results: 'late' })
    );
  }
  const { id } = mutation(sent.at(-1));
  handlers.onMessage(encodeFrame({ op: 'sync.http', id, reason: 'busy' }));
  expect(await next).toEqual({ kind: 'http', reason: 'busy' });
  expect(port.supports(NAME)).toBe(true);
  f.client.close();
});

test('a revoked session fails sent and unsent requests, disables support and notifies once', async () => {
  const f = fixture();
  const { port, sent, handlers } = await f.admit();
  const events: PubSubMuxAuthRevoked[] = [];
  const support: boolean[] = [];
  f.client.mux?.onAuthRevoked((event) => {
    events.push(event);
    support.push(port.supports(NAME));
  });
  const pending = port.send(NAME, {});
  await settle();
  const checking = port.send(NAME, {});
  const event = { reason: 'session_revoked', epoch: 5 };
  handlers.onMessage(encodeFrame({ op: 'auth.revoked', ...event }));
  handlers.onClose(WS_CLOSE_AUTH_REVOKED);
  expect(await pending).toEqual({ kind: 'revoked', ...event });
  expect(await checking).toEqual({ kind: 'revoked', ...event });
  expect(events).toEqual([event]);
  expect(support).toEqual([false]);
  expect(sent).toHaveLength(2);
  expect(await port.send(NAME, {})).toEqual(UNAVAILABLE);
  f.client.close();
});

test('a closed link never delivers delayed work on a new session', async () => {
  const f = fixture();
  const first = await f.admit();
  const pending = first.port.send(NAME, {});
  await settle();
  const gate = Promise.withResolvers<Query>();
  f.credentials(() => gate.promise);
  const checking = first.port.send(NAME, {});
  first.handlers.onClose();
  expect(await pending).toEqual({ kind: 'http', reason: 'closed' });
  expect(await checking).toEqual({ kind: 'http', reason: 'closed' });
  f.credentials(async () => ({ ...SESSION, token: 'new' }));
  f.clock.advance(1000);
  const second = await f.open();
  second.handlers.onMessage(encodeFrame(GRANT));
  second.handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:a' }));
  expect(f.client.liveRequest?.supports(NAME)).toBe(true);
  expect(first.port.supports(NAME)).toBe(false);
  expect(await first.port.send(NAME, {})).toEqual(UNAVAILABLE);
  gate.resolve(SESSION);
  await settle();
  expect(first.sent).toHaveLength(2);
  expect(second.sent).toHaveLength(1);
  const last = f.client.liveRequest?.send(NAME, {});
  f.client.close();
  expect(await last).toEqual({ kind: 'http', reason: 'closed' });
  expect(f.clock.pendingOneShotCount()).toBe(0);
});

test('a revocation close during credential lookup is terminal without a reply', async () => {
  const f = fixture();
  const { port, handlers, sent } = await f.admit();
  const pending = port.send(NAME, {});
  handlers.onClose(WS_CLOSE_AUTH_REVOKED);
  expect(await pending).toEqual({
    kind: 'revoked',
    reason: 'session_revoked',
    epoch: 0,
  });
  expect(port.supports(NAME)).toBe(false);
  expect(sent).toHaveLength(1);
  f.client.close();
});

test('oversize and invalid payloads cannot send a different envelope', async () => {
  const f = fixture();
  const { port, sent } = await f.admit();
  expect(await port.send(NAME, { message: 'あ'.repeat(12000) })).toEqual({
    kind: 'http',
    reason: 'too_large',
  });
  expect(await port.send(NAME, { toJSON: () => undefined })).toEqual(
    UNAVAILABLE
  );
  expect(sent).toHaveLength(1);
  expect(f.reads).toHaveLength(1);
  f.client.close();
});

test('old peers and invalid or mismatched grants expose no named requests', async () => {
  const cases: readonly (readonly [unknown, boolean])[] = [
    [{ op: 'grants', topics: null }, false],
    [{ ...GRANT, mux: MUX_PROTOCOL_VERSION + 1 }, false],
    [{ ...GRANT, topics: {} }, false],
    ...[
      undefined,
      null,
      NAME,
      [],
      [1],
      [''],
      ['bad name'],
      [NAME, NAME],
      ['constructor'],
      ['__proto__'],
      ['prototype'],
      ['x'.repeat(65)],
      Array.from({ length: 17 }, (_, i) => 'n' + String(i)),
    ].map((requestNames) => [{ ...GRANT, requestNames }, true] as const),
  ];
  for (const [frame, expectedMux] of cases) {
    const f = fixture();
    f.client.subscribe('user:a', () => undefined);
    const { handlers } = await f.open();
    handlers.onMessage(JSON.stringify(frame));
    handlers.onMessage(encodeFrame({ op: 'suback', topic: 'user:a' }));
    expect(f.client.liveRequest).toBeUndefined();
    expect(f.client.mux?.isEnabled()).toBe(expectedMux);
    f.client.close();
  }
});
