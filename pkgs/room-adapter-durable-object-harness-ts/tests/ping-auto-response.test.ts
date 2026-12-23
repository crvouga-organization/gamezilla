import { expect, test } from 'bun:test';
import { installPingAutoResponse } from '@pkgs/room-adapter-durable-object-server-ts/ping-auto-response';
import type { DurableObjectInstanceState } from '@pkgs/room-adapter-durable-object-shared-ts/types';
import {
  PING_FRAME_TEXT,
  PONG_FRAME_TEXT,
} from '@pkgs/room-root-shared-ts/wire';

class FakePair {
  constructor(
    readonly request: string,
    readonly response: string
  ) {}
}

test('installPingAutoResponse registers the exact room wire ping and pong frames', () => {
  const registered: { request: string; response: string }[] = [];
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'WebSocketRequestResponsePair'
  );
  Object.defineProperty(globalThis, 'WebSocketRequestResponsePair', {
    value: FakePair,
    configurable: true,
    writable: true,
  });
  try {
    const state: DurableObjectInstanceState = {
      acceptWebSocket: () => undefined,
      getWebSockets: () => [],
      storage: {
        get: () => Promise.resolve(undefined),
        put: () => Promise.resolve(),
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
      waitUntil: () => undefined,
      setWebSocketAutoResponse: (pair) => {
        if (pair instanceof FakePair) {
          registered.push({ request: pair.request, response: pair.response });
        }
      },
    };
    installPingAutoResponse(state);
  } finally {
    if (originalDescriptor === undefined) {
      Reflect.deleteProperty(globalThis, 'WebSocketRequestResponsePair');
    } else {
      Object.defineProperty(
        globalThis,
        'WebSocketRequestResponsePair',
        originalDescriptor
      );
    }
  }
  expect(registered).toEqual([
    { request: PING_FRAME_TEXT, response: PONG_FRAME_TEXT },
  ]);
});
