import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  type HubMuxHandler,
  type HubSocket,
  PubSubHub,
} from '@platform/pubsub-websocket-server/hub';
import { createMemoryHubStore } from '@platform/pubsub-websocket-server/memory-hub-store';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import type { SocketHandlers } from '@platform/pubsub-websocket-shared/socket';
import { MUX_PROTOCOL_VERSION } from '@platform/pubsub-websocket-shared/wire';

const NAME = 'echoV1';
const IDENTITY = { actorId: 'a', accountId: 'a', deviceId: 'device' };
const ADMISSION = { mux: true, identity: IDENTITY };

async function connected(
  overrides: Partial<HubMuxHandler> = {},
  admission: Parameters<PubSubHub['open']>[2] = ADMISSION
) {
  const { timers, clock } = createHarnessClock();
  const logger = createNoopLogger();
  const opened = Promise.withResolvers<SocketHandlers>();
  const frames: string[] = [];
  const store = createMemoryHubStore();
  let socket: HubSocket | null = null;
  const hub = new PubSubHub({
    store,
    logger,
    now: clock.now,
    socket: () => socket,
    mux: {
      requestNames: [NAME],
      syncQuery: async () => ({ kind: 'http', reason: 'busy' }),
      syncMutate: async (identity, request) => ({
        kind: 'ok',
        status: 201,
        results: { identity, batch: request.batch },
      }),
      authRebind: async () => ({ kind: 'ok' }),
      obsBeat: async () => ({ kind: 'ok' }),
      obsEnd: async () => ({ kind: 'ok' }),
      obsTelemetry: async () => ({ kind: 'ok' }),
      ...overrides,
    },
  });
  const client = createWebSocketPubSub({
    credentials: async () => ({ anonId: IDENTITY.deviceId, token: 'fixture' }),
    url: 'wss://example.test/events',
    timers,
    logger,
    random: () => 0,
    openSocket: (_url, handlers) => {
      socket = {
        send: (raw) => {
          frames.push(raw);
          handlers.onMessage(raw);
        },
        close: handlers.onClose,
      };
      opened.resolve(handlers);
      return {
        send: (raw) => void hub.message('c', raw),
        close: () => void hub.close('c'),
      };
    },
  });
  (await opened.promise).onOpen();
  await hub.open('c', null, admission);
  return { client, frames, clock, store };
}

test('the hub advertises valid requests only to enabled duplex peers', async () => {
  const ordinary = { op: 'grants', topics: null };
  const mux = { ...ordinary, mux: MUX_PROTOCOL_VERSION };
  for (const admission of [
    {},
    { mux: true },
    { ...ADMISSION, listenOnly: true },
  ]) {
    const f = await connected({}, admission);
    expect(JSON.parse(f.frames[0] ?? '')).toEqual(ordinary);
    expect(f.client.liveRequest).toBeUndefined();
    f.client.close();
  }
  for (const requestNames of [
    undefined,
    [],
    [''],
    [NAME, NAME],
    ['x'.repeat(65)],
  ]) {
    const f = await connected({ requestNames });
    expect(JSON.parse(f.frames[0] ?? '')).toEqual(mux);
    expect(f.client.liveRequest).toBeUndefined();
    f.client.close();
  }
  const f = await connected();
  expect(JSON.parse(f.frames[0] ?? '')).toEqual({
    ...mux,
    requestNames: [NAME],
  });
  expect(await f.store.get('conn|c')).toEqual({ grants: null, ...ADMISSION });
  expect(await f.client.liveRequest?.send(NAME, { value: 3 })).toEqual({
    kind: 'ok',
    status: 201,
    results: { identity: IDENTITY, batch: { [NAME]: { value: 3 } } },
  });
  f.client.close();
});

test('a named mutation uses the same rebind barrier and rate window as sync', async () => {
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let calls = 0;
  const f = await connected({
    authRebind: async () => {
      started.resolve();
      await gate.promise;
      return { kind: 'ok' };
    },
    syncMutate: async () => {
      calls++;
      return { kind: 'ok', status: 200, results: calls };
    },
  });
  const port = f.client.liveRequest;
  if (!port) throw new Error('missing request grant');
  expect(f.client.mux?.rebindAuth('fixture')).toBe(true);
  const first = port.send(NAME, {});
  await started.promise;
  for (let i = 0; i < 32; i++) await Promise.resolve();
  expect(calls).toBe(0);
  gate.resolve();
  expect(await first).toEqual({ kind: 'ok', status: 200, results: 1 });
  for (let i = 1; i < 30; i++) {
    await f.client.mux?.syncRequest({ op: 'sync.m', batch: {} });
  }
  expect(await port.send(NAME, {})).toEqual({ kind: 'http', reason: 'busy' });
  expect(calls).toBe(30);
  f.clock.advance(10_000);
  expect(await port.send(NAME, {})).toEqual({
    kind: 'ok',
    status: 200,
    results: 31,
  });
  f.client.close();
});
