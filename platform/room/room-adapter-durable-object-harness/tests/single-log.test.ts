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
import type { RoomEvent } from '@platform/room-shared/types';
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
  expect(legacyEventKeys(kv)).toEqual([eventKey(ns, 4)]);
});

test('takeBack recovers sealed entries following a singleLog row', async () => {
  const kv = new MemoryKv();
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

test('read-first guard: live commits and flushes write only legacy e.<seq> keys and never singleLog', async () => {
  const kv = new MemoryKv();
  const ns = roomDoKeyNs();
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
  await storage.commitCommands(
    TOPIC,
    [{ commandId: 'm2', entries: [plainMove(2)] }],
    { mayWait: true }
  );
  await storage.flush();
  await storage.commitCommand(TOPIC, 'm3', [plainMove(3)]);

  expect(kv.values.has(ns.singleLog)).toBe(false);
  expect(legacyEventKeys(kv)).toEqual([
    eventKey(ns, 1),
    eventKey(ns, 2),
    eventKey(ns, 3),
  ]);
  expect(await storage.loadEventsAfter(TOPIC, 0)).toEqual([
    plainMove(1),
    plainMove(2),
    plainMove(3),
  ]);
});
