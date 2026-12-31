import { expect, test } from 'bun:test';
import { installPingAutoResponse } from '@platform/room-adapter-durable-object-server/ping-auto-response';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import { PING_FRAME_TEXT, PONG_FRAME_TEXT } from '@platform/room-shared/wire';

class FakePair {
  constructor(
    readonly request: string,
    readonly response: string
  ) {}
}

test('installPingAutoResponse registers the exact room wire ping and pong frames', () => {
  const registered: { request: string; response: string }[] = [];
  const original = Reflect.get(globalThis, 'WebSocketRequestResponsePair');
  Reflect.set(globalThis, 'WebSocketRequestResponsePair', FakePair);
  try {
    const state: DurableObjectInstanceState = {
      acceptWebSocket: () => {},
      getWebSockets: () => [],
      storage: {
        get: async () => undefined,
        put: async () => {},
        delete: async () => false,
        deleteAll: async () => {},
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
      setWebSocketAutoResponse: (pair) => {
        if (pair instanceof FakePair) {
          registered.push({ request: pair.request, response: pair.response });
        }
      },
    };
    installPingAutoResponse(state);
  } finally {
    if (original === undefined) {
      Reflect.deleteProperty(globalThis, 'WebSocketRequestResponsePair');
    } else {
      Reflect.set(globalThis, 'WebSocketRequestResponsePair', original);
    }
  }
  expect(registered).toEqual([
    { request: PING_FRAME_TEXT, response: PONG_FRAME_TEXT },
  ]);
});
