import { expect, test } from 'bun:test';
import { needsTurnGameRulesForService } from '@libs/room-app-server-ts/create-room-server-durable-object';
import {
  createLazyRoomServerDurableObject,
  type DurableObjectClass,
  type DurableObjectInstance,
  type DurableObjectInstanceState,
} from '@libs/room-app-server-ts/lazy-room-server-durable-object';
import {
  ApplySpaceMembership,
  ApplySpaceRestrictions,
  ObserveSpacePresence,
} from '@libs/spaces-shared-ts/space-service-command';

function fakeState(
  socketsByTag: Readonly<Record<string, readonly WebSocket[]>> = {}
): DurableObjectInstanceState {
  return {
    acceptWebSocket: () => {},
    getWebSockets: (tag) =>
      tag === undefined
        ? Object.values(socketsByTag).flat()
        : [...(socketsByTag[tag] ?? [])],
    storage: {
      get: () => Promise.resolve(undefined),
      put: async () => {
        return Promise.resolve();
      },
      delete: () => Promise.resolve(false),
      list: () => Promise.resolve(new Map()),
      transaction: (body) =>
        body({
          get: () => Promise.resolve(undefined),
          put: () => Promise.resolve(),
          delete: () => Promise.resolve(false),
          list: () => Promise.resolve(new Map()),
        }),
    },
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: () => {},
  };
}

function makeFakeRoomClass(
  calls: string[],
  fetchBody: string
): DurableObjectClass<Record<string, never>> {
  return class FakeRoom implements DurableObjectInstance {
    fetch(request: Request): Promise<Response> {
      return new Promise<Response>((resolve) => {
        calls.push(`fetch:${new URL(request.url).pathname}`);
        resolve(new Response(fetchBody));
      });
    }
    alarm(): Promise<void> {
      return new Promise<void>((resolve) => {
        calls.push('alarm');

        resolve();
      });
    }
    webSocketMessage(
      _ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      return new Promise<void>((resolve) => {
        calls.push(
          `message:${typeof message === 'string' ? message : `[${message.byteLength} bytes]`}`
        );

        resolve();
      });
    }
    webSocketError(_ws: WebSocket, error: unknown): Promise<void> {
      return new Promise<void>((resolve) => {
        calls.push(`error:${String(error)}`);

        resolve();
      });
    }
    webSocketClose(_ws: WebSocket, code: number, reason: string): void {
      calls.push(`close:${String(code)}:${reason}`);
    }
  };
}

function fakeSocket(): WebSocket {
  return {
    accept: () => undefined,
    binaryType: 'blob',
    bufferedAmount: 0,
    extensions: '',
    onclose: null,
    onerror: null,
    onmessage: null,
    onopen: null,
    protocol: '',
    readyState: 1,
    url: '',
    CONNECTING: 0,
    OPEN: 1,
    CLOSING: 2,
    CLOSED: 3,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
    close: () => undefined,
    send: () => undefined,
  };
}

test('lazy RoomServer loads its implementation once on first room call and delegates every lifecycle hook', async () => {
  let loads = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(() => {
    loads += 1;
    return Promise.resolve(makeFakeRoomClass(calls, 'ok'));
  });

  expect(loads).toBe(0);
  const room = new LazyRoom(fakeState(), {});
  expect(loads).toBe(0);

  const socket = fakeSocket();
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
  const LazyRoom = createLazyRoomServerDurableObject(() => {
    attempts += 1;
    if (attempts === 1) return Promise.reject(new Error('transient'));
    return Promise.resolve(makeFakeRoomClass(calls, 'recovered'));
  });

  const room = new LazyRoom(fakeState(), {});
  await expect(
    room.fetch(new Request('https://room.internal/'))
  ).rejects.toThrow('transient');
  const recovered = await room.fetch(new Request('https://room.internal/'));
  expect(await recovered.text()).toBe('recovered');
  expect(attempts).toBe(2);
});

function serviceRequest(
  moduleName: string,
  topic: string,
  body: Record<string, unknown>
): Request {
  return new Request(
    `https://room-service/room-service?module=${encodeURIComponent(moduleName)}&topic=${encodeURIComponent(topic)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

test('cold lazy RoomServer answers authority and disconnect without loading room runtime when no sockets are attached', async () => {
  let loads = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(() => {
    loads += 1;
    return Promise.resolve(makeFakeRoomClass(calls, 'loaded'));
  });

  const room = new LazyRoom(fakeState(), {});

  const authority = await room.fetch(
    serviceRequest('space', 'space:abandoned', { operation: 'authority' })
  );
  expect(authority.status).toBe(200);
  expect(await authority.json()).toEqual({ authority: false });

  const disconnectOne = await room.fetch(
    serviceRequest('space', 'space:abandoned', {
      operation: 'disconnect',
      identity: 'alice',
    })
  );
  expect(disconnectOne.status).toBe(204);

  const disconnectAll = await room.fetch(
    serviceRequest('space', 'space:abandoned', {
      operation: 'disconnect',
      identity: null,
    })
  );
  expect(disconnectAll.status).toBe(204);
  expect(loads).toBe(0);
  expect(calls).toEqual([]);

  const read = await room.fetch(
    serviceRequest('space', 'space:abandoned', { operation: 'read' })
  );
  expect(await read.text()).toBe('loaded');
  expect(loads).toBe(1);

  const warmAuthority = await room.fetch(
    serviceRequest('space', 'space:abandoned', { operation: 'authority' })
  );
  expect(await warmAuthority.text()).toBe('loaded');
  expect(calls).toEqual(['fetch:/room-service', 'fetch:/room-service']);
});

test('cold lazy RoomServer delegates authority checks when a hibernated socket is attached', async () => {
  let loads = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(() => {
    loads += 1;
    return Promise.resolve(
      makeFakeRoomClass(calls, JSON.stringify({ authority: true }))
    );
  });

  const socket = fakeSocket();
  const room = new LazyRoom(fakeState({ space: [socket] }), {});
  const response = await room.fetch(
    serviceRequest('space', 'space:live', { operation: 'authority' })
  );
  expect(await response.json()).toEqual({ authority: true });
  expect(loads).toBe(1);
  expect(calls).toEqual(['fetch:/room-service']);
});

test('needsTurnGameRulesForService skips eager turn-game lexicon loading for space service and match room commands', () => {
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: ApplySpaceMembership.type,
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: ApplySpaceRestrictions.type,
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: ObserveSpacePresence.type,
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'chess-match',
      operation: 'send',
      commandType: 'chess-match/game-changed',
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'read',
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: 'game-session/play-turn',
    })
  ).toBe(true);
});
