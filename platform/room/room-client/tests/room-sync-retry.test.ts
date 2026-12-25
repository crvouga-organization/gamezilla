import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { RoomClient } from '@platform/room-client/room-client';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import { RoomEventWithheld } from '@platform/room-shared/private-events';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import {
  assertRoomModuleName,
  ROOM_ERROR_TYPE,
  type RoomCommandPayload,
  type RoomEvent,
  type RoomModule,
  type RoomState,
} from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import replayEntry from '../src/room-replay.actor';

const SYNC_RETRY_MS = 5_000;
const TICK_EVENT = { type: asKeyword('test/tick'), payload: null };

function stubModule(): RoomModule<
  RoomState,
  RoomCommandPayload,
  RoomEvent,
  string
> {
  return {
    name: assertRoomModuleName('space'),
    initial: () => ({}),
    decide: () => ({ ok: true, events: [] }),
    reduce: (state) => state,
    hash: () => 'stub',
    effects: { recover: () => [], handlers: [] },
    connections: {},
  };
}

function createTransportDouble() {
  const readers = new Set<(frame: unknown) => void>();
  const handlers = new Set<ClientTransportHandlers>();
  const sent: unknown[] = [];
  let connected = false;
  let reconnects = 0;

  const open = (): void => {
    connected = true;
    for (const h of handlers) h.onOpen?.();
  };

  const close = (): void => {
    connected = false;
    for (const h of handlers) h.onClose?.();
  };

  const transport: ClientTransport = {
    get isConnected() {
      return connected;
    },
    connect: () => {
      open();
    },
    sendJson: (payload) => {
      sent.push(payload);
    },
    subscribe: (reader) => {
      readers.add(reader);
      return () => readers.delete(reader);
    },
    onHandlers: (h) => {
      handlers.add(h);
      return () => handlers.delete(h);
    },
    reconnect: () => {
      reconnects += 1;
      close();
      open();
    },
    destroy: () => {
      connected = false;
      readers.clear();
      handlers.clear();
    },
  };

  return {
    transport,
    sent,
    reconnects: () => reconnects,
    deliver: (frame: unknown) => {
      for (const read of readers) read(frame);
    },
  };
}

async function openTestRoom() {
  const time = createHarnessClock();
  const double = createTransportDouble();
  const { committed, queue } = keyValueRoomClientKeywords('space-1');
  let nextId = 0;
  const room = await RoomClient.open({
    topic: 'space:space-1',
    module: stubModule(),
    storage: new KeyValueClientRoomStorage(
      new KvImplInMemory(),
      committed,
      queue
    ),
    transport: double.transport,
    identity: 'alice',
    ...time,
    createId: () => `id-${String(++nextId)}`,
    onError: () => {},
  });
  return { ...time, ...double, room };
}

test('retries sync and reconnects when an open socket never receives welcome', async () => {
  const rig = await openTestRoom();
  try {
    expect(rig.sent).toHaveLength(1);
    expect(rig.room.status.read().isSynced).toBe(false);

    rig.clock.advance(SYNC_RETRY_MS);
    expect(rig.sent).toHaveLength(2);
    expect(rig.reconnects()).toBe(0);

    rig.clock.advance(SYNC_RETRY_MS);
    expect(rig.reconnects()).toBe(1);
    expect(rig.sent).toHaveLength(3);

    rig.deliver({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.welcome,
      fromSeq: 0,
      lastSeq: 0,
      entries: [],
    });
    expect(rig.room.status.read().isSynced).toBe(true);
    expect(rig.room.status.read().hasSyncedState).toBe(true);
    expect(rig.clock.pendingOneShotCount()).toBe(0);
  } finally {
    rig.room.close();
  }
});

test('recovers when the server rejects __welcome__ instead of staying unsynced', async () => {
  const rig = await openTestRoom();
  try {
    expect(rig.sent).toHaveLength(1);
    rig.deliver({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.rejected,
      commandId: '__welcome__',
      error: { type: ROOM_ERROR_TYPE.internal, reason: 'transient' },
    });
    expect(rig.room.status.read().isSynced).toBe(false);

    rig.clock.advance(SYNC_RETRY_MS);
    expect(rig.sent).toHaveLength(2);
    rig.deliver({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.welcome,
      fromSeq: 0,
      lastSeq: 0,
      entries: [],
    });
    expect(rig.room.status.read().isSynced).toBe(true);
    expect(rig.clock.pendingOneShotCount()).toBe(0);
  } finally {
    rig.room.close();
  }
});

test('resets sync retries across partial welcome progress and clears timers on close', async () => {
  const rig = await openTestRoom();
  try {
    rig.clock.advance(SYNC_RETRY_MS);
    expect(rig.sent).toHaveLength(2);
    expect(rig.reconnects()).toBe(0);

    rig.deliver({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.welcome,
      fromSeq: 0,
      lastSeq: 2,
      entries: [{ seq: 1, event: TICK_EVENT }],
    });
    expect(rig.sent).toHaveLength(3);
    expect(rig.room.status.read().isSynced).toBe(false);

    rig.clock.advance(SYNC_RETRY_MS);
    expect(rig.reconnects()).toBe(0);
    expect(rig.sent).toHaveLength(4);
  } finally {
    rig.room.close();
  }
  expect(rig.clock.pendingOneShotCount()).toBe(0);
});

async function prepareStoredRoom(fail: boolean) {
  const { committed, queue } = keyValueRoomClientKeywords('space-1');
  const storage = new KeyValueClientRoomStorage(
    new KvImplInMemory(),
    committed,
    queue
  );
  await storage.appendCommitted(
    Array.from({ length: 512 }, (_, i) => ({
      seq: i + 1,
      event: i === 10 ? RoomEventWithheld({}) : TICK_EVENT,
    }))
  );
  await storage.saveQueued([{ id: 'q', ts: 1, payload: TICK_EVENT }]);
  const names: string[] = [];
  const uninstall = installActorHost((name) => {
    names.push(name);
    if (fail) throw new Error('worker unavailable');
    const [client, worker] = localPorts();
    replayEntry(worker);
    return client;
  });
  return { storage, names, uninstall };
}

function acceptRestoredCommand(
  double: ReturnType<typeof createTransportDouble>
): void {
  double.deliver({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.welcome,
    fromSeq: 512,
    lastSeq: 512,
    entries: [],
  });
  double.deliver({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.committed,
    commandId: 'q',
    entries: [{ seq: 513, event: TICK_EVENT }],
  });
}

test.each([true, false])(
  'restored room history skips withheld events before applying pending commands (worker failure %s)',
  async (fail) => {
    const time = createHarnessClock();
    const double = createTransportDouble();
    const { storage, names, uninstall } = await prepareStoredRoom(fail);
    try {
      let reductions = 0;
      const room = await RoomClient.open({
        topic: 'space:space-1',
        module: {
          ...stubModule(),
          decide: () => ({ ok: true, events: [TICK_EVENT] }),
          reduce: (state) => {
            reductions++;
            return state;
          },
        },
        storage,
        transport: double.transport,
        identity: 'alice',
        ...time,
        createId: () => 'next',
      });
      try {
        expect(names).toEqual(['room-replay']);
        expect(reductions).toBe(512);
        expect(room.history.read()).toHaveLength(512);
        acceptRestoredCommand(double);
        expect(room.history.read()).toHaveLength(513);
        expect(reductions).toBe(514);
        expect(room.diagnostics.pendingIds()).toEqual([]);
        room.command(TICK_EVENT);
        expect(reductions).toBe(515);
        const [commandId] = room.diagnostics.pendingIds();
        expect(commandId).toBeDefined();
        double.deliver({
          v: WIRE_VERSION,
          kind: ROOM_WIRE_KIND.rejected,
          commandId,
          error: { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' },
        });
        expect(room.diagnostics.pendingIds()).toEqual([]);
        expect(room.history.read()).toHaveLength(513);
        expect(names).toEqual(['room-replay']);
      } finally {
        room.close();
      }
    } finally {
      uninstall();
    }
  }
);
