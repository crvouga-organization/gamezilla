import { describe, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { createOfflineHttp } from '@product/app-root-client/offline-network-http';
import {
  createOfflinePubSub,
  createOfflineRoomTransport,
} from '@product/app-root-client/offline-network-realtime';
import { silentOfflineLogger } from './offline-test-logger';

const KEY = asKeyword('app.prefs/work-offline');
const VALUE = asKeyword('app.prefs/value');

describe('voluntary offline network boundary', () => {
  test('starts fail-closed, then opens when no offline preference is stored', async () => {
    const controller = createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    );
    expect(controller.isOffline()).toBe(true);

    await controller.ready();

    expect(controller.isOffline()).toBe(false);
  });

  test('restores the persisted offline choice on reopen', async () => {
    const kv = new KvImplInMemory();
    await kv.put(KEY, { [VALUE]: true });

    const controller = createOfflineNetworkController(kv, silentOfflineLogger);
    await controller.ready();

    expect(controller.isOffline()).toBe(true);
  });

  test('a choice made during hydration wins and is persisted', async () => {
    const kv = new KvImplInMemory();
    const controller = createOfflineNetworkController(kv, silentOfflineLogger);

    controller.setOffline(false);
    controller.setOffline(true);
    await controller.ready();
    await controller.persisted();

    expect(controller.isOffline()).toBe(true);
    expect(await kv.get(KEY)).toEqual({ [VALUE]: true });
  });
});

describe('offline HTTP requests', () => {
  test('switching offline aborts an in-flight request and blocks new requests', async () => {
    const kv = new KvImplInMemory();
    const controller = createOfflineNetworkController(kv, silentOfflineLogger);
    await controller.ready();
    let signal: AbortSignal | undefined;
    let calls = 0;
    const http = createOfflineHttp(controller, async (_input, init) => {
      calls += 1;
      signal = init?.signal ?? undefined;
      return await new Promise<Response>(() => undefined);
    });

    void http('https://example.test/one');
    await Promise.resolve();
    controller.setOffline(true);

    expect(signal?.aborted).toBe(true);
    await expect(http('https://example.test/two')).rejects.toMatchObject({
      name: 'HttpNetworkError',
    });
    expect(calls).toBe(1);
  });

  // regression: offline-http-response-body
  test('switching offline aborts a response whose headers have arrived but body is streaming', async () => {
    const controller = createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    );
    await controller.ready();
    let signal: AbortSignal | undefined;
    let cancelled = false;
    const http = createOfflineHttp(controller, async (_input, init) => {
      signal = init?.signal ?? undefined;
      return new Response(
        new ReadableStream({
          cancel() {
            cancelled = true;
          },
        })
      );
    });
    const response = await http('https://example.test/stream');
    const body = response.text();

    controller.setOffline(true);

    expect(signal?.aborted).toBe(true);
    await expect(body).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancelled).toBe(true);
  });
});

describe('offline HTTP responses', () => {
  test('gated responses retain their body and HTTP metadata', async () => {
    const controller = createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    );
    await controller.ready();
    const http = createOfflineHttp(
      controller,
      async () =>
        new Response('hello', {
          status: 201,
          statusText: 'Created',
          headers: { 'x-result': 'ready' },
        })
    );
    const response = await http('https://example.test/result');
    expect(response.status).toBe(201);
    expect(response.statusText).toBe('Created');
    expect(response.headers.get('x-result')).toBe('ready');
    expect(await response.clone().text()).toBe('hello');
    expect(await response.text()).toBe('hello');
  });
});

describe('offline live requests', () => {
  test('a live request follows the open subscription without opening a socket', async () => {
    const controller = createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    );
    await controller.ready();
    let opens = 0;
    const push = createOfflinePubSub(controller, () => {
      opens++;
      const id = opens;
      return {
        liveRequest: {
          supports: (name) => name === 'echo',
          send: async () => ({ kind: 'ok', status: 200, results: id }),
        },
        publish: async () => undefined,
        subscribe: () => () => undefined,
        status: () => 'connected',
        onStatus: () => () => undefined,
        close: () => undefined,
      };
    });
    expect(push.liveRequest).toBeUndefined();
    expect(opens).toBe(0);
    const leave = push.subscribe('user:a', () => undefined);
    const first = push.liveRequest;
    expect(first?.supports('echo')).toBe(true);
    controller.setOffline(true);
    expect(push.liveRequest).toBeUndefined();
    expect(opens).toBe(1);
    controller.setOffline(false);
    expect(push.liveRequest).not.toBe(first);
    expect(await push.liveRequest?.send('echo', {})).toMatchObject({
      results: 2,
    });
    leave();
    push.close();
    expect(push.liveRequest).toBeUndefined();
    expect(opens).toBe(2);
  });
});

describe('offline push subscriptions', () => {
  test('switching offline closes push and restores subscriptions on a fresh port', async () => {
    const controller = createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    );
    await controller.ready();
    const opened: { closed: boolean; subscriptions: number }[] = [];
    const open = (): PubSub => {
      const state = { closed: false, subscriptions: 0 };
      opened.push(state);
      return {
        publish: async () => undefined,
        subscribe: () => {
          state.subscriptions += 1;
          return () => undefined;
        },
        status: () => (state.closed ? 'down' : 'connected'),
        onStatus: () => () => undefined,
        close: () => {
          state.closed = true;
        },
      };
    };
    const push = createOfflinePubSub(controller, open);

    push.subscribe('account:one', () => undefined);
    expect(opened).toEqual([{ closed: false, subscriptions: 1 }]);
    controller.setOffline(true);
    expect(opened[0]?.closed).toBe(true);
    controller.setOffline(false);
    expect(opened).toEqual([
      { closed: true, subscriptions: 1 },
      { closed: false, subscriptions: 1 },
    ]);
  });
});

describe('offline room transports', () => {
  test('switching offline destroys a room transport before it can send', async () => {
    const controller = createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    );
    await controller.ready();
    let destroys = 0;
    let sends = 0;
    const open = (): ClientTransport => ({
      isConnected: true,
      connect: () => undefined,
      sendJson: () => {
        sends += 1;
      },
      subscribe: () => () => undefined,
      onHandlers: () => () => undefined,
      destroy: () => {
        destroys += 1;
      },
    });
    const room = createOfflineRoomTransport(controller, open);
    await room.connect();

    controller.setOffline(true);

    expect(destroys).toBe(1);
    expect(() => room.sendJson({ move: 'e4' })).toThrow();
    expect(sends).toBe(0);
  });

  // regression: offline-room-reconnect-leak
  test('switching offline destroys a disconnected room whose adapter is waiting to reconnect', async () => {
    const controller = createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    );
    await controller.ready();
    const adapters: ClientTransportHandlers[] = [];
    let destroys = 0;
    const room = createOfflineRoomTransport(controller, () => ({
      isConnected: false,
      connect: () => undefined,
      sendJson: () => undefined,
      subscribe: () => () => undefined,
      onHandlers: (next) => {
        adapters.push(next);
        return () => undefined;
      },
      destroy: () => {
        destroys += 1;
      },
    }));
    await room.connect();
    adapters[0]?.onClose?.();

    controller.setOffline(true);

    expect(destroys).toBe(1);
  });
});
