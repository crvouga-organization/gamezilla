import { expect, test } from 'bun:test';
import {
  DurableObjectRoomStorage,
  isFlushableRoomStorage,
} from '@pkgs/room-adapter-durable-object-shared-ts/storage';
import {
  eventKey,
  roomDoKeyNs,
} from '@pkgs/room-adapter-durable-object-shared-ts/storage-keys';
import type { RoomStorage } from '@pkgs/room-root-shared-ts/server-core-storage';
import {
  type LogEntry,
  ROOM_ERROR_TYPE,
  type RoomEvent,
} from '@pkgs/room-root-shared-ts/types';
import { MemoryKv } from './memory-kv';

type EventType = RoomEvent['type'];

function isEventType(value: string): value is EventType {
  return /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/.test(value);
}

function makeEventType(value: string): EventType {
  if (!isEventType(value)) throw new Error(`invalid event type: ${value}`);
  return value;
}

const MOVE_APPLIED_TYPE = makeEventType('chess-match/move-applied');
const GAME_CHANGED_TYPE = makeEventType('chess-match/game-changed');
const LIVE_STATE_TYPE = makeEventType('chess-match/live');

function makeMoveApplied(payload: {
  readonly id: string;
  readonly revision: number;
  readonly outcome?: string;
}): RoomEvent {
  return { type: MOVE_APPLIED_TYPE, payload };
}

function makeGameChanged(payload: {
  readonly id: string;
  readonly pgn: string;
}): RoomEvent {
  return { type: GAME_CHANGED_TYPE, payload };
}

function ongoingMove(seq: number, actorId = 'alice'): LogEntry {
  return {
    seq,
    event: makeMoveApplied({ id: 'game-1', revision: seq, outcome: 'ongoing' }),
    actor: { id: actorId, clientId: 'c1' },
  };
}

function terminalMove(seq: number, outcome = 'white'): LogEntry {
  return {
    seq,
    event: makeMoveApplied({ id: 'game-1', revision: seq, outcome }),
    actor: { id: 'alice', clientId: 'c1' },
  };
}

function isOngoing(entries: readonly LogEntry[]): boolean {
  return (
    entries.length > 0 &&
    entries.every(
      (entry) =>
        entry.event.type === MOVE_APPLIED_TYPE &&
        typeof entry.event.payload === 'object' &&
        entry.event.payload !== null &&
        (!('outcome' in entry.event.payload) ||
          entry.event.payload.outcome === 'ongoing' ||
          entry.event.payload.outcome === undefined)
    )
  );
}

test('40 ongoing moves commit with only 2 KV put operations (20x reduction)', async () => {
  const kv = new MemoryKv();
  let dirtyCalls = 0;
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 20,
    shouldDefer: isOngoing,
    onDirty: () => {
      dirtyCalls += 1;
    },
  });
  await storage.getLastSeq('match:1');
  const putsBefore = kv.puts;

  for (let i = 1; i <= 40; i++) {
    await storage.commitCommand('match:1', `move-${String(i)}`, [
      ongoingMove(i),
    ]);
  }

  expect(kv.puts - putsBefore).toBe(2);
  expect(dirtyCalls).toBe(38);
  expect(storage.hasPending()).toBe(false);
  expect(await storage.getLastSeq('match:1')).toBe(40);

  const ns = roomDoKeyNs();
  const eventKeys = [...kv.values.keys()].filter((key) =>
    key.startsWith(ns.eventPrefix)
  );
  expect(eventKeys).toEqual([eventKey(ns, 20), eventKey(ns, 40)]);

  const loaded = await storage.loadEventsAfter('match:1', 0);
  expect(loaded).toHaveLength(40);
  expect(loaded.map((e) => e.seq)).toEqual(
    Array.from({ length: 40 }, (_, i) => i + 1)
  );
  expect('_cid' in (loaded[0] ?? {})).toBe(false);
});

test('terminal move flushes buffered moves and itself in 1 single KV row immediately', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 20,
    shouldDefer: isOngoing,
  });
  await storage.getLastSeq('match:1');
  const putsBefore = kv.puts;

  for (let i = 1; i <= 7; i++) {
    await storage.commitCommand('match:1', `move-${String(i)}`, [
      ongoingMove(i),
    ]);
  }
  expect(kv.puts - putsBefore).toBe(0);
  expect(storage.hasPending()).toBe(true);

  await storage.commitCommand('match:1', 'move-8-mate', [terminalMove(8)]);
  expect(kv.puts - putsBefore).toBe(1);
  expect(storage.hasPending()).toBe(false);
  expect(await storage.getLastSeq('match:1')).toBe(8);

  const restarted = new DurableObjectRoomStorage(kv);
  expect(await restarted.getLastSeq('match:1')).toBe(8);
  expect(await restarted.loadEventsAfter('match:1', 0)).toHaveLength(8);
  expect(await restarted.getDedupOutcome('match:1', 'move-4')).toEqual({
    kind: 'committed',
    entries: [ongoingMove(4)],
  });
  expect(await restarted.getDedupOutcome('match:1', 'move-8-mate')).toEqual({
    kind: 'committed',
    entries: [terminalMove(8)],
  });
});

test('non-deferred multi-event and empty commands fold pending entries cleanly', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 20,
    shouldDefer: isOngoing,
  });
  await storage.getLastSeq('match:1');
  await storage.commitCommand('match:1', 'm1', [ongoingMove(1)]);
  await storage.commitCommand('match:1', 'm2', [ongoingMove(2)]);
  await storage.commitCommand('match:1', 'multi-3-4', [
    { seq: 3, event: makeGameChanged({ id: 'game-1', pgn: '1. e4' }) },
    { seq: 4, event: makeGameChanged({ id: 'game-1', pgn: '1. e4 e5' }) },
  ]);
  expect(storage.hasPending()).toBe(false);

  await storage.commitCommand('match:1', 'm5', [ongoingMove(5)]);
  await storage.commitCommand('match:1', 'empty-6', []);
  expect(storage.hasPending()).toBe(false);

  const restarted = new DurableObjectRoomStorage(kv);
  const loaded = await restarted.loadEventsAfter('match:1', 0);
  expect(loaded.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  expect(await restarted.getDedupOutcome('match:1', 'multi-3-4')).toEqual({
    kind: 'committed',
    entries: [
      { seq: 3, event: makeGameChanged({ id: 'game-1', pgn: '1. e4' }) },
      { seq: 4, event: makeGameChanged({ id: 'game-1', pgn: '1. e4 e5' }) },
    ],
  });
  expect(await restarted.getDedupOutcome('match:1', 'empty-6')).toEqual({
    kind: 'committed',
    entries: [],
  });
  expect(await restarted.getDedupOutcome('match:1', 'm5')).toEqual({
    kind: 'committed',
    entries: [ongoingMove(5)],
  });
});

test('loadEventsAfter reads across single, _batch, and unflushed RAM entries with arbitrary afterSeq and limit', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 4,
    shouldDefer: isOngoing,
  });
  await storage.commitCommand('match:1', 'start', [
    { seq: 1, event: makeGameChanged({ id: 'game-1', pgn: '' }) },
  ]);
  for (let i = 2; i <= 5; i++) {
    await storage.commitCommand('match:1', `m${String(i)}`, [ongoingMove(i)]);
  }
  expect(storage.hasPending()).toBe(false);

  await storage.commitCommand('match:1', 'pause', [
    { seq: 6, event: makeGameChanged({ id: 'game-1', pgn: '1. e4 e5' }) },
  ]);
  await storage.commitCommand('match:1', 'm7', [ongoingMove(7)]);
  await storage.commitCommand('match:1', 'm8', [ongoingMove(8)]);
  await storage.commitCommand('match:1', 'm9', [ongoingMove(9)]);
  expect(storage.hasPending()).toBe(true);

  expect(
    (await storage.loadEventsAfter('match:1', 0)).map((e) => e.seq)
  ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(
    (await storage.loadEventsAfter('match:1', 3)).map((e) => e.seq)
  ).toEqual([4, 5, 6, 7, 8, 9]);
  expect(
    (await storage.loadEventsAfter('match:1', 3, 2)).map((e) => e.seq)
  ).toEqual([4, 5]);
  expect(
    (await storage.loadEventsAfter('match:1', 4, 4)).map((e) => e.seq)
  ).toEqual([5, 6, 7, 8]);
  expect(
    (await storage.loadEventsAfter('match:1', 7, 1)).map((e) => e.seq)
  ).toEqual([8]);
  expect(
    (await storage.loadEventsAfter('match:1', 9)).map((e) => e.seq)
  ).toEqual([]);
  expect(
    (await storage.loadEventsAfter('match:1', 0, 0)).map((e) => e.seq)
  ).toEqual([]);
});

test('cold restart hydrateInlineDedup restores dedup for every _cid inside _batch rows and RAM retries are idempotent', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 5,
    shouldDefer: isOngoing,
  });
  await storage.getLastSeq('match:1');
  const putsBefore = kv.puts;

  for (let i = 1; i <= 3; i++) {
    await storage.commitCommand('match:1', `c-${String(i)}`, [ongoingMove(i)]);
  }
  await storage.commitCommand('match:1', 'c-2', [ongoingMove(2)]);
  expect(kv.puts - putsBefore).toBe(0);
  expect(await storage.getLastSeq('match:1')).toBe(3);

  await storage.commitCommand('match:1', 'c-4', [ongoingMove(4)]);
  await storage.commitCommand('match:1', 'c-5', [ongoingMove(5)]);
  expect(kv.puts - putsBefore).toBe(1);

  const cold = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 5,
    shouldDefer: isOngoing,
  });
  for (let i = 1; i <= 5; i++) {
    expect(await cold.getDedupOutcome('match:1', `c-${String(i)}`)).toEqual({
      kind: 'committed',
      entries: [ongoingMove(i)],
    });
  }
  await cold.commitCommand('match:1', 'c-3', [ongoingMove(3)]);
  expect(await cold.getLastSeq('match:1')).toBe(5);
});

test('eraseIdentity flushes pending entries and redacts identities inside _batch rows', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 3,
    shouldDefer: isOngoing,
  });
  for (let i = 1; i <= 5; i++) {
    await storage.commitCommand('match:1', `alice-move-${String(i)}`, [
      ongoingMove(i, 'alice'),
    ]);
  }
  expect(storage.hasPending()).toBe(true);

  await storage.eraseIdentity(
    'match:1',
    { identity: 'alice', replacement: 'deleted:99' },
    {
      commandId: 'erase-alice',
      entry: {
        seq: 6,
        event: makeGameChanged({ id: 'game-1', pgn: 'redacted' }),
      },
    }
  );

  expect(storage.hasPending()).toBe(false);
  const restarted = new DurableObjectRoomStorage(kv);
  const entries = await restarted.loadEventsAfter('match:1', 0);
  expect(entries).toHaveLength(6);
  expect(JSON.stringify(entries)).not.toContain('alice');
  expect(entries[0]?.actor?.id).toBe('deleted:99');
  expect(entries[4]?.actor?.id).toBe('deleted:99');
});

test('replaceLiveState and putDedupOutcome flush pending buffered entries first', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 10,
    shouldDefer: isOngoing,
  });
  await storage.commitCommand('match:1', 'm1', [ongoingMove(1)]);
  await storage.commitCommand('match:1', 'm2', [ongoingMove(2)]);
  expect(storage.hasPending()).toBe(true);

  const saved = await storage.replaceLiveState(
    'match:1',
    2,
    { type: LIVE_STATE_TYPE, payload: { fen: 'start' } },
    2
  );
  expect(saved).toBe(true);
  expect(storage.hasPending()).toBe(false);

  await storage.commitCommand('match:1', 'm3', [ongoingMove(3)]);
  expect(storage.hasPending()).toBe(true);
  await storage.putDedupOutcome('match:1', 'bad-move', {
    kind: 'rejected',
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' },
  });
  expect(storage.hasPending()).toBe(false);
  await expect(
    storage.commitCommand('match:1', 'bad-move', [ongoingMove(4)])
  ).rejects.toThrow('was already refused');
});

test('concurrent flush coalesces into one KV write, recovers from flush errors, and handles default shouldDefer', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, {
    maxBufferedEvents: 10,
  });
  await storage.getLastSeq('match:1');
  const putsBefore = kv.puts;

  await storage.commitCommand('match:1', 'm1', [ongoingMove(1)]);
  await storage.commitCommand('match:1', 'm2', [ongoingMove(2)]);
  expect(kv.puts - putsBefore).toBe(0);

  kv.failPutNumber = kv.puts + 1;
  await expect(storage.flush()).rejects.toThrow('interrupted write');
  expect(storage.hasPending()).toBe(true);

  kv.failPutNumber = null;
  const putsBeforeConcurrent = kv.puts;
  await Promise.all([storage.flush(), storage.flush(), storage.flush()]);
  expect(kv.puts - putsBeforeConcurrent).toBe(1);
  expect(storage.hasPending()).toBe(false);
  expect((await storage.loadEventsAfter('match:1', 0)).length).toBe(2);

  await storage.commitCommand('match:1', 'm3', [ongoingMove(3)]);
  kv.failPutNumber = kv.puts + 1;
  await expect(
    storage.commitCommand('match:1', 'm4-5', [ongoingMove(4), ongoingMove(5)])
  ).rejects.toThrow('interrupted write');
  kv.failPutNumber = null;
  expect(storage.hasPending()).toBe(true);
  expect(await storage.getLastSeq('match:1')).toBe(3);
  await storage.flush();
  expect(storage.hasPending()).toBe(false);
});

test('isFlushableRoomStorage detects flushable storages cleanly', () => {
  const storage = new DurableObjectRoomStorage(new MemoryKv());
  expect(isFlushableRoomStorage(storage)).toBe(true);
  const plain: RoomStorage = {
    loadLiveState: () => Promise.resolve(null),
    replaceLiveState: () => Promise.resolve(false),
    eraseIdentity: () => Promise.resolve(undefined),
    loadEventsAfter: () => Promise.resolve([]),
    getLastSeq: () => Promise.resolve(0),
    commitCommand: () => Promise.resolve(undefined),
    getDedupOutcome: () => Promise.resolve(null),
    putDedupOutcome: () => Promise.resolve(undefined),
  };
  expect(isFlushableRoomStorage(plain)).toBe(false);
});
