import { expect, test } from 'bun:test';
import {
  DurableObjectRoomStorage,
  isFlushableRoomStorage,
} from '@platform/room-adapter-durable-object-shared/storage';
import {
  eventKey,
  roomDoKeyNs,
} from '@platform/room-adapter-durable-object-shared/storage-keys';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import {
  type LogEntry,
  ROOM_ERROR_TYPE,
  type RoomEvent,
} from '@platform/room-shared/types';
import { connectionsThatHold } from './holders';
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

const waits = { mayWait: true };

async function play(
  storage: DurableObjectRoomStorage,
  moves: Readonly<Record<string, number>>,
  actorId?: string
): Promise<void> {
  for (const [commandId, seq] of Object.entries(moves))
    await storage.commitCommands(
      'match:1',
      [{ commandId, entries: [ongoingMove(seq, actorId)] }],
      waits
    );
}

function movesUpTo(last: number, first = 1): Record<string, number> {
  const moves: Record<string, number> = {};
  for (let seq = first; seq <= last; seq += 1)
    moves[`move-${String(seq)}`] = seq;
  return moves;
}

async function openStorage(options = connectionsThatHold()) {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv, undefined, options);
  await storage.getLastSeq('match:1');
  const before = kv.puts;
  return { kv, storage, options, rowsSaved: () => kv.puts - before };
}

test('forty moves are saved in three rows', async () => {
  const { kv, storage, rowsSaved } = await openStorage();
  await play(storage, movesUpTo(40));
  expect(rowsSaved()).toBe(2);
  expect(storage.hasPending()).toBe(true);
  expect(await storage.getLastSeq('match:1')).toBe(40);
  await storage.flush();
  expect(rowsSaved()).toBe(3);
  expect(storage.hasPending()).toBe(false);

  const ns = roomDoKeyNs();
  const eventKeys = [...kv.values.keys()].filter((key) =>
    key.startsWith(ns.eventPrefix)
  );
  expect(eventKeys).toEqual([]);
  expect(kv.values.has(ns.singleLog)).toBe(true);
  const loaded = await storage.loadEventsAfter('match:1', 0);
  expect(loaded).toEqual(
    Array.from({ length: 40 }, (_, at) => ongoingMove(at + 1))
  );
});

test('a move that must not wait is saved in one row with those that waited', async () => {
  const { kv, storage, rowsSaved } = await openStorage();
  await play(storage, movesUpTo(7));
  expect(rowsSaved()).toBe(1);
  await storage.commitCommand('match:1', 'move-8-mate', [terminalMove(8)]);
  expect(rowsSaved()).toBe(2);
  expect(storage.hasPending()).toBe(false);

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

test('a change of several events and an empty one take along what waited', async () => {
  const { kv, storage } = await openStorage();
  await play(storage, { m1: 1, m2: 2 });
  const changes = [
    { seq: 3, event: makeGameChanged({ id: 'game-1', pgn: '1. e4' }) },
    { seq: 4, event: makeGameChanged({ id: 'game-1', pgn: '1. e4 e5' }) },
  ];
  await storage.commitCommand('match:1', 'multi-3-4', changes);
  expect(storage.hasPending()).toBe(false);
  await play(storage, { m5: 5 });
  await storage.commitCommand('match:1', 'empty-6', []);
  expect(storage.hasPending()).toBe(false);

  const restarted = new DurableObjectRoomStorage(kv);
  const loaded = await restarted.loadEventsAfter('match:1', 0);
  expect(loaded.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  const decided = async (commandId: string) =>
    restarted.getDedupOutcome('match:1', commandId);
  expect(await decided('multi-3-4')).toEqual({
    kind: 'committed',
    entries: changes,
  });
  expect(await decided('empty-6')).toEqual({ kind: 'committed', entries: [] });
  expect(await decided('m5')).toEqual({
    kind: 'committed',
    entries: [ongoingMove(5)],
  });
});

test('single rows, grouped rows and what waits read as one log', async () => {
  const { storage } = await openStorage();
  await storage.commitCommand('match:1', 'start', [
    { seq: 1, event: makeGameChanged({ id: 'game-1', pgn: '' }) },
  ]);
  await play(storage, movesUpTo(5, 2));
  await storage.commitCommand('match:1', 'pause', [
    { seq: 6, event: makeGameChanged({ id: 'game-1', pgn: '1. e4 e5' }) },
  ]);
  await play(storage, movesUpTo(9, 7));
  expect(storage.hasPending()).toBe(true);

  const read = async (after: number, limit?: number) =>
    (await storage.loadEventsAfter('match:1', after, limit)).map(
      ({ seq }) => seq
    );
  expect(await read(0)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(await read(3)).toEqual([4, 5, 6, 7, 8, 9]);
  expect(await read(3, 2)).toEqual([4, 5]);
  expect(await read(4, 4)).toEqual([5, 6, 7, 8]);
  expect(await read(7, 1)).toEqual([8]);
  expect(await read(9)).toEqual([]);
  expect(await read(0, 0)).toEqual([]);
});

test('a move sent twice is played once, while it waits and after a restart', async () => {
  const { kv, storage } = await openStorage();
  await play(storage, movesUpTo(3));
  await play(storage, { 'move-2': 2 });
  expect(await storage.getLastSeq('match:1')).toBe(3);
  await play(storage, movesUpTo(5, 4));
  await storage.flush();

  const cold = new DurableObjectRoomStorage(kv);
  for (let seq = 1; seq <= 5; seq += 1)
    expect(
      await cold.getDedupOutcome('match:1', `move-${String(seq)}`)
    ).toEqual({ kind: 'committed', entries: [ongoingMove(seq)] });
  await play(cold, { 'move-3': 3 });
  expect(await cold.getLastSeq('match:1')).toBe(5);
});

test('erasing somebody saves what waited, without their name', async () => {
  const { kv, storage } = await openStorage();
  await play(storage, movesUpTo(5), 'alice');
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

test('live state and a refusal save what waited first', async () => {
  const { storage } = await openStorage();
  await play(storage, movesUpTo(2));
  expect(storage.hasPending()).toBe(true);
  const saved = await storage.replaceLiveState(
    'match:1',
    2,
    { type: LIVE_STATE_TYPE, payload: { fen: 'start' } },
    2
  );
  expect(saved).toBe(true);
  expect(storage.hasPending()).toBe(false);

  await play(storage, movesUpTo(3, 3));
  expect(storage.hasPending()).toBe(true);
  await storage.putDedupOutcome('match:1', 'bad-move', {
    kind: 'rejected',
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' },
  });
  expect(storage.hasPending()).toBe(false);
  await expect(play(storage, { 'bad-move': 4 })).rejects.toThrow(
    'was already refused'
  );
});

test('a failed save keeps what waits, and flushes at the same time write once', async () => {
  const { kv, storage } = await openStorage();
  await play(storage, movesUpTo(3));
  kv.failPutNumber = kv.puts + 1;
  await expect(storage.flush()).rejects.toThrow('interrupted write');
  expect(storage.hasPending()).toBe(true);
  kv.failPutNumber = null;
  const before = kv.puts;
  await Promise.all([storage.flush(), storage.flush(), storage.flush()]);
  expect(kv.puts - before).toBe(1);
  expect(await storage.loadEventsAfter('match:1', 0)).toHaveLength(3);

  await play(storage, movesUpTo(5, 4));
  kv.failPutNumber = kv.puts + 1;
  await expect(
    storage.commitCommand('match:1', 'm6-7', [ongoingMove(6), ongoingMove(7)])
  ).rejects.toThrow('interrupted write');
  kv.failPutNumber = null;
  expect(storage.hasPending()).toBe(true);
  expect(await storage.getLastSeq('match:1')).toBe(5);
  await storage.flush();
  expect(await storage.loadEventsAfter('match:1', 0)).toHaveLength(5);
});

test('moves are saved one by one while no connection has room for them', async () => {
  const { kv, storage, options } = await openStorage();
  await play(storage, movesUpTo(4));
  options.hasRoom = false;
  await play(storage, movesUpTo(7, 5));
  expect(storage.hasPending()).toBe(false);
  const restarted = new DurableObjectRoomStorage(kv);
  expect(await restarted.loadEventsAfter('match:1', 0)).toHaveLength(7);
  expect(await restarted.unsaved.missingSince('match:1', 1)).toBeNull();
});

test('a storage nobody holds anything for saves every move at once', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(kv);
  await storage.getLastSeq('match:1');
  const before = kv.puts;
  await play(storage, movesUpTo(3));
  expect(kv.puts - before).toBe(3);
  expect(storage.hasPending()).toBe(false);
});

test('isFlushableRoomStorage detects flushable storages cleanly', () => {
  const storage = new DurableObjectRoomStorage(new MemoryKv());
  expect(isFlushableRoomStorage(storage)).toBe(true);
  const plain: RoomStorage = {
    loadLiveState: async () => null,
    replaceLiveState: async () => false,
    eraseIdentity: async () => undefined,
    loadEventsAfter: async () => [],
    getLastSeq: async () => 0,
    commitCommand: async () => undefined,
    getDedupOutcome: async () => null,
    putDedupOutcome: async () => undefined,
  };
  expect(isFlushableRoomStorage(plain)).toBe(false);
});

test('a cached room cannot overwrite another deployment’s committed move or its retry receipt', async () => {
  const { kv, storage } = await openStorage();
  const replacement = new DurableObjectRoomStorage(kv);
  await storage.loadEventsAfter('match:1', 0);
  await replacement.commitCommand('match:1', 'winner', [ongoingMove(1)]);
  await expect(
    storage.putDedupOutcome('match:1', 'winner', {
      kind: 'rejected',
      error: { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' },
    })
  ).rejects.toThrow('room log changed');
  await expect(
    storage.commitCommand('match:1', 'stale', [terminalMove(1)])
  ).rejects.toThrow('room log changed');
  const rolledBack = new DurableObjectRoomStorage(kv);
  await rolledBack.commitCommand('match:1', 'winner', [ongoingMove(1)]);
  await rolledBack.commitCommand('match:1', 'next', [ongoingMove(2)]);
  const redeployed = new DurableObjectRoomStorage(kv);
  expect(await redeployed.getDedupOutcome('match:1', 'stale')).toBeNull();
  expect(await redeployed.getDedupOutcome('match:1', 'winner')).toEqual({
    kind: 'committed',
    entries: [ongoingMove(1)],
  });
  expect(await redeployed.loadEventsAfter('match:1', 0)).toEqual([
    ongoingMove(1),
    ongoingMove(2),
  ]);
});

test('a delayed grouped flush cannot replace a newer batch at the same tip', async () => {
  const { kv, storage, options } = await openStorage();
  await play(storage, { first: 1, delayed: 2 });
  const replacement = new DurableObjectRoomStorage(kv, undefined, options);
  await replacement.flush();
  await replacement.commitCommand('match:1', 'third', [ongoingMove(3)]);
  await expect(storage.flush()).rejects.toThrow('room log changed');
  expect(
    await new DurableObjectRoomStorage(kv).loadEventsAfter('match:1', 0)
  ).toEqual([ongoingMove(1), ongoingMove(2), ongoingMove(3)]);
});

test('a legacy single log, grouped deployment, single-row rollback and redeployment share one retry journal', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  const topic = 'match:1';
  const first = { ...ongoingMove(1), _cid: 'one' };
  await kv.put(ns.singleLog, first);
  const deployment = new DurableObjectRoomStorage(kv);
  await deployment.commitCommands(topic, [
    { commandId: 'two', entries: [ongoingMove(2)] },
    { commandId: 'three', entries: [ongoingMove(3)] },
  ]);
  expect(await kv.get(ns.singleLog)).toEqual({
    _batch: [
      first,
      { ...ongoingMove(2), _cid: 'two' },
      { ...ongoingMove(3), _cid: 'three' },
    ],
  });
  expect(await kv.get(eventKey(ns, 3))).toBeUndefined();
  await kv.put(eventKey(ns, 4), { ...ongoingMove(4), _cid: 'four' });
  const redeployed = new DurableObjectRoomStorage(kv);
  for (const [i, id] of ['one', 'two', 'three', 'four'].entries()) {
    await redeployed.commitCommand(topic, id, [ongoingMove(i + 1)]);
    expect(await redeployed.getDedupOutcome(topic, id)).toEqual({
      kind: 'committed',
      entries: [ongoingMove(i + 1)],
    });
  }
  await redeployed.commitCommand(topic, 'five', [terminalMove(5)]);
  expect(
    await new DurableObjectRoomStorage(kv).loadEventsAfter(topic, 0)
  ).toEqual([
    ongoingMove(1),
    ongoingMove(2),
    ongoingMove(3),
    ongoingMove(4),
    terminalMove(5),
  ]);
});
