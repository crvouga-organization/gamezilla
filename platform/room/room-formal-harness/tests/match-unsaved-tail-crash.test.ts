import { expect, spyOn, test } from 'bun:test';
import { sealOf } from '@platform/room-adapter-durable-object-shared/seal';
import { ROOM_SCHEDULER_IDENTITY } from '@platform/room-shared/builtin';
import { emitTamperRefusal } from '@platform/room-shared/room-server-types';
import {
  MAX_UNSAVED_ENTRIES,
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
  deviceReturns,
  DrawCrashMatch,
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

test('asymmetric DO crash recovers single-player move', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 4);
  world.device('bob').dropIncoming = true;
  await world.send('alice', buildChessMove(4));
  expect(world.device('alice').log).toHaveLength(6);
  expect(world.device('bob').log).toHaveLength(5);
  world.device('bob').dropIncoming = false;
  await world.crash();
  await world.connect('bob');
  await world.advance(5_000);
  expect(world.server().missesEntries).toBe(true);
  await world.connect('alice');
  expect(world.server().missesEntries).toBe(false);
  expect(world.state()?.rev).toBe(5);
  expect(await world.savedLog()).toHaveLength(6);
  expect(world.device('bob').log).toHaveLength(6);
});

test('one player disconnecting mid-match flushes held entries', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  await playPlies(world, 0, 7);
  expect(world.storage().hasPending()).toBe(true);
  // Start (seq 1) + key-arming anchor ply 0 (seq 2) persisted before tail.
  expect(await world.savedLog()).toHaveLength(2);
  await world.disconnect('bob');
  expect(world.storage().hasPending()).toBe(false);
  expect(await world.savedLog()).toHaveLength(8);
  await world.send('alice', buildChessMove(7));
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
  // Timed moves emit ScheduleEffect, so mayWaitToBeSaved commits synchronously.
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
  expect(parseClientToServerWire(mismatched)).toBeNull();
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
  await playPlies(world, 0, 24);
  await world.disconnect('bob');
  const outOfWindow: ReturnedEntries = {
    after: 0,
    ids: ['old-1'],
    seal: 'A'.repeat(43),
    entries: [{ seq: 1, ts: 1, event: buildChessMove(0) }],
  };
  const futureAnchor: ReturnedEntries = {
    after: 99,
    ids: ['future-1'],
    seal: 'A'.repeat(43),
    entries: [{ seq: 100, ts: 1, event: buildChessMove(0) }],
  };
  const beforeLists = world.kv.listCalls.length;
  await world.sync('alice', { returns: outOfWindow });
  await world.sync('alice', { returns: futureAnchor });
  expect(world.kv.listCalls.length).toBe(beforeLists);
  expect(
    world.tampers.filter((t) => t.code === 'take_back_out_of_bounds')
  ).toHaveLength(2);
  expect(world.state()?.rev).toBe(24);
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

test('MAX_UNSAVED_ENTRIES (20) flushes on entry 21', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  // Ply 0 (seq 2) creates the seal key and writes the anchor row.
  await playPlies(world, 0, 1);
  expect(await world.savedLog()).toHaveLength(2);
  // Plies 1..20 (seqs 3..22) fill all 20 unsaved tail slots.
  await playPlies(world, 1, MAX_UNSAVED_ENTRIES);
  expect(world.storage().hasPending()).toBe(true);
  expect(await world.savedLog()).toHaveLength(2);
  // Ply 21 (seq 23) overflows MAX_UNSAVED_ENTRIES and flushes cleanly.
  await playPlies(world, MAX_UNSAVED_ENTRIES + 1, 1);
  expect(await world.savedLog()).toHaveLength(MAX_UNSAVED_ENTRIES + 3);
  expect(world.state()?.rev).toBe(MAX_UNSAVED_ENTRIES + 2);
  expect(world.metrics.maxHeldBytes).toBeLessThanOrEqual(MAX_HELD_BYTES);
  expect(world.metrics.maxAttachmentBytes).toBeLessThanOrEqual(
    MAX_ATTACHMENT_BYTES
  );
});

test('UTF-8 cap (12k B) flushes multi-byte below 16k B', async () => {
  const world = await createMatchCrashWorld();
  await startCasual(world);
  // Ply 0 arms the seal key before multi-byte entries enter the tail.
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
