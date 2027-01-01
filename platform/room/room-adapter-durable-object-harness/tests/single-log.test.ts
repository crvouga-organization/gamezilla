import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  encodeEventBatch,
  moreMayFollow,
  type StoredEventRow,
  type StoredLogEntry,
} from '@platform/room-adapter-durable-object-shared/event-rows';
import { sealOf } from '@platform/room-adapter-durable-object-shared/seal';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import {
  eventKey,
  roomDoKeyNs,
} from '@platform/room-adapter-durable-object-shared/storage-keys';
import { ROOM_ERROR_TYPE, type RoomEvent } from '@platform/room-shared/types';
import { unsavedText } from '@platform/room-shared/unsaved';
import { connectionsThatHold } from './holders';
import { MemoryKv } from './memory-kv';

const TOPIC = 'chess-match:1';
const MOVE_TYPE = asKeyword('chess-match/move-applied');
const ERASED_TYPE = asKeyword('chess-match/game-changed');

function moveEvent(seq: number): RoomEvent {
  return {
    type: MOVE_TYPE,
    payload: { id: 'game-1', revision: seq },
  };
}

function storedMove(seq: number, actorId = 'alice'): StoredLogEntry {
  return {
    seq,
    event: moveEvent(seq),
    actor: { id: actorId, clientId: 'c1' },
    _cid: `cmd-${String(seq)}`,
  };
}

function plainMove(seq: number, actorId = 'alice') {
  return {
    seq,
    event: moveEvent(seq),
    actor: { id: actorId, clientId: 'c1' },
  };
}

function seedSingleLog(
  kv: MemoryKv,
  entries: readonly StoredLogEntry[],
  moreKey: string | null = null
): StoredEventRow {
  const ns = roomDoKeyNs();
  const row = encodeEventBatch(entries, moreKey);
  kv.values.set(ns.singleLog, row);
  kv.values.set(ns.meta, { lastSeq: entries.at(-1)?.seq ?? 0 });
  return row;
}

function legacyEventKeys(kv: MemoryKv): string[] {
  const ns = roomDoKeyNs();
  return [...kv.values.keys()]
    .filter((key) => key.startsWith(ns.eventPrefix))
    .sort();
}

test('reads a pre-seeded singleLog row identically for full, suffix, limited, tip and dedup queries', async () => {
  const kv = new MemoryKv();
  const entries = [1, 2, 3, 4, 5].map((seq) => storedMove(seq));
  seedSingleLog(kv, entries, 'seal-key-1');
  const storage = new DurableObjectRoomStorage(kv);

  expect(await storage.getLastSeq(TOPIC)).toBe(5);
  expect(await storage.loadEventsAfter(TOPIC, 0)).toEqual(
    [1, 2, 3, 4, 5].map((seq) => plainMove(seq))
  );
  expect(await storage.loadEventsAfter(TOPIC, 2)).toEqual(
    [3, 4, 5].map((seq) => plainMove(seq))
  );
  expect(await storage.loadEventsAfter(TOPIC, 2, 2)).toEqual(
    [3, 4].map((seq) => plainMove(seq))
  );
  expect(await storage.loadEventsAfter(TOPIC, 5)).toEqual([]);

  const coldDedup = new DurableObjectRoomStorage(kv);
  expect(await coldDedup.getDedupOutcome(TOPIC, 'cmd-3')).toEqual({
    kind: 'committed',
    entries: [plainMove(3)],
  });
  expect(await coldDedup.getLastSeq(TOPIC)).toBe(5);
});

test('reads a single-entry unbatched singleLog row and ignores empty batches', async () => {
  const kv = new MemoryKv();
  seedSingleLog(kv, [storedMove(1)], null);
  const storage = new DurableObjectRoomStorage(kv);
  expect(await storage.getLastSeq(TOPIC)).toBe(1);
  expect(await storage.loadEventsAfter(TOPIC, 0)).toEqual([plainMove(1)]);

  const emptyKv = new MemoryKv();
  const ns = roomDoKeyNs();
  emptyKv.values.set(ns.singleLog, { _batch: [] });
  emptyKv.values.set(ns.meta, { lastSeq: 0 });
  const emptyStorage = new DurableObjectRoomStorage(emptyKv);
  expect(await emptyStorage.getLastSeq(TOPIC)).toBe(0);
  expect(await emptyStorage.loadEventsAfter(TOPIC, 0)).toEqual([]);
});

test('merges overlapping and interleaved singleLog and legacy e.<seq> rows in strict ascending order', async () => {
  const ns = roomDoKeyNs();
  const overlapKv = new MemoryKv();
  seedSingleLog(
    overlapKv,
    [1, 2, 3, 4].map((seq) => storedMove(seq))
  );
  overlapKv.values.set(eventKey(ns, 3), storedMove(3));
  overlapKv.values.set(eventKey(ns, 4), storedMove(4));
  overlapKv.values.set(
    eventKey(ns, 6),
    encodeEventBatch([storedMove(5), storedMove(6)], null)
  );
  const overlap = new DurableObjectRoomStorage(overlapKv);
  expect(await overlap.getLastSeq(TOPIC)).toBe(6);
  expect((await overlap.loadEventsAfter(TOPIC, 0)).map((e) => e.seq)).toEqual([
    1, 2, 3, 4, 5, 6,
  ]);
  expect((await overlap.loadEventsAfter(TOPIC, 2)).map((e) => e.seq)).toEqual([
    3, 4, 5, 6,
  ]);
  expect(
    (await overlap.loadEventsAfter(TOPIC, 2, 2)).map((e) => e.seq)
  ).toEqual([3, 4]);

  const interleavedKv = new MemoryKv();
  seedSingleLog(
    interleavedKv,
    [3, 4].map((seq) => storedMove(seq))
  );
  interleavedKv.values.set(eventKey(ns, 1), storedMove(1));
  interleavedKv.values.set(eventKey(ns, 2), storedMove(2));
  interleavedKv.values.set(eventKey(ns, 5), storedMove(5));
  const interleaved = new DurableObjectRoomStorage(interleavedKv);
  expect(await interleaved.getLastSeq(TOPIC)).toBe(5);
  expect(
    (await interleaved.loadEventsAfter(TOPIC, 0)).map((e) => e.seq)
  ).toEqual([1, 2, 3, 4, 5]);
  expect(
    (await interleaved.loadEventsAfter(TOPIC, 1, 3)).map((e) => e.seq)
  ).toEqual([2, 3, 4]);
});

test('settle clears _more on whichever key holds the newest row without creating spurious e.<seq> keys', async () => {
  const ns = roomDoKeyNs();
  const singleTailKv = new MemoryKv();
  seedSingleLog(
    singleTailKv,
    [1, 2, 3, 4].map((seq) => storedMove(seq)),
    'seal-single'
  );
  singleTailKv.values.set(eventKey(ns, 2), storedMove(2));
  singleTailKv.values.set(ns.missingSince, 1000);
  const singleTail = new DurableObjectRoomStorage(
    singleTailKv,
    undefined,
    connectionsThatHold()
  );
  await singleTail.unsaved.settle(TOPIC);
  const updatedSingle = await singleTailKv.get<StoredEventRow>(ns.singleLog);
  expect(updatedSingle).toBeDefined();
  expect(moreMayFollow(updatedSingle ?? null)).toBeNull();
  expect(singleTailKv.values.has(ns.missingSince)).toBe(false);
  expect(legacyEventKeys(singleTailKv)).toEqual([eventKey(ns, 2)]);

  const legacyTailKv = new MemoryKv();
  seedSingleLog(
    legacyTailKv,
    [1, 2].map((seq) => storedMove(seq)),
    'old'
  );
  legacyTailKv.values.set(
    eventKey(ns, 4),
    encodeEventBatch([storedMove(3), storedMove(4)], 'seal-legacy')
  );
  const legacyTail = new DurableObjectRoomStorage(
    legacyTailKv,
    undefined,
    connectionsThatHold()
  );
  await legacyTail.unsaved.settle(TOPIC);
  expect(
    moreMayFollow(
      (await legacyTailKv.get<StoredEventRow>(eventKey(ns, 4))) ?? null
    )
  ).toBeNull();
  expect(
    moreMayFollow(
      (await legacyTailKv.get<StoredEventRow>(ns.singleLog)) ?? null
    )
  ).toBe('old');
});

test('eraseIdentity scrubs erased actors inside singleLog and leaves no match', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  seedSingleLog(kv, [
    storedMove(1, 'alice'),
    storedMove(2, 'bob'),
    storedMove(3, 'alice'),
  ]);
  const storage = new DurableObjectRoomStorage(kv);
  await storage.eraseIdentity(
    TOPIC,
    { identity: 'alice', replacement: 'deleted:42' },
    {
      commandId: 'erase-alice',
      entry: {
        seq: 4,
        event: { type: ERASED_TYPE, payload: { id: 'game-1' } },
      },
    }
  );

  const rawSingle = await kv.get<StoredEventRow>(ns.singleLog);
  expect(JSON.stringify(rawSingle)).not.toContain('alice');
  expect(JSON.stringify(rawSingle)).toContain('deleted:42');
  const loaded = await new DurableObjectRoomStorage(kv).loadEventsAfter(
    TOPIC,
    0
  );
  expect(loaded.map((entry) => entry.actor?.id)).toEqual([
    'deleted:42',
    'bob',
    'deleted:42',
    undefined,
  ]);
  expect(legacyEventKeys(kv)).toEqual([]);
  expect(kv.values.has(ns.singleLog)).toBe(true);
});

test('takeBack recovers sealed entries following a singleLog row', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  const sealKey = 'seal-recovery-key';
  seedSingleLog(
    kv,
    [1, 2, 3].map((seq) => storedMove(seq)),
    sealKey
  );
  const unsaved = {
    after: 2,
    ids: ['cmd-3', 'cmd-4', 'cmd-5'],
    entries: [plainMove(3), plainMove(4), plainMove(5)],
  };
  const seal = await sealOf(unsavedText(TOPIC, unsaved), sealKey);
  const storage = new DurableObjectRoomStorage(
    kv,
    undefined,
    connectionsThatHold()
  );

  expect(await storage.unsaved.takeBack(TOPIC, { ...unsaved, seal })).toBe(
    'restored'
  );
  expect(await storage.getLastSeq(TOPIC)).toBe(5);
  expect(legacyEventKeys(kv)).toEqual([]);
  expect(kv.values.has(ns.singleLog)).toBe(true);
  expect(await storage.loadEventsAfter(TOPIC, 0)).toEqual(
    [1, 2, 3, 4, 5].map((seq) => plainMove(seq))
  );
});

test('forget removes singleLog in one deleteAll call', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  seedSingleLog(
    kv,
    [1, 2, 3].map((seq) => storedMove(seq))
  );
  let deleteAllCalls = 0;
  let deleteCalls = 0;
  const origDeleteAll = kv.deleteAll.bind(kv);
  const origDelete = kv.delete.bind(kv);
  kv.deleteAll = () => {
    deleteAllCalls += 1;
    return origDeleteAll();
  };
  kv.delete = (key) => {
    deleteCalls += 1;
    return origDelete(key);
  };

  const storage = new DurableObjectRoomStorage(kv);
  await storage.forget();

  expect(deleteAllCalls).toBe(1);
  expect(deleteCalls).toBe(0);
  expect(kv.values.has(ns.singleLog)).toBe(false);
  expect(kv.values.size).toBe(0);
});

test('writer flip: live commits and flushes overwrite singleLog, write zero e.<seq> keys, and skip steady-state full list scans', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  const listCalls: Array<Parameters<MemoryKv['list']>[0]> = [];
  const origList = kv.list.bind(kv);
  kv.list = <T>(options?: Parameters<MemoryKv['list']>[0]) => {
    listCalls.push(options);
    return origList<T>(options);
  };
  const storage = new DurableObjectRoomStorage(
    kv,
    undefined,
    connectionsThatHold()
  );

  await storage.commitCommands(
    TOPIC,
    [{ commandId: 'm1', entries: [plainMove(1)] }],
    { mayWait: true }
  );
  const wakeListCount = listCalls.length;
  await storage.commitCommands(
    TOPIC,
    [{ commandId: 'm2', entries: [plainMove(2)] }],
    { mayWait: true }
  );
  await storage.flush();
  let logReads = 0;
  const get = kv.get.bind(kv);
  kv.get = <T>(key: string) => {
    if (key === ns.singleLog) logReads++;
    return get<T>(key);
  };
  await storage.commitCommand(TOPIC, 'm3', [plainMove(3)]);
  await storage.commitCommand(TOPIC, 'm4', [plainMove(4)]);
  expect(logReads).toBe(2);

  expect(
    listCalls.slice(wakeListCount).every((options) => options?.limit === 1)
  ).toBe(true);
  expect(kv.values.has(ns.singleLog)).toBe(true);
  expect(legacyEventKeys(kv)).toEqual([]);
  expect(await storage.loadEventsAfter(TOPIC, 0)).toEqual([
    plainMove(1),
    plainMove(2),
    plainMove(3),
    plainMove(4),
  ]);
});

test('compacts legacy e.<seq> rows into singleLog on write and rolls back cleanly on failure', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  kv.values.set(eventKey(ns, 1), storedMove(1));
  kv.values.set(
    eventKey(ns, 3),
    encodeEventBatch([storedMove(2), storedMove(3)], null)
  );
  kv.values.set(ns.meta, { lastSeq: 3 });

  const storage = new DurableObjectRoomStorage(kv);
  await storage.getLastSeq(TOPIC);
  kv.failPutNumber = kv.puts + 1;
  await expect(
    storage.commitCommand(TOPIC, 'cmd-4', [plainMove(4)])
  ).rejects.toThrow('interrupted write');
  expect(kv.values.has(ns.singleLog)).toBe(false);
  expect(legacyEventKeys(kv)).toEqual([eventKey(ns, 1), eventKey(ns, 3)]);

  kv.failPutNumber = null;
  await storage.commitCommand(TOPIC, 'cmd-4', [plainMove(4)]);
  expect(kv.values.has(ns.singleLog)).toBe(true);
  expect(legacyEventKeys(kv)).toEqual([]);
  expect(
    await new DurableObjectRoomStorage(kv).loadEventsAfter(TOPIC, 0)
  ).toEqual([plainMove(1), plainMove(2), plainMove(3), plainMove(4)]);
});

test('migrateLegacyBlobToV3 writes legacy events into singleLog instead of per-entry keys', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  kv.values.set(ns.legacyBlob, {
    events: [plainMove(1), plainMove(2), plainMove(3)],
    dedup: { 'old-1': { kind: 'committed', entries: [plainMove(1)] } },
  });

  const storage = new DurableObjectRoomStorage(kv);
  expect(await storage.getLastSeq(TOPIC)).toBe(3);
  expect(kv.values.has(ns.legacyBlob)).toBe(false);
  expect(kv.values.has(ns.singleLog)).toBe(true);
  expect(legacyEventKeys(kv)).toEqual([]);
  expect(await storage.loadEventsAfter(TOPIC, 0)).toEqual([
    plainMove(1),
    plainMove(2),
    plainMove(3),
  ]);
});

test('spills older entries to e.<seq> only when singleLog exceeds row size limit and preserves all reads and erasures', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  const storage = new DurableObjectRoomStorage(kv);
  const bigMove = (seq: number, actorId = 'alice') => ({
    seq,
    event: {
      type: MOVE_TYPE,
      payload: { id: 'game-1', revision: seq, note: 'x'.repeat(200_000) },
    },
    actor: { id: actorId, clientId: 'c1' },
  });

  for (let seq = 1; seq <= 4; seq += 1) {
    await storage.commitCommand(TOPIC, `big-${String(seq)}`, [bigMove(seq)]);
  }
  expect(kv.values.has(ns.singleLog)).toBe(true);
  expect(legacyEventKeys(kv).length).toBeGreaterThanOrEqual(1);

  const reopened = new DurableObjectRoomStorage(kv);
  expect(await reopened.getLastSeq(TOPIC)).toBe(4);
  expect((await reopened.loadEventsAfter(TOPIC, 0)).map((e) => e.seq)).toEqual([
    1, 2, 3, 4,
  ]);
  expect(
    (await reopened.loadEventsAfter(TOPIC, 1, 2)).map((e) => e.seq)
  ).toEqual([2, 3]);
  expect(await reopened.getDedupOutcome(TOPIC, 'big-1')).toEqual({
    kind: 'committed',
    entries: [bigMove(1)],
  });

  await reopened.eraseIdentity(
    TOPIC,
    { identity: 'alice', replacement: 'deleted:7' },
    {
      commandId: 'erase-big',
      entry: {
        seq: 5,
        event: { type: ERASED_TYPE, payload: { id: 'game-1' } },
      },
    }
  );
  const afterErase = await new DurableObjectRoomStorage(kv).loadEventsAfter(
    TOPIC,
    0
  );
  expect(afterErase.map((e) => e.actor?.id)).toEqual([
    'deleted:7',
    'deleted:7',
    'deleted:7',
    'deleted:7',
    undefined,
  ]);
});

test('eraseIdentity compacts legacy e.<seq> rows and removes erased identity from every row', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
  kv.values.set(eventKey(ns, 1), storedMove(1, 'alice'));
  kv.values.set(eventKey(ns, 2), storedMove(2, 'bob'));
  kv.values.set(ns.singleLog, encodeEventBatch([storedMove(3, 'alice')], null));
  kv.values.set(ns.meta, { lastSeq: 3 });

  const storage = new DurableObjectRoomStorage(kv);
  await storage.eraseIdentity(
    TOPIC,
    { identity: 'alice', replacement: 'deleted:9' },
    {
      commandId: 'erase-mixed',
      entry: {
        seq: 4,
        event: { type: ERASED_TYPE, payload: { id: 'game-1' } },
      },
    }
  );
  expect(legacyEventKeys(kv)).toEqual([]);
  expect(JSON.stringify([...kv.values.values()])).not.toContain('alice');
  expect(
    (await new DurableObjectRoomStorage(kv).loadEventsAfter(TOPIC, 0)).map(
      (e) => e.actor?.id
    )
  ).toEqual(['deleted:9', 'bob', 'deleted:9', undefined]);
});

test('absentDedup caches undecided command misses once and invalidates on commit, reject, and forget', async () => {
  const kv = new MemoryKv();
  const dedupGets: string[] = [];
  const origGet = kv.get.bind(kv);
  kv.get = <T>(key: string) => {
    if (key.includes('.d.')) dedupGets.push(key);
    return origGet<T>(key);
  };
  const storage = new DurableObjectRoomStorage(
    kv,
    undefined,
    connectionsThatHold()
  );
  expect(await storage.getDedupOutcome(TOPIC, 'cmd-1')).toBeNull();
  expect(await storage.getDedupOutcome(TOPIC, 'cmd-1')).toBeNull();
  expect(dedupGets).toHaveLength(1);

  await storage.commitCommand(TOPIC, 'cmd-1', [plainMove(1)]);
  expect(await storage.getDedupOutcome(TOPIC, 'cmd-1')).toEqual({
    kind: 'committed',
    entries: [plainMove(1)],
  });
  expect(dedupGets).toHaveLength(1);

  expect(await storage.getDedupOutcome(TOPIC, 'cmd-bad')).toBeNull();
  expect(dedupGets).toHaveLength(2);
  await storage.putDedupOutcome(TOPIC, 'cmd-bad', {
    kind: 'rejected',
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' },
  });
  const afterReject = dedupGets.length;
  expect(afterReject).toBe(3);
  expect(await storage.getDedupOutcome(TOPIC, 'cmd-bad')).toEqual({
    kind: 'rejected',
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' },
  });
  expect(dedupGets).toHaveLength(afterReject);

  expect(await storage.getDedupOutcome(TOPIC, 'cmd-2')).toBeNull();
  expect(dedupGets).toHaveLength(afterReject + 1);
  await storage.forget();
  expect(await storage.getDedupOutcome(TOPIC, 'cmd-2')).toBeNull();
  expect(dedupGets).toHaveLength(afterReject + 2);
});
