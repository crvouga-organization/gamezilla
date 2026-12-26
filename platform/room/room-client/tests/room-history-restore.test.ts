import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { RoomClient } from '@platform/room-client/room-client';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import { RoomEventWithheld } from '@platform/room-shared/private-events';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { roomActorEntry } from '../src/room-actor';
import replayEntry from '../src/room-replay.actor';
import {
  countingModule,
  countKey,
  createTransportDouble,
  stubModule,
  TICK_EVENT,
} from './room-sync-fixture';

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
    if (name === 'test-room') roomActorEntry(name, countingModule())(worker);
    else replayEntry(worker);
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

test.each([true, false])(
  'saved history uses the live reducer and keeps the first network sync separate (worker failure %s)',
  async (fail) => {
    const time = createHarnessClock();
    const double = createTransportDouble();
    const { storage, names, uninstall } = await prepareStoredRoom(fail);
    let reductions = 0;
    const module = countingModule();
    try {
      const room = await RoomClient.open({
        topic: 'space:space-1',
        stateActor: 'test-room',
        module: {
          ...module,
          reduce: (state, event) => {
            reductions++;
            return module.reduce(state, event);
          },
        },
        storage,
        transport: double.transport,
        identity: 'alice',
        ...time,
        createId: () => 'next',
      });
      try {
        expect(room.history.read()).toHaveLength(512);
        expect(room.status.read().isSynced).toBe(false);
        expect(room.confirmed.read()[countKey]).toBe(511);
        expect(room.state.read()[countKey]).toBe(512);
        expect(room.diagnostics.pendingIds()).toEqual(['q']);
        expect(reductions).toBe(fail ? 512 : 1);
        const applied = Promise.withResolvers<void>();
        const stop = room.confirmed.watch(() => {
          if (room.confirmed.read()[countKey] === 512) applied.resolve();
        });
        acceptRestoredCommand(double);
        await room.whenReady();
        await applied.promise;
        stop();
        expect(room.confirmed.read()[countKey]).toBe(512);
        expect(room.history.read()).toHaveLength(513);
        expect(room.diagnostics.pendingIds()).toEqual([]);
        if (!fail) expect(names).toEqual(['test-room']);
      } finally {
        room.close();
      }
    } finally {
      uninstall();
    }
  }
);
