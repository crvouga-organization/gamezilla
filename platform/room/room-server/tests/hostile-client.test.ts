import { expect, test } from 'bun:test';
import { createMessageNamespace } from '@platform/message-shared/message';
import type {
  RoomConnection,
  RoomTamperRefusal,
} from '@platform/room-shared/room-server-types';
import type {
  CommandDedupOutcome,
  RoomStorage,
} from '@platform/room-shared/server-core-storage';
import {
  isReservedRoomIdentity,
  ROOM_WITHDRAWN_IDENTITY,
} from '@platform/room-shared/service-identity';
import type { LogEntry, RoomState } from '@platform/room-shared/types';
import {
  assertRoomModuleName,
  ROOM_ERROR_TYPE,
} from '@platform/room-shared/types';
import {
  MAX_UNSAVED_READ_ENTRIES,
  type ReturnedEntries,
  type UnsavedStore,
} from '@platform/room-shared/unsaved';
import {
  parseClientToServerWire,
  parseServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { MissingEntries } from '../src/missing-entries';
import { RoomServer } from '../src/room-server';
import {
  commandRefusals,
  MAX_PERSISTED_REFUSALS_PER_ROOM,
  MAX_REFUSALS_PER_CONNECTION,
  processRoomCommand,
} from '../src/room-server-command';
import { receiveRoomSignal } from '../src/room-server-signals';
import { takeBackEntries } from '../src/room-server-unsaved';

const JUDGES_WAIT_MS = 10 * 60_000;

const ns = createMessageNamespace('hostile');
const Move = ns('move', (v): v is { readonly n: number } => {
  return typeof v === 'object' && v !== null && 'n' in v;
});

function memoryStorage(overrides: Partial<RoomStorage> = {}) {
  const entries: LogEntry[] = [];
  const dedup = new Map<string, CommandDedupOutcome>();
  const store: RoomStorage & {
    readonly entries: LogEntry[];
    putDedupCalls: number;
  } = {
    entries,
    putDedupCalls: 0,
    loadLiveState: async () => null,
    replaceLiveState: async () => false,
    eraseIdentity: async () => {},
    loadEventsAfter: async (_topic: string, afterSeq: number) =>
      entries.filter((e) => e.seq > afterSeq),
    getLastSeq: async () => entries.at(-1)?.seq ?? 0,
    commitCommand: async (_topic, commandId, added) => {
      entries.push(...added);
      dedup.set(commandId, { kind: 'committed', entries: added });
    },
    getDedupOutcome: async (_topic, commandId) => dedup.get(commandId) ?? null,
    putDedupOutcome: async (_topic, commandId, outcome) => {
      store.putDedupCalls += 1;
      dedup.set(commandId, outcome);
    },
    ...overrides,
  };
  return store;
}

function makeManualTimers() {
  let nextId = 0;
  const tasks = new Map<number, { at: number; fn: () => void }>();
  const handles = new WeakMap<object, number>();
  let now = 0;
  return {
    now: () => now,
    advance(ms: number) {
      now += ms;
      for (const [id, task] of [...tasks.entries()]) {
        if (task.at <= now) {
          tasks.delete(id);
          task.fn();
        }
      }
    },
    activeCount: () => tasks.size,
    timers: {
      setTimeout(fn: () => void, ms: number) {
        const id = ++nextId;
        const handle = new Object();
        handles.set(handle, id);
        tasks.set(id, { at: now + ms, fn });
        return handle;
      },
      clearTimeout(handle: unknown) {
        if (typeof handle === 'object' && handle !== null) {
          const id = handles.get(handle);
          if (id !== undefined) tasks.delete(id);
        }
      },
      setInterval: () => new Object(),
      clearInterval: () => {},
    },
  };
}

function makeConnection(
  id: string,
  actorId: string,
  options: Partial<RoomConnection> = {}
) {
  const sent: unknown[] = [];
  const closed: {
    code?: number | undefined;
    reason?: string | undefined;
  }[] = [];
  const conn: RoomConnection = {
    id,
    actor: { id: actorId, clientId: `client-${id}` },
    grants: [],
    view: { mode: 'full' },
    send: (frame) => {
      sent.push(frame);
    },
    close: (code, reason) => {
      closed.push({ code, reason });
    },
    ...options,
  };
  return { conn, sent, closed };
}

test('RT-03: repeated hear() never extends patience and invalid returns never mark keeper back', async () => {
  const manual = makeManualTimers();
  const tampers: RoomTamperRefusal[] = [];
  let settled = false;
  const store: UnsavedStore = {
    read: async () => null,
    save: async () => {},
    takeBack: async () => 'refused',
    missingSince: async () => 0,
    settle: async () => {},
  };
  const missing = new MissingEntries({
    store,
    topic: 'chess-match:g1',
    keepers: () => ['alice', 'bob'],
    now: manual.now,
    timers: manual.timers,
    outOfPatience: () => {
      settled = true;
    },
    onTamper: (event) => tampers.push(event),
  });
  await missing.look();
  expect(missing.hear('alice', { keepsEntries: true, returned: null })).toEqual(
    { isEverythingBack: false }
  );
  expect(
    missing.hear('bob', { keepsEntries: true, returned: 'refused' })
  ).toEqual({ isEverythingBack: false });
  expect(manual.activeCount()).toBe(0);
  expect(tampers.map((t) => t.code)).toEqual([
    'missing_entries_unvalidated_return',
    'missing_entries_refused_return',
  ]);
  missing.hear('alice', { keepsEntries: true, returned: 'known' });
  manual.advance(9_000);
  expect(settled).toBe(false);
  missing.hear('alice', { keepsEntries: true, returned: 'known' });
  missing.hear('bob', { keepsEntries: false, returned: null });
  manual.advance(1_000);
  expect(settled).toBe(true);
  expect(
    tampers.some((t) => t.code === 'missing_entries_patience_already_armed')
  ).toBe(true);
});

test('RT-03: untilJudgeable enforces hard JUDGES_WAIT_MS cap', async () => {
  const manual = makeManualTimers();
  const store: UnsavedStore = {
    read: async () => null,
    save: async () => {},
    takeBack: async () => 'known',
    missingSince: async () => 0,
    settle: async () => {},
  };
  const missing = new MissingEntries({
    store,
    topic: 'chess-match:g2',
    keepers: () => ['alice', 'bob'],
    now: manual.now,
    timers: manual.timers,
    outOfPatience: () => {},
  });
  await missing.look();
  manual.advance(JUDGES_WAIT_MS - 1_000);
  missing.hear('alice', { keepsEntries: true, returned: 'known' });
  manual.advance(1_000);
  await missing.untilJudgeable();
  expect(manual.now()).toBe(JUDGES_WAIT_MS);
  expect(manual.activeCount()).toBe(0);
});

test('RT-08: takeBackEntries refuses out-of-window after before touching storage', async () => {
  let storeCalled = false;
  const tampers: RoomTamperRefusal[] = [];
  const store: UnsavedStore = {
    read: async () => null,
    save: async () => {},
    takeBack: async () => {
      storeCalled = true;
      return 'known';
    },
    missingSince: async () => null,
    settle: async () => {},
  };
  const returned: ReturnedEntries = {
    after: 0,
    ids: ['c1'],
    seal: 'abc',
    entries: [{ seq: 1, event: Move({ n: 1 }), ts: 1 }],
  };
  const outcome = await takeBackEntries(returned, {
    store,
    topic: 'chess-match:g3',
    lastSeq: MAX_UNSAVED_READ_ENTRIES + 1,
    restoreWith: async () => {},
    onTamper: (e) => tampers.push(e),
  });
  expect(outcome).toBe('refused');
  expect(storeCalled).toBe(false);
  expect(tampers[0]?.code).toBe('take_back_out_of_bounds');
});

test('RT-08: commandRefusals bounds persisted refusal writes per room and per connection', async () => {
  const storage = memoryStorage();
  const tampers: RoomTamperRefusal[] = [];
  const refuse = commandRefusals(
    storage,
    'chess-match:g4',
    { lastSeq: 5 },
    (e) => tampers.push(e)
  );
  for (let i = 0; i < MAX_PERSISTED_REFUSALS_PER_ROOM + 25; i += 1) {
    await refuse(
      `bad-${String(i)}`,
      { type: ROOM_ERROR_TYPE.conflict, reason: 'nope' },
      null,
      'alice'
    )();
  }
  expect(storage.putDedupCalls).toBe(MAX_PERSISTED_REFUSALS_PER_ROOM);
  expect(tampers.some((t) => t.code === 'refusal_cap_reached')).toBe(true);

  const connStorage = memoryStorage();
  const connRefuse = commandRefusals(connStorage, 'chess-match:g5', {
    lastSeq: 5,
  });
  const { conn } = makeConnection('c1', 'mallory');
  const connections = new Map<string, RoomConnection>([[conn.id, conn]]);
  for (let i = 0; i < MAX_REFUSALS_PER_CONNECTION + 10; i += 1) {
    await processRoomCommand({
      connection: conn,
      connections,
      storage: connStorage,
      topic: 'chess-match:g5',
      parsed: { id: `spam-${String(i)}`, ts: 1, payload: Move({ n: i }) },
      now: () => 1_000,
      view: () => (e) => e,
      authorize: async () => null,
      handle: () => ({
        ok: false,
        error: { type: ROOM_ERROR_TYPE.conflict, reason: 'bad move' },
      }),
      reject: (...args) => connRefuse(...args)(),
      commit: async () => {},
    });
  }
  expect(connStorage.putDedupCalls).toBe(MAX_REFUSALS_PER_CONNECTION);
});

test('RT-12: sync and signal close expired session-until sockets with 4001', async () => {
  const tampers: RoomTamperRefusal[] = [];
  const server = new RoomServer({
    topic: 'chess-match:exp',
    storage: memoryStorage(),
    clock: { now: () => 5_000 },
    onTamper: (e) => tampers.push(e),
    module: {
      name: assertRoomModuleName('chess-match'),
      initial: (): RoomState => ({}),
      decide: () => ({ ok: true, events: [Move({ n: 1 })] }),
      reduce: (s) => s,
      hash: () => 'h',
      effects: { recover: () => [], handlers: [] },
      connections: {},
    },
  });
  await server.ready;
  const syncUser = makeConnection('s1', 'alice', {
    grants: ['session-until:4999'],
  });
  const peer = server.attach({
    id: syncUser.conn.id,
    actor: syncUser.conn.actor,
    send: syncUser.conn.send,
    grants: syncUser.conn.grants,
    ...(syncUser.conn.close === undefined
      ? {}
      : { close: syncUser.conn.close }),
  });
  await peer.receive({ v: WIRE_VERSION, kind: 'sync', fromSeq: 0 });
  expect(syncUser.closed[0]?.code).toBe(4001);
  expect(server.hasConnection('s1')).toBe(false);

  const sigUser = makeConnection('s2', 'bob', {
    grants: ['session-until:4000'],
  });
  const connections = new Map([[sigUser.conn.id, sigUser.conn]]);
  await receiveRoomSignal({
    connections,
    connection: sigUser.conn,
    command: { id: 'sig-1', ts: 1, payload: Move({ n: 1 }) },
    identity: 'bob',
    now: () => 5_000,
    authorize: async () => null,
    handler: undefined,
    onTamper: (e) => tampers.push(e),
  });
  expect(sigUser.closed[0]?.code).toBe(4001);
  expect(connections.has('s2')).toBe(false);
  expect(
    tampers.filter((t) => t.code === 'session_expired_socket').length
  ).toBeGreaterThanOrEqual(2);
});

test('RT-16 and RT-17: wire rejects non-safe-int seq and bad signal ids; withdrawn is reserved', () => {
  const syncCases = [
    { v: WIRE_VERSION, kind: 'sync', fromSeq: 1.2 },
    { v: WIRE_VERSION, kind: 'sync', fromSeq: 1e308 },
    {
      v: WIRE_VERSION,
      kind: 'signal',
      id: 'room:forged',
      ts: 1,
      payload: Move({ n: 1 }),
    },
    {
      v: WIRE_VERSION,
      kind: 'signal',
      id: 'signal:nested:id',
      ts: 1,
      payload: Move({ n: 1 }),
    },
    {
      v: WIRE_VERSION,
      kind: 'signal',
      id: 'signal:',
      ts: 1,
      payload: Move({ n: 1 }),
    },
  ];
  for (const frame of syncCases)
    expect(parseClientToServerWire(frame)).toBeNull();
  expect(
    parseClientToServerWire({
      v: WIRE_VERSION,
      kind: 'signal',
      id: 'signal:valid-id',
      ts: 1,
      payload: Move({ n: 1 }),
    })
  ).not.toBeNull();
  expect(
    parseServerToClientWire({
      v: WIRE_VERSION,
      kind: 'welcome',
      fromSeq: 0,
      lastSeq: 1,
      entries: [{ seq: 1.5, event: Move({ n: 1 }), ts: 1 }],
    })
  ).toBeNull();
  expect(isReservedRoomIdentity(ROOM_WITHDRAWN_IDENTITY)).toBe(true);
  expect(isReservedRoomIdentity('withdrawn')).toBe(true);
});

test('RT-18: committed LogEntry.ts strictly uses server clock', async () => {
  const storage = memoryStorage();
  const server = new RoomServer({
    topic: 'chess-match:clock',
    storage,
    clock: { now: () => 50_000 },
    module: {
      name: assertRoomModuleName('chess-match'),
      initial: (): RoomState => ({}),
      decide: () => ({ ok: true, events: [Move({ n: 1 })] }),
      reduce: (s) => s,
      hash: () => 'h',
      effects: { recover: () => [], handlers: [] },
      connections: {},
    },
  });
  await server.ready;
  const user = makeConnection('u1', 'alice');
  const peer = server.attach({
    id: user.conn.id,
    actor: user.conn.actor,
    send: user.conn.send,
  });
  await peer.receive({
    v: WIRE_VERSION,
    kind: 'command',
    id: 'backdated-1',
    ts: 1,
    waitedMs: 49_000,
    payload: Move({ n: 1 }),
  });
  expect(storage.entries).toHaveLength(1);
  expect(storage.entries[0]?.ts).toBe(50_000);
});
