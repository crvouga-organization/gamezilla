import { expect, test } from 'bun:test';
import {
  createLazyRoomServerDurableObject,
  type DurableObjectClass,
  type DurableObjectInstance,
  type DurableObjectInstanceState,
} from '@libs/room-app-server-ts/lazy-room-server-durable-object';

function fakeState(): DurableObjectInstanceState {
  return {
    acceptWebSocket: () => {},
    getWebSockets: () => [],
    storage: {
      get: async () => undefined,
      put: async () => {},
      delete: async () => false,
      list: async () => new Map(),
      transaction: async (body) =>
        body({
          get: async () => undefined,
          put: async () => {},
          delete: async () => false,
          list: async () => new Map(),
        }),
    },
    blockConcurrencyWhile: async (fn) => fn(),
    waitUntil: () => {},
  };
}

function makeFakeRoomClass(
  calls: string[],
  fetchBody: string
): DurableObjectClass<Record<string, never>> {
  return class FakeRoom implements DurableObjectInstance {
    async fetch(request: Request): Promise<Response> {
      calls.push(`fetch:${new URL(request.url).pathname}`);
      return new Response(fetchBody);
    }
    async alarm(): Promise<void> {
      calls.push('alarm');
    }
    async webSocketMessage(
      _ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      calls.push(`message:${String(message)}`);
    }
    async webSocketError(_ws: WebSocket, error: unknown): Promise<void> {
      calls.push(`error:${String(error)}`);
    }
    webSocketClose(_ws: WebSocket, code: number, reason: string): void {
      calls.push(`close:${String(code)}:${reason}`);
    }
  };
}

test('lazy RoomServer loads its implementation once on first room call and delegates every lifecycle hook', async () => {
  let loads = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(async () => {
    loads += 1;
    return makeFakeRoomClass(calls, 'ok');
  });

  expect(loads).toBe(0);
  const room = new LazyRoom(fakeState(), {});
  expect(loads).toBe(0);

  const socket = Object.create(WebSocket.prototype);
  await room.webSocketClose?.(socket, 1000, 'idle');
  expect(loads).toBe(0);

  const res = await room.fetch(new Request('https://room.internal/room'));
  expect(await res.text()).toBe('ok');
  await room.alarm?.();
  await room.webSocketMessage?.(socket, 'hi');
  await room.webSocketError?.(socket, 'boom');
  await room.webSocketClose?.(socket, 1000, 'done');

  expect(loads).toBe(1);
  expect(calls).toEqual([
    'fetch:/room',
    'alarm',
    'message:hi',
    'error:boom',
    'close:1000:done',
  ]);
});

test('lazy RoomServer retries loading if an earlier load rejected', async () => {
  let attempts = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('transient');
    return makeFakeRoomClass(calls, 'recovered');
  });

  const room = new LazyRoom(fakeState(), {});
  await expect(
    room.fetch(new Request('https://room.internal/'))
  ).rejects.toThrow('transient');
  const recovered = await room.fetch(new Request('https://room.internal/'));
  expect(await recovered.text()).toBe('recovered');
  expect(attempts).toBe(2);
});
