import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { RoomClient } from '@platform/room-client/room-client';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { roomActorEntry } from '../src/room-actor';
import { createReadmission } from '../src/room-readmission';
import {
  countingModule,
  countKey,
  createTransportDouble,
  stubModule,
  TICK_EVENT,
} from './room-sync-fixture';

const SYNC_RETRY_MS = 5_000;

async function openTestRoom(stateActor?: string) {
  const time = createHarnessClock();
  const double = createTransportDouble();
  const { committed, queue } = keyValueRoomClientKeywords('space-1');
  let nextId = 0;
  const room = await RoomClient.open({
    topic: 'space:space-1',
    module: stateActor ? countingModule() : stubModule(),
    ...(stateActor ? { stateActor } : {}),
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

const welcomeFrame = {
  v: WIRE_VERSION,
  kind: ROOM_WIRE_KIND.welcome,
  fromSeq: 0,
  lastSeq: 1,
  entries: [{ seq: 1, event: TICK_EVENT }],
};

test('a gap inside a welcome requests a fresh history before publishing any entries', async () => {
  const { room, deliver, sent } = await openTestRoom();
  try {
    deliver({
      ...welcomeFrame,
      lastSeq: 3,
      entries: [...welcomeFrame.entries, { seq: 3, event: TICK_EVENT }],
    });
    expect(room.history.read()).toHaveLength(0);
    expect(room.status.read().isSynced).toBe(false);
    expect(sent).toHaveLength(2);
    expect(sent.at(-1)).toMatchObject({ kind: 'sync', fromSeq: 0 });
    deliver(welcomeFrame);
    expect(room.status.read().isSynced).toBe(true);
    expect(room.history.read()).toHaveLength(1);
  } finally {
    room.close();
  }
});

function installRoomWorker(stall = false) {
  const workerEntry = roomActorEntry('test-room', countingModule());
  return installActorHost((name) => {
    expect(name).toBe('test-room');
    const [caller, worker] = localPorts();
    if (!stall) workerEntry(worker);
    return caller;
  });
}

test('room actor orders signals after committed state, reconciles a raced command and resumes from the rejoin cursor', async () => {
  const uninstall = installRoomWorker();
  const rig = await openTestRoom('test-room');
  const { room, deliver } = rig;
  try {
    const observed: unknown[] = [];
    room.live.watch(() => observed.push(room.confirmed.read()[countKey]));
    deliver(welcomeFrame);
    const receipt = room.command(TICK_EVENT);
    expect(room.status.read().isSynced).toBe(false);
    await room.whenReady();
    if (receipt.id === null) throw new Error('expected queued command');
    expect(room.diagnostics.pendingIds()).toEqual([receipt.id]);
    expect(room.state.read()[countKey]).toBe(2);
    expect(room.confirmed.read()[countKey]).toBe(1);
    expect(rig.sent.at(-1)).toMatchObject({ kind: 'command', id: receipt.id });
    deliver({
      v: 1,
      kind: 'committed',
      entries: [{ seq: 2, event: TICK_EVENT }],
      commandId: receipt.id,
    });
    deliver({ v: 1, kind: 'signal', payload: TICK_EVENT });
    expect(await receipt.wait()).toMatchObject({
      kind: 'committed',
      throughSeq: 2,
    });
    expect(observed).toEqual([2]);
    expect(room.diagnostics.pendingIds()).toEqual([]);
    expect(room.history.read()).toHaveLength(2);
    expect(room.state.read()[countKey]).toBe(2);
    deliver({
      v: 1,
      kind: 'committed',
      entries: [{ seq: 3, event: TICK_EVENT }],
    });
    room.reconnect();
    expect(rig.sent.at(-1)).toMatchObject({ kind: 'sync', fromSeq: 2 });
    deliver({
      ...welcomeFrame,
      fromSeq: 2,
      lastSeq: 3,
      entries: [{ seq: 3, event: TICK_EVENT }],
    });
    await room.whenReady();
    expect(room.confirmed.read()[countKey]).toBe(3);
    expect(room.history.read()).toHaveLength(3);
  } finally {
    room.close();
    uninstall();
  }
});

test('a stalled room worker drains queued frames locally once and retries an interior sequence gap', async () => {
  const uninstall = installRoomWorker(true);
  const rig = await openTestRoom('test-room');
  const { room, deliver } = rig;
  try {
    deliver(welcomeFrame);
    deliver({
      v: 1,
      kind: 'committed',
      entries: [{ seq: 2, event: TICK_EVENT }],
    });
    rig.clock.advance(1000);
    expect(room.history.read()).toHaveLength(2);
    deliver({
      v: 1,
      kind: 'committed',
      entries: [
        { seq: 3, event: TICK_EVENT },
        { seq: 5, event: TICK_EVENT },
      ],
    });
    expect(room.history.read()).toHaveLength(2);
    expect(room.status.read().isSynced).toBe(false);
    expect(rig.sent.at(-1)).toMatchObject({ kind: 'sync', fromSeq: 2 });
    rig.clock.advance(SYNC_RETRY_MS);
    expect(rig.sent.slice(-2)).toEqual(
      Array(2).fill({
        v: 1,
        kind: 'sync',
        fromSeq: 2,
        keepsEntries: true,
        entryLimit: 120,
      })
    );
  } finally {
    room.close();
    uninstall();
  }
});

test('an overlapping ack and a rejection settle only their commands before cache invalidation', async () => {
  const uninstall = installRoomWorker();
  const { room, deliver, sent } = await openTestRoom('test-room');
  try {
    deliver(welcomeFrame);
    await room.whenReady();
    const first = room.command(TICK_EVENT);
    const second = room.command(TICK_EVENT);
    const last = room.command(TICK_EVENT);
    deliver({
      v: 1,
      kind: 'committed',
      commandId: first.id,
      entries: [...welcomeFrame.entries, { seq: 2, event: TICK_EVENT }],
    });
    deliver({
      v: 1,
      kind: 'rejected',
      commandId: second.id,
      error: { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' },
    });
    expect(await first.wait()).toMatchObject({
      kind: 'committed',
      throughSeq: 2,
    });
    expect(await second.wait()).toMatchObject({
      kind: 'refused',
      source: 'server',
    });
    expect(room.history.read().map((entry) => entry.seq)).toEqual([1, 2]);
    expect(room.confirmed.read()[countKey]).toBe(2);
    expect(room.state.read()[countKey]).toBe(3);
    deliver({
      v: 1,
      kind: 'committed',
      entries: [{ seq: 3, event: RoomCacheInvalidated({}) }],
    });
    expect(await last.wait()).toEqual({
      kind: 'unknown',
      reason: 'invalidated',
    });
    expect(room.history.read()).toEqual([]);
    expect(room.diagnostics.pendingIds()).toEqual([]);
    expect(sent.at(-1)).toMatchObject({ kind: 'sync', fromSeq: 0 });
  } finally {
    room.close();
    uninstall();
  }
});

test('room worker overflow drains in order across ticks, preserving arrivals and releasing recovery on close', async () => {
  const uninstall = installRoomWorker(true);
  const rig = await openTestRoom('test-room');
  const { room, deliver, clock } = rig;
  function commit(seq: number) {
    deliver({ v: 1, kind: 'committed', entries: [{ seq, event: TICK_EVENT }] });
  }
  try {
    deliver(welcomeFrame);
    for (let seq = 2; seq <= 257; seq++) commit(seq);
    expect(room.history.read()).toHaveLength(16);
    commit(258);
    expect(room.history.read()).toHaveLength(16);
    clock.advance(1);
    expect(room.history.read()).toHaveLength(32);
    for (let tick = 0; tick < 16; tick++) clock.advance(1);
    expect(room.history.read()).toHaveLength(258);
    expect(room.confirmed.read()[countKey]).toBe(258);
    commit(259);
    expect(room.history.read()).toHaveLength(259);
  } finally {
    room.close();
    uninstall();
  }
});

test('closing during a stalled room recovery cancels the remaining buffered frames', async () => {
  const uninstall = installRoomWorker(true);
  const { room, deliver, clock } = await openTestRoom('test-room');
  try {
    deliver(welcomeFrame);
    for (let seq = 2; seq <= 96; seq++)
      deliver({
        v: 1,
        kind: 'committed',
        entries: [{ seq, event: TICK_EVENT }],
      });
    clock.advance(1000);
    expect(room.history.read()).toHaveLength(16);
    room.close();
    clock.advance(1000);
    expect(room.history.read()).toHaveLength(16);
  } finally {
    room.close();
    uninstall();
  }
});

test('repeated stalled syncs back off exponentially across reconnect opens and stop at the attempt cap', async () => {
  const rig = await openTestRoom();
  try {
    expect(rig.sent).toHaveLength(1);
    rig.clock.advance(5_000);
    expect(rig.sent).toHaveLength(2);
    expect(rig.reconnects()).toBe(0);

    rig.clock.advance(5_000);
    expect(rig.reconnects()).toBe(1);

    const delays = [10_000, 20_000, 40_000, 60_000, 60_000, 60_000];
    for (const [index, delay] of delays.entries()) {
      rig.clock.advance(delay - 1);
      expect(rig.reconnects()).toBe(index + 1);
      rig.clock.advance(1);
      expect(rig.reconnects()).toBe(index + 2);
    }

    rig.clock.advance(300_000);
    expect(rig.reconnects()).toBe(delays.length + 1);
  } finally {
    rig.room.close();
  }
});

// regression: fresh-room-connection-inherits-the-long-wait
test('a connection that dropped by itself comes back with the first short wait, not the last long one', async () => {
  const rig = await openTestRoom();
  const wait = (...delays: readonly number[]) => {
    for (const delay of delays) rig.clock.advance(delay);
  };
  try {
    wait(5_000, 5_000, 10_000, 20_000);
    expect(rig.reconnects()).toBe(3);

    rig.dropAndReturn();
    wait(5_000);
    expect(rig.reconnects()).toBe(3);
    wait(5_000);
    expect(rig.reconnects()).toBe(4);
    wait(10_000 - 1);
    expect(rig.reconnects()).toBe(4);
    wait(1);
    expect(rig.reconnects()).toBe(5);

    wait(20_000, 40_000, 60_000, 60_000, 60_000, 300_000);
    const givenUp = rig.reconnects();
    rig.dropAndReturn();
    wait(5_000, 5_000);
    expect(rig.reconnects()).toBe(givenUp + 1);
  } finally {
    rig.room.close();
  }
});

test('readmission enforces cooldown after admitted, backs off with jitter, caps attempts, and resets after quiet window', () => {
  const { clock } = createHarnessClock({ startMs: 1_000 });
  let asks = 0;
  const readmission = createReadmission({
    clock,
    reconnect: () => {
      asks += 1;
    },
    random: () => 0,
  });

  expect(readmission.ask()).toBe(true);
  expect(asks).toBe(1);
  readmission.admitted();
  expect(readmission.ask()).toBe(false);
  expect(asks).toBe(1);

  const delays = [5_000, 5_000, 10_000, 20_000, 30_000, 30_000, 30_000];
  for (const [index, delay] of delays.entries()) {
    clock.advance(delay - 1);
    expect(readmission.ask()).toBe(false);
    clock.advance(1);
    expect(readmission.ask()).toBe(true);
    expect(asks).toBe(index + 2);
    readmission.admitted();
  }

  clock.advance(30_000);
  expect(readmission.ask()).toBe(false);
  expect(asks).toBe(8);

  clock.advance(60_000);
  expect(readmission.ask()).toBe(true);
  expect(asks).toBe(9);
});
