import type { ClientTransport } from '@platform/room-shared/transport';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import type { LocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import { createSoloGatedRoomTransport } from '@product/spaces-client/solo-gated-room-transport';
import { createRoot } from 'solid-js';

export type FakeMutationOptions = {
  readonly failWith?: {
    readonly message: string;
    readonly meta?: Record<string, unknown>;
  };
};

export function fakeMutationClient(options?: FakeMutationOptions): {
  readonly client: MutationClient;
  readonly calls: { readonly name: string; readonly args: unknown }[];
} {
  const calls: { readonly name: string; readonly args: unknown }[] = [];
  const client: MutationClient = {
    query: async () => [],
    drain: async () => undefined,
    mutate: async (mutation, args) => {
      calls.push({ name: mutation.name, args });
      if (options?.failWith !== undefined && mutation.name === 'startSpace') {
        return {
          ok: false,
          mutationId: 'mut-fail',
          failures: [
            {
              rule: 'test',
              code: 'FAILED',
              message: options.failWith.message,
              ...(options.failWith.meta === undefined
                ? {}
                : { meta: options.failWith.meta }),
            },
          ],
        };
      }
      return {
        ok: true,
        mutationId: `mut-${String(calls.length)}`,
        result: undefined,
      };
    },
  };
  return { client, calls };
}

export type SpyTransport = {
  readonly transport: ClientTransport;
  readonly connects: () => number;
  readonly destroys: () => number;
  readonly sends: () => number;
  readonly flushes: () => number;
  readonly probes: () => number;
  readonly releases: () => number;
  readonly reconnects: () => number;
  readonly emit: (raw: unknown) => void;
};

export function spyTransport(): SpyTransport {
  let connects = 0;
  let destroys = 0;
  let sends = 0;
  let flushes = 0;
  let probes = 0;
  let releases = 0;
  let reconnects = 0;
  const listeners = new Set<(raw: unknown) => void>();
  let connected = false;
  return {
    transport: {
      get isConnected() {
        return connected;
      },
      connect: () => {
        connects += 1;
        connected = true;
      },
      sendJson: () => {
        sends += 1;
      },
      sendWaiting: () => {
        flushes += 1;
      },
      subscribe: (handler) => {
        listeners.add(handler);
        return () => listeners.delete(handler);
      },
      onHandlers: () => () => undefined,
      destroy: () => {
        destroys += 1;
        connected = false;
      },
      probeLiveness: () => {
        probes += 1;
      },
      sendWaiting: () => {
        releases += 1;
      },
      reconnect: () => {
        reconnects += 1;
      },
    },
    connects: () => connects,
    destroys: () => destroys,
    sends: () => sends,
    flushes: () => flushes,
    probes: () => probes,
    releases: () => releases,
    reconnects: () => reconnects,
    emit: (raw) => {
      for (const listener of listeners) listener(raw);
    },
  };
}

export function withRoot(run: () => Promise<void>): Promise<void> {
  return createRoot(async (dispose) => {
    try {
      await run();
    } finally {
      dispose();
    }
  });
}

export function countedGated(
  store: LocalSoloSpaces,
  spaceId: string,
  inner: SpyTransport
) {
  let opens = 0;
  const gated = createSoloGatedRoomTransport(
    () => {
      opens += 1;
      return inner.transport;
    },
    store,
    spaceId
  );
  return { gated, opens: () => opens };
}
