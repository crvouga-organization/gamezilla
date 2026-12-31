import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createMessageNamespace } from '@platform/message-shared/message';
import { defineRoom } from '@platform/room-shared/module';
import type { RoomConnection } from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  LogEntry,
  RoomPresenceDetails,
} from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { RoomServer } from '../src/room-server';
import { RoomPresenceSync } from '../src/room-server-presence';

const ns = createMessageNamespace('presence-test');
const Note = ns(
  'note',
  (value): value is { readonly tag: string } =>
    typeof value === 'object' && value !== null && 'tag' in value
);

function memoryStorage(): RoomStorage {
  const entries: LogEntry[] = [];
  return {
    loadLiveState: async () => null,
    replaceLiveState: async () => false,
    eraseIdentity: async () => {},
    loadEventsAfter: async (_topic, afterSeq) =>
      entries.filter((entry) => entry.seq > afterSeq),
    getLastSeq: async () => entries.at(-1)?.seq ?? 0,
    commitCommand: async (_topic, _commandId, next) => {
      for (const entry of next) entries.push(entry);
    },
    getDedupOutcome: async () => null,
    putDedupOutcome: async () => {},
  };
}

function makeRoom(
  observed: RoomPresenceDetails[],
  startMs = 1_000,
  view?: (
    grants: readonly string[]
  ) =>
    | { readonly mode: 'full' }
    | { readonly mode: 'presence'; readonly reason: string }
) {
  const { clock } = createHarnessClock({ startMs });
  const module = defineRoom({
    name: 'presence-test',
    initial: () => ({}),
    decide: (_state, command) => ({
      ok: true,
      events: Note.is(command.payload) ? [command.payload] : [],
    }),
    reduce: (state) => state,
    connections: {
      ...(view === undefined ? {} : { view }),
      presenceCommand(_state, _present, ...rest) {
        const details = rest[2];
        if (details !== undefined) observed.push(details);
        return null;
      },
    },
  });
  const server = new RoomServer({
    topic: 'presence-test:1',
    module,
    storage: memoryStorage(),
    clock,
  });
  return { server, clock };
}

test('preserves valid connectedAt, stamps fresh attaches, and leaves silent missing undefined', async () => {
  const observed: RoomPresenceDetails[] = [];
  const { server, clock } = makeRoom(observed, 1_000);
  await server.ready;

  server.attach({
    id: 'alice-1',
    actor: { id: 'alice', clientId: 'a1' },
    send: () => {},
  });
  clock.advance(2_000);
  server.attach({
    id: 'bob-1',
    actor: { id: 'bob', clientId: 'b1' },
    connectedAt: 500,
    send: () => {},
  });
  clock.advance(2_000);
  server.attach({
    id: 'carol-1',
    actor: { id: 'carol', clientId: 'c1' },
    silent: true,
    send: () => {},
  });
  server.broadcastRoster();
  await server.readCommittedState();

  expect(observed.at(-1)).toEqual({
    departed: [],
    connectedAt: { alice: 1_000, bob: 500, carol: 5_000 },
  });
});

test('ignores spectator departures and records disconnectActor departures', async () => {
  const observed: RoomPresenceDetails[] = [];
  const { server } = makeRoom(observed, 1_000, (grants) =>
    grants.includes('play')
      ? { mode: 'full' }
      : { mode: 'presence', reason: 'watch' }
  );
  await server.ready;

  server.attach({
    id: 'alice-1',
    actor: { id: 'alice', clientId: 'a1' },
    grants: ['play'],
    send: () => {},
  });
  server.attach({
    id: 'spec-1',
    actor: { id: 'carol', clientId: 'c1' },
    grants: [],
    send: () => {},
  });
  await server.readCommittedState();
  const countBefore = observed.length;

  server.detach('spec-1');
  await server.readCommittedState();
  expect(observed.length).toBe(countBefore);

  server.disconnectActor('alice');
  await server.readCommittedState();
  expect(observed.at(-1)?.departed).toEqual(['alice']);
});

type CloseRecord = { code?: number | undefined; reason?: string | undefined };

function attachExpiringActors(server: ReturnType<typeof makeRoom>['server']) {
  const bobCloses: CloseRecord[] = [];
  const carolCloses: CloseRecord[] = [];
  const alice = server.attach({
    id: 'alice-1',
    actor: { id: 'alice', clientId: 'a1' },
    send: () => {},
  });
  server.attach({
    id: 'bob-1',
    actor: { id: 'bob', clientId: 'b1' },
    grants: ['session-until:2000'],
    send: () => {},
    close: (code, reason) => bobCloses.push({ code, reason }),
  });
  const carol = server.attach({
    id: 'carol-1',
    actor: { id: 'carol', clientId: 'c1' },
    grants: ['session-until:3000'],
    send: () => {},
    close: (code, reason) => carolCloses.push({ code, reason }),
  });
  return { alice, carol, bobCloses, carolCloses };
}

describe('RoomServer ephemeral presence: session expiry', () => {
  test('evicts expired live connections on publish and sync and notes departed', async () => {
    const observed: RoomPresenceDetails[] = [];
    const { server, clock } = makeRoom(observed, 1_000);
    await server.ready;
    const { alice, carol, bobCloses, carolCloses } =
      attachExpiringActors(server);
    await server.readCommittedState();

    clock.advance(1_500);
    await alice.receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: 'c1',
      ts: clock.now(),
      payload: Note({ tag: 'tick' }),
    });
    await server.readCommittedState();
    expect(bobCloses).toEqual([{ code: 4001, reason: 'session expired' }]);
    expect(observed.some((d) => d.departed.includes('bob'))).toBe(true);

    clock.advance(1_000);
    await carol.receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.sync,
      fromSeq: 0,
    });
    await server.readCommittedState();
    expect(carolCloses).toEqual([{ code: 4001, reason: 'session expired' }]);
    expect(observed.some((d) => d.departed.includes('carol'))).toBe(true);
  });
});

function initialPair(): RoomConnection[] {
  return [
    {
      id: 'a1',
      actor: { id: 'alice', clientId: 'd1' },
      grants: [],
      view: { mode: 'full' },
      connectedAt: 100,
      send: () => {},
    },
    {
      id: 'b1',
      actor: { id: 'bob', clientId: 'd2' },
      grants: [],
      view: { mode: 'full' },
      connectedAt: 200,
      send: () => {},
    },
  ];
}

function createQueue() {
  let pending = Promise.resolve();
  return {
    enqueue: (work: () => Promise<void>) => {
      const next = pending.then(work);
      pending = next.then(
        () => {},
        () => {}
      );
      return next;
    },
    awaitPending: () => pending,
  };
}

function createRetryHarness() {
  let connections = initialPair();
  let nowMs = 1_000;
  let calls = 0;
  const seen: RoomPresenceDetails[] = [];
  let releaseInject: (() => void) | undefined;
  const queue = createQueue();
  const sync = new RoomPresenceSync({
    module: {
      presenceCommand: (_state, _present, ...rest) => {
        const details = rest[2];
        if (details !== undefined) seen.push(details);
        return Note({ tag: 'presence' });
      },
    },
    state: () => ({}),
    roster: () => connections.map((c) => c.actor),
    participatingConnections: () => connections,
    now: () => nowMs,
    identity: 'presence',
    enqueue: queue.enqueue,
    inject: async () => {
      calls += 1;
      if (calls === 1) throw new Error('transient');
      if (calls === 2) {
        await new Promise<void>((resolve) => {
          releaseInject = resolve;
        });
      }
      return { ok: true, state: {} };
    },
  });
  return {
    sync,
    seen,
    getCalls: () => calls,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    setConnections: (next: RoomConnection[]) => {
      connections = next;
    },
    getConnections: () => connections,
    release: () => releaseInject?.(),
    awaitPending: queue.awaitPending,
  };
}

test('retains pendingDeparted on transient inject failure and preserves concurrent disconnects', async () => {
  const h = createRetryHarness();
  h.setConnections(h.getConnections().filter((c) => c.actor.id !== 'bob'));
  h.sync.noteDeparted('bob');
  h.sync.note();
  await h.awaitPending();
  expect(h.seen).toEqual([{ departed: ['bob'], connectedAt: { alice: 100 } }]);

  h.setNow(2_000);
  h.sync.note();
  await Promise.resolve();
  await Promise.resolve();
  expect(h.getCalls()).toBe(2);

  h.setConnections([]);
  h.sync.noteDeparted('alice');
  h.sync.note();
  h.release();
  await h.awaitPending();

  expect(h.seen).toEqual([
    { departed: ['bob'], connectedAt: { alice: 100 } },
    { departed: ['bob'], connectedAt: { alice: 100 } },
    { departed: ['alice'], connectedAt: {} },
  ]);
});

test('clears pendingDeparted when knowsItsPeople is false or on startOver', async () => {
  let known = false;
  const seen: RoomPresenceDetails[] = [];
  const queue = createQueue();
  const sync = new RoomPresenceSync({
    module: {
      knowsItsPeople: () => known,
      presenceCommand: (_state, _present, ...rest) => {
        const details = rest[2];
        if (details !== undefined) seen.push(details);
        return null;
      },
    },
    state: () => ({}),
    roster: () => [],
    participatingConnections: () => [],
    now: () => 5_000,
    identity: 'presence',
    enqueue: queue.enqueue,
    inject: async () => ({ ok: true, state: {} }),
  });

  sync.noteDeparted('bob');
  sync.note();
  await queue.awaitPending();
  known = true;
  sync.noteIfOwed();
  await queue.awaitPending();
  expect(seen).toEqual([]);

  sync.noteDeparted('alice');
  sync.startOver();
  await queue.awaitPending();
  expect(seen).toEqual([]);
});

test('publishes presence sync when clock returns a fractional millisecond timestamp', async () => {
  const injectedIds: string[] = [];
  const queue = createQueue();
  const fractionalNow = 1000 / 60;
  const sync = new RoomPresenceSync({
    module: {
      presenceCommand: () => Note({ tag: 'tick' }),
    },
    state: () => ({}),
    roster: () => [],
    participatingConnections: () => [],
    now: () => fractionalNow,
    identity: 'presence',
    enqueue: queue.enqueue,
    inject: async ({ id }) => {
      injectedIds.push(id);
      return { ok: true, state: {} };
    },
  });

  sync.noteDeparted('bob');
  sync.note();
  await queue.awaitPending();
  expect(injectedIds).toEqual([`presence:${String(fractionalNow)}:1`]);
});
