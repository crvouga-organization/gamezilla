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
  const original = Reflect.get(globalThis, 'WebSocketRequestResponsePair');
  Reflect.set(globalThis, 'WebSocketRequestResponsePair', FakePair);
  try {
    const state: DurableObjectInstanceState = {
      acceptWebSocket: () => {},
      getWebSockets: () => [],
      storage: {
        get: () => Promise.resolve(undefined),
        put: async () => {
          return Promise.resolve();
        },
        delete: () => Promise.resolve(false),
        list: async () => {
          return new Map();
        },
        transaction: async (body) => {
          return body({
            get: () => Promise.resolve(undefined),
            put: async () => {
              return Promise.resolve();
            },
            delete: () => Promise.resolve(false),
            list: async () => {
              return new Map();
            },
          });
        },
      },
      blockConcurrencyWhile: async (fn) => {
        return fn();
      },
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
