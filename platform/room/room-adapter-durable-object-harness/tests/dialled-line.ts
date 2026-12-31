import { AsyncLocalStorage } from 'node:async_hooks';
import { serialize } from 'node:v8';
import { present } from '@platform/assert-shared/present';
import { fakeHibernatableSocket } from './fake-socket';
import type { Line } from './phone-link';

const MOST_ATTACHED_BYTES = 16_384;

type Globals = { WebSocketPair?: unknown; [name: string]: unknown };

const dialled = new AsyncLocalStorage<WebSocket>();
const dials = new Set<WebSocket>();

export async function whilePairIs<T>(
  server: WebSocket,
  open: () => Promise<T>
): Promise<T> {
  const globals: Globals = globalThis;
  dials.add(server);
  globals.WebSocketPair = function Pair() {
    const answered = present(dialled.getStore(), 'the line that is dialled');
    return [answered, answered];
  };
  try {
    return await dialled.run(server, open);
  } finally {
    dials.delete(server);
    if (dials.size === 0) globals.WebSocketPair = undefined;
  }
}

export function attachable(line: () => Line, hungUp: () => void): WebSocket {
  let attached: unknown = null;
  const socket = fakeHibernatableSocket(null);
  return Object.assign(socket, {
    send: (raw: string) => {
      const { isDeaf, isOpen, phone } = line();
      if (isOpen && !isDeaf) phone.hear(raw);
    },
    close: hungUp,
    serializeAttachment: (value: unknown) => {
      if (serialize(value).byteLength > MOST_ATTACHED_BYTES)
        throw new Error('this note is too long for a connection');
      attached = structuredClone(value);
    },
    deserializeAttachment: () => structuredClone(attached),
  });
}
