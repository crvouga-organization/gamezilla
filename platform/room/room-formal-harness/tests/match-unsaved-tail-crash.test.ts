import { expect, spyOn, test } from 'bun:test';
import { serialize } from 'node:v8';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { sealOf } from '@platform/room-adapter-durable-object-shared/seal';
import { encodeHeldEntriesV2 } from '@platform/room-adapter-durable-object-shared/socket-attachment';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import type {
  EntryHolders,
  HeldEntries,
} from '@platform/room-adapter-durable-object-shared/unsaved-tail';
import { TransactionalKv } from '@platform/room-formal-harness/transactional-kv';
import { ROOM_SCHEDULER_IDENTITY } from '@platform/room-shared/builtin';
import { emitTamperRefusal } from '@platform/room-shared/room-server-types';
import {
  LEGACY_UNSAVED_ENTRIES,
  MAX_UNSAVED_ENTRIES,
  MAX_UNSAVED_READ_ENTRIES,
  type ReturnedEntries,
  unsavedText,
} from '@platform/room-shared/unsaved';
import {
  parseClientToServerWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import {
  buildChessMove,
  createMatchCrashWorld,
  DrawCrashMatch,
  deviceReturns,
  FlagCrashMatch,
  MAX_ATTACHMENT_BYTES,
  MAX_HELD_BYTES,
  OTHER_MATCH_TOPIC,
  ResignCrashMatch,
  StartCrashMatch,
  WS_CLOSE_SERVICE_RESTART,
} from './match-crash-world';

type World = Awaited<ReturnType<typeof createMatchCrashWorld>>;

async function startCasual(world: World): Promise<void> {
  await world.connect('alice');
  await world.connect('bob');
  await world.send(
    'alice',
    StartCrashMatch({ whiteMs: 300_000, blackMs: 300_000, timed: false })
  );
}

async function playPlies(world: World, from: number, count: number) {
  for (let i = 0; i < count; i += 1) {
    const at = from + i;
    await world.send(at % 2 === 0 ? 'alice' : 'bob', buildChessMove(at));
  }
}

test('66-ply match survives crashes and 1012 reconnect (#3398)', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 25);
  expect(world.storage().hasPending()).toBe(true);
  await world.crash();
  expect(world.server().missesEntries).toBe(true);
  expect(world.device('alice').closeCodes).toContain(WS_CLOSE_SERVICE_RESTART);
  expect(world.device('bob').closeCodes).toContain(WS_CLOSE_SERVICE_RESTART);
  await world.connect('alice');
  await world.connect('bob');
  expect(world.state()?.rev).toBe(25);
  await playPlies(world, 25, 26);
  await world.crash();
  expect(world.server().missesEntries).toBe(true);
  await world.connect('bob');
  await world.connect('alice');
  expect(world.state()?.rev).toBe(51);
  await playPlies(world, 51, 14);
  await world.send('bob', buildChessMove(65, 'black'));
  expect(world.storage().hasPending()).toBe(false);
  expect(world.state()?.rev).toBe(66);
  expect(world.state()?.outcome).toBe('black');
  expect(world.state()?.reason).toBe('checkmate');
  const saved = await world.savedLog();
  expect(saved.map((e) => e.seq)).toEqual(
    Array.from({ length: 67 }, (_, i) => i + 1)
  );
  expect(world.device('alice').log.map((e) => e.seq)).toEqual(
    world.device('bob').log.map((e) => e.seq)
  );
});

async function recoverWithStaleKeeper() {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 4);
  world.device('bob').dropIncoming = true;
  await world.send('alice', buildChessMove(4));
  expect(world.state()?.rev).toBe(5);
  expect(world.device('alice').log).toHaveLength(6);
  expect(world.device('bob').log).toHaveLength(5);
  world.device('bob').dropIncoming = false;
  await world.crash();
  await world.connect('bob');
  return world;
}

test('asymmetric DO crash recovers single-player move', async () => {
  const world = await recoverWithStaleKeeper();
  await world.advance(5_000);
  expect(world.server().missesEntries).toBe(true);
  await world.connect('alice');
  expect(world.server().missesEntries).toBe(false);
  expect(world.state()?.rev).toBe(5);
  expect(await world.savedLog()).toHaveLength(6);
  expect(world.device('bob').log).toHaveLength(6);
});

test('a lone honest keeper cannot restore a grouped move it never received', async () => {
  const world = await recoverWithStaleKeeper();
  await world.advance(10_000);
  await world.sync('bob');
  expect(world.server().missesEntries).toBe(false);
  expect(world.state()?.rev).toBe(4);
  await world.connect('alice');
  expect(world.state()?.rev).toBe(4);
  expect(await world.savedLog()).toHaveLength(5);
});

test('one player disconnecting mid-match flushes held entries', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 7);
  expect(world.storage().hasPending()).toBe(true);
  expect(await world.savedLog()).toHaveLength(2);
  await world.disconnect('alice');
  expect(world.storage().hasPending()).toBe(false);
  expect(await world.savedLog()).toHaveLength(8);
  await world.send('bob', buildChessMove(7));
  expect(world.storage().hasPending()).toBe(false);
  expect(await world.savedLog()).toHaveLength(9);
});

test('both players disconnecting and returning keeps all moves', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 9);
  expect(world.storage().hasPending()).toBe(true);
  await world.disconnect('bob');
  await world.disconnect('alice');
  expect(world.storage().hasPending()).toBe(false);
  expect(await world.savedLog()).toHaveLength(10);
  await world.sleep();
  await world.advance(4 * 60 * 60_000);
  await world.connect('alice');
  await world.connect('bob');
  expect(world.state()?.rev).toBe(9);
  await playPlies(world, 9, 3);
  expect(world.state()?.rev).toBe(12);
  expect(world.device('alice').log).toHaveLength(13);
  expect(world.device('bob').log).toHaveLength(13);
});

test('one device app restart restores sealed entries after crash', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 6);
  await world.crash();
  world.restartDevice('alice');
  await world.connect('alice');
  await world.connect('bob');
  expect(world.server().missesEntries).toBe(false);
  expect(world.state()?.rev).toBe(6);
  expect(await world.savedLog()).toHaveLength(7);
});

test('both devices restarting restores entries after DO crash', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 8);
  await world.crash();
  world.restartDevice('alice');
  world.restartDevice('bob');
  await world.connect('alice');
  await world.connect('bob');
  expect(world.server().missesEntries).toBe(false);
  expect(world.state()?.rev).toBe(8);
  await playPlies(world, 8, 2);
  expect(world.state()?.rev).toBe(10);
});

test('resignation flushes and outcome cannot roll back', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 5);
  expect(world.storage().hasPending()).toBe(true);
  await world.send('bob', ResignCrashMatch({}));
  expect(world.storage().hasPending()).toBe(false);
  expect(world.state()?.outcome).toBe('white');
  expect(world.state()?.reason).toBe('resignation');
  expect(await world.savedLog()).toHaveLength(7);
  await world.send('bob', buildChessMove(5));
  await world.send('alice', DrawCrashMatch({}));
  await world.send('alice', ResignCrashMatch({}));
  await world.server().injectCommand({
    id: 'late-flag',
    identity: ROOM_SCHEDULER_IDENTITY,
    payload: FlagCrashMatch({ loser: 'alice' }),
  });
  expect(world.state()?.outcome).toBe('white');
  expect(world.state()?.reason).toBe('resignation');
  expect(world.state()?.rev).toBe(6);
});

test('draw and checkmate flush and resist post-end moves', async () => {
  const drawWorld = await createMatchCrashWorld();
  await startCasual(drawWorld);
  await playPlies(drawWorld, 0, 4);
  expect(drawWorld.storage().hasPending()).toBe(true);
  await drawWorld.send('alice', DrawCrashMatch({}));
  expect(drawWorld.storage().hasPending()).toBe(false);
  expect(drawWorld.state()?.outcome).toBe('draw');
  await drawWorld.send('alice', buildChessMove(4));
  expect(drawWorld.state()?.outcome).toBe('draw');
  expect(drawWorld.state()?.rev).toBe(5);

  const mateWorld = await createMatchCrashWorld();
  await startCasual(mateWorld);
  await playPlies(mateWorld, 0, 4);
  expect(mateWorld.storage().hasPending()).toBe(true);
  await mateWorld.send('alice', buildChessMove(4, 'white'));
  expect(mateWorld.storage().hasPending()).toBe(false);
  expect(mateWorld.state()?.outcome).toBe('white');
  expect(mateWorld.state()?.reason).toBe('checkmate');
  await mateWorld.send('bob', ResignCrashMatch({}));
  expect(mateWorld.state()?.reason).toBe('checkmate');
});

test('server clock ignores backdated ts and flushes timeout', async () => {
  const world = await createMatchCrashWorld();
  await world.connect('alice');
  await world.connect('bob');
  await world.send(
    'alice',
    StartCrashMatch({ whiteMs: 4_000, blackMs: 4_000, timed: true })
  );
  await world.send('alice', buildChessMove(0), { ts: 1 });
  const savedBeforeFlag = await world.savedLog();
  expect(savedBeforeFlag).toHaveLength(2);
  expect(savedBeforeFlag[1]?.ts).toBe(world.clock.now());
  await world.advance(4_000);
  expect(world.storage().hasPending()).toBe(false);
  expect(world.state()?.outcome).toBe('white');
  expect(world.state()?.reason).toBe('timeout');
  await world.send('bob', buildChessMove(1));
  expect(world.state()?.outcome).toBe('white');
  expect(world.state()?.reason).toBe('timeout');
});

test('altered or extra forged returnedEntries are refused', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 4);
  const valid = deviceReturns(world.device('alice'));
  if (valid === null) throw new Error('expected sealed returns');
  const last = valid.entries.at(-1);
  if (last === undefined) throw new Error('expected last entry');
  const altered: ReturnedEntries = {
    ...valid,
    entries: [
      ...valid.entries.slice(0, -1),
      { ...last, ts: (last.ts ?? 0) + 9 },
    ],
  };
  const extra: ReturnedEntries = {
    ...valid,
    ids: [...valid.ids, 'forged-cmd'],
    entries: [...valid.entries, { ...last, seq: last.seq + 1 }],
  };
  await world.crash();
  world.attach('alice');
  await world.sync('alice', { returns: altered });
  await world.sync('alice', { returns: extra });
  expect(world.server().missesEntries).toBe(true);
  expect(
    world.tampers.filter((t) => t.code === 'missing_entries_refused_return')
  ).toHaveLength(2);
  expect(await world.savedLog()).toHaveLength(2);
  await world.connect('bob');
  expect(world.state()?.rev).toBe(4);
  expect(await world.savedLog()).toHaveLength(5);
});

test('truncated returnedEntries fail wire parse or HMAC check', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 4);
  const valid = deviceReturns(world.device('alice'));
  if (valid === null) throw new Error('expected sealed returns');
  const mismatched = {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.sync,
    fromSeq: 2,
    keepsEntries: true,
    returns: { ...valid, entries: valid.entries.slice(0, -1) },
  };
  expect<unknown>(parseClientToServerWire(mismatched)).toEqual({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.sync,
    fromSeq: 2,
    keepsEntries: true,
  });
  const shortened: ReturnedEntries = {
    ...valid,
    ids: valid.ids.slice(0, -1),
    entries: valid.entries.slice(0, -1),
  };
  await world.crash();
  world.attach('alice');
  await world.sync('alice', { returns: shortened });
  expect(world.server().missesEntries).toBe(true);
  expect(world.tampers.at(-1)?.code).toBe('missing_entries_refused_return');
  expect(await world.savedLog()).toHaveLength(2);
});

test('outdated returnedEntries outside tail window are refused', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, MAX_UNSAVED_READ_ENTRIES + 4);
  await world.disconnect('bob');
  const outOfWindow: ReturnedEntries = {
    after: 0,
    ids: ['old-1'],
    seal: 'A'.repeat(43),
    entries: [{ seq: 1, ts: 1, event: buildChessMove(0) }],
  };
  const future = MAX_UNSAVED_READ_ENTRIES + 6;
  const futureAnchor: ReturnedEntries = {
    after: future,
    ids: ['future-1'],
    seal: 'A'.repeat(43),
    entries: [{ seq: future + 1, ts: 1, event: buildChessMove(0) }],
  };
  const beforeLists = world.kv.listCalls.length;
  await world.sync('alice', { returns: outOfWindow });
  await world.sync('alice', { returns: futureAnchor });
  expect(world.kv.listCalls.length).toBe(beforeLists);
  expect(
    world.tampers.filter((t) => t.code === 'take_back_out_of_bounds')
  ).toHaveLength(2);
  expect(world.state()?.rev).toBe(MAX_UNSAVED_READ_ENTRIES + 4);
});

test('wrong-match returnedEntries sealed for another topic fail', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 4);
  const valid = deviceReturns(world.device('alice'));
  if (valid === null) throw new Error('expected sealed returns');
  const wrongTopicSeal = await sealOf(
    unsavedText(OTHER_MATCH_TOPIC, valid),
    'seal-key-1'
  );
  await world.crash();
  world.attach('alice');
  await world.sync('alice', { returns: { ...valid, seal: wrongTopicSeal } });
  expect(world.server().missesEntries).toBe(true);
  expect(world.tampers.at(-1)?.code).toBe('missing_entries_refused_return');
  expect(await world.savedLog()).toHaveLength(2);
});

test('tamper refusal log emits non-PII match.tamper_refused JSON', () => {
  const logged: unknown[][] = [];
  const spy = spyOn(console, 'warn').mockImplementation((...args) => {
    logged.push(args);
  });
  try {
    emitTamperRefusal({
      code: 'missing_entries_refused_return',
      layer: 'room-server',
      reason: 'keeper returned invalid or forged unsaved entries',
    });
    const parsed: unknown = JSON.parse(String(logged[0]?.[0]));
    expect(parsed).toEqual({
      event: 'match.tamper_refused',
      code: 'missing_entries_refused_return',
      layer: 'room-server',
      reason: 'keeper returned invalid or forged unsaved entries',
    });
    expect(JSON.stringify(parsed)).not.toContain('alice');
    expect(JSON.stringify(parsed)).not.toContain('bob');
  } finally {
    spy.mockRestore();
  }
});

test('full-snapshot moves flush under MAX_HELD_BYTES before 120 entries without losing moves', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 1);
  expect(await world.savedLog()).toHaveLength(2);
  await playPlies(world, 1, LEGACY_UNSAVED_ENTRIES);
  expect(await world.savedLog()).toHaveLength(LEGACY_UNSAVED_ENTRIES + 2);
  await playPlies(
    world,
    LEGACY_UNSAVED_ENTRIES + 1,
    MAX_UNSAVED_ENTRIES - LEGACY_UNSAVED_ENTRIES
  );
  expect(world.metrics.rejectedHolds).toBeGreaterThanOrEqual(1);
  expect(world.metrics.maxHeldBytes).toBeLessThanOrEqual(MAX_HELD_BYTES);
  expect(world.metrics.maxAttachmentBytes).toBeLessThanOrEqual(
    MAX_ATTACHMENT_BYTES
  );
  await world.disconnect('bob');
  const saved = await world.savedLog();
  expect(saved).toHaveLength(MAX_UNSAVED_ENTRIES + 2);
  expect(saved.map((e) => e.seq)).toEqual(
    Array.from({ length: MAX_UNSAVED_ENTRIES + 2 }, (_, i) => i + 1)
  );
  expect(world.state()?.rev).toBe(MAX_UNSAVED_ENTRIES + 1);
});

const COMPACT_WHITE_ID = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const COMPACT_BLACK_ID = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const COMPACT_TOPIC = 'chess-match:compact-cap';
const COMPACT_MOVE_TYPE = asKeyword('chess-match/mv');

function createCompactHolders() {
  const metrics = { maxHeldBytes: 0, maxAttachmentBytes: 0, rejectedHolds: 0 };
  let held: HeldEntries | null = null;
  const hold: EntryHolders['hold'] = (next) => {
    const bytes = encodeHeldEntriesV2(next);
    const note = {
      connId: 'conn-alice',
      identityRaw: COMPACT_WHITE_ID,
      clientId: 'client-white',
      moduleName: 'chess-match',
      topic: COMPACT_TOPIC,
      traceparent: null,
      grants: [],
      keepsEntries: true,
      held: { v: 2, bytes },
    };
    const attached = serialize(note).byteLength;
    if (bytes.byteLength > MAX_HELD_BYTES || attached > MAX_ATTACHMENT_BYTES) {
      metrics.rejectedHolds += 1;
      return false;
    }
    metrics.maxHeldBytes = Math.max(metrics.maxHeldBytes, bytes.byteLength);
    metrics.maxAttachmentBytes = Math.max(metrics.maxAttachmentBytes, attached);
    held = structuredClone(next);
    return true;
  };
  const release = () => {
    held = null;
  };
  const getHeld = () => (held === null ? null : structuredClone(held));
  return { metrics, holders: { hold, release, held: getHeld } };
}

function compactEntry(seq: number) {
  const ts = 1_800_000_000_000 + seq * 1_500;
  const even = seq % 2 === 0;
  const id = even ? COMPACT_WHITE_ID : COMPACT_BLACK_ID;
  const clientId = even ? 'client-white' : 'client-black';
  const clock = [300_000 - seq * 1_000, 300_000 - seq * 800, ts];
  const payload = [2, even ? 'e2e4' : 'e7e5', clock];
  return {
    seq,
    ts,
    actor: { id, clientId },
    event: { type: COMPACT_MOVE_TYPE, payload },
  };
}

function expectCompactWithinCaps(metrics: {
  maxHeldBytes: number;
  maxAttachmentBytes: number;
  rejectedHolds: number;
}) {
  expect(metrics.rejectedHolds).toBe(0);
  expect(metrics.maxHeldBytes).toBeLessThanOrEqual(MAX_HELD_BYTES);
  expect(metrics.maxAttachmentBytes).toBeLessThanOrEqual(MAX_ATTACHMENT_BYTES);
}

test('compact moves hold MAX_UNSAVED_ENTRIES (120) under 12k B and flush on entry 121', async () => {
  const kv = new TransactionalKv();
  const { holders, metrics } = createCompactHolders();
  const opts = { holders, createKey: () => 'seal-key-compact' };
  const storage = new DurableObjectRoomStorage(kv, undefined, opts);
  const cmdId = (seq: number) =>
    `7c9e6679-7425-40de-944b-${seq.toString(16).padStart(12, '0')}`;
  const readSaved = () =>
    new DurableObjectRoomStorage(kv).loadEventsAfter(COMPACT_TOPIC, 0);
  const commit = (seq: number, mayWait: boolean) =>
    storage.commitCommands(
      COMPACT_TOPIC,
      [{ commandId: cmdId(seq), entries: [compactEntry(seq)] }],
      { mayWait }
    );
  await commit(1, false);
  await commit(2, true);
  expect(await readSaved()).toHaveLength(2);
  for (let seq = 3; seq <= MAX_UNSAVED_ENTRIES + 2; seq += 1)
    await commit(seq, true);
  expect(storage.hasPending()).toBe(true);
  expect(await readSaved()).toHaveLength(2);
  expectCompactWithinCaps(metrics);
  await commit(MAX_UNSAVED_ENTRIES + 3, true);
  expect(await readSaved()).toHaveLength(MAX_UNSAVED_ENTRIES + 3);
  expectCompactWithinCaps(metrics);
});

test('UTF-8 cap (12k B) flushes multi-byte below 16k B', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 1);
  const emojiNote = '♟'.repeat(2_000);
  await world.send('bob', buildChessMove(1, 'ongoing', emojiNote));
  expect(world.storage().hasPending()).toBe(true);
  await world.send('alice', buildChessMove(2, 'ongoing', emojiNote));
  expect(world.metrics.rejectedHolds).toBeGreaterThanOrEqual(1);
  expect(world.metrics.maxHeldBytes).toBeLessThanOrEqual(MAX_HELD_BYTES);
  expect(world.metrics.maxAttachmentBytes).toBeLessThanOrEqual(
    MAX_ATTACHMENT_BYTES
  );
  expect(await world.savedLog()).toHaveLength(4);
});
