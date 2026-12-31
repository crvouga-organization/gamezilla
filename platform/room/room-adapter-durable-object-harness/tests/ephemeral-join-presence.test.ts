import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createMessageNamespace } from '@platform/message-shared/message';
import { createDurableObjectAdapter } from '@platform/room-adapter-durable-object-server/adapter';
import {
  readConnectedAt,
  readRoomSocketAttachment,
  writeRoomSocketAttachment,
} from '@platform/room-adapter-durable-object-shared/socket-attachment';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import { defineRoom } from '@platform/room-shared/module';
import type {
  RoomPresenceDetails,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { whilePairIs } from './dialled-line';
import { fakeHibernatableSocket, type SocketClose } from './fake-socket';
import { MemoryKv } from './memory-kv';

const PRESENCE_KEY = asKeyword('ephemeral/presence');
const ns = createMessageNamespace('ephemeral');

type PresenceEntry = { readonly here: boolean; readonly since: number };
type PresenceMap = Record<string, PresenceEntry>;
type CommandPayload = {
  readonly present: readonly string[];
  readonly departed: readonly string[];
  readonly connectedAt: Readonly<Record<string, number>>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const isPresenceMap = (value: unknown): value is PresenceMap => isRecord(value);
const isCommandPayload = (value: unknown): value is CommandPayload =>
  isRecord(value) &&
  Array.isArray(value['present']) &&
  Array.isArray(value['departed']) &&
  isRecord(value['connectedAt']);

const People = ns('people', isCommandPayload);
const Noted = ns('noted', isPresenceMap);

function validStamp(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function readPresence(state: RoomState): PresenceMap {
  const value = state[PRESENCE_KEY];
  return isPresenceMap(value) ? value : {};
}

type StepOutcome = {
  readonly entry?: PresenceEntry;
  readonly changed: boolean;
  readonly away: boolean;
  readonly ephemeral: boolean;
};

function stepPresence(
  was: PresenceEntry | undefined,
  here: boolean,
  departed: boolean,
  nowMs: number
): StepOutcome {
  if (was === undefined) {
    if (here) return { changed: false, away: false, ephemeral: true };
    if (!departed) return { changed: false, away: false, ephemeral: false };
    return {
      entry: { here: false, since: nowMs },
      changed: true,
      away: true,
      ephemeral: false,
    };
  }
  if (was.here === here) {
    return { entry: was, changed: false, away: !here, ephemeral: false };
  }
  return {
    entry: { here, since: nowMs },
    changed: true,
    away: !here,
    ephemeral: false,
  };
}

function computeNextPresence(
  before: PresenceMap,
  present: readonly string[],
  details: RoomPresenceDetails | undefined,
  nowMs: number
): PresenceMap | null {
  const departed = new Set(details?.departed ?? []);
  const after: PresenceMap = {};
  const ephemeral: string[] = [];
  let changed = false;
  let anyAway = false;
  for (const person of ['alice', 'bob']) {
    const step = stepPresence(
      before[person],
      present.includes(person),
      departed.has(person),
      nowMs
    );
    if (step.entry !== undefined) after[person] = step.entry;
    if (step.changed) changed = true;
    if (step.away) anyAway = true;
    if (step.ephemeral) ephemeral.push(person);
  }
  if (anyAway) {
    for (const person of ephemeral) {
      after[person] = {
        here: true,
        since: validStamp(details?.connectedAt[person], nowMs),
      };
      changed = true;
    }
  }
  return changed ? after : null;
}

const ephemeralModule = defineRoom({
  name: 'ephemeral-room',
  initial: () => ({}),
  decide(state, command, identity) {
    if (identity !== ROOM_PRESENCE_IDENTITY || !People.is(command.payload))
      return { ok: true, events: [] };
    const { present, departed, connectedAt } = command.payload.payload;
    const next = computeNextPresence(
      readPresence(state),
      present,
      { departed, connectedAt },
      command.ts
    );
    return { ok: true, events: next === null ? [] : [Noted(next)] };
  },
  reduce(state, event) {
    return Noted.is(event)
      ? { ...state, [PRESENCE_KEY]: event.payload }
      : state;
  },
  connections: {
    presenceCommand(state, present, ...rest) {
      const details = rest[2];
      const next = computeNextPresence(
        readPresence(state),
        present,
        details,
        0
      );
      return next === null
        ? null
        : People({
            present,
            departed: details?.departed ?? [],
            connectedAt: details?.connectedAt ?? {},
          });
    },
  },
});

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((done) => {
    setImmediate(done);
  });
}

type TrackedSocket = {
  readonly ws: WebSocket;
  readonly tags: string[];
  readonly sent: unknown[];
  readonly closed: SocketClose[];
  readonly getAttachment: () => unknown;
  readonly setAttachment: (next: unknown) => void;
};

function makeTrackedSocket(attachment: unknown = null): TrackedSocket {
  let saved: unknown = attachment;
  const sent: unknown[] = [];
  const closed: SocketClose[] = [];
  const ws = fakeHibernatableSocket(null, sent, closed);
  const getAttachment = () => saved;
  const setAttachment = (next: unknown) => {
    saved = next;
  };
  Object.defineProperty(ws, 'deserializeAttachment', { value: getAttachment });
  Object.defineProperty(ws, 'serializeAttachment', { value: setAttachment });
  return { ws, tags: [], sent, closed, getAttachment, setAttachment };
}

function readSavedPresence(kv: MemoryKv): PresenceMap[] {
  const out: PresenceMap[] = [];
  for (const [key, value] of kv.values.entries()) {
    if ((!key.includes('.e.') && !key.endsWith('.log')) || !isRecord(value))
      continue;
    const rows = Array.isArray(value['_batch']) ? value['_batch'] : [value];
    for (const row of rows) {
      const event = isRecord(row) ? row['event'] : undefined;
      if (isRecord(event) && isPresenceMap(event['payload'])) {
        out.push(event['payload']);
      }
    }
  }
  return out;
}

function createDoState(kv: MemoryKv, sockets: Set<TrackedSocket>) {
  const state: DurableObjectInstanceState = {
    storage: kv,
    acceptWebSocket: (ws, tags = []) => {
      const found = [...sockets].find((item) => item.ws === ws);
      if (found !== undefined) found.tags.push(...tags);
    },
    getWebSockets: (tag) =>
      [...sockets]
        .filter((item) =>
          tag === undefined ? item.tags.length > 0 : item.tags.includes(tag)
        )
        .map((item) => item.ws),
    blockConcurrencyWhile: (work) => work(),
    waitUntil: () => undefined,
  };
  return state;
}

async function openRigSocket(
  instance: { fetch(request: Request): Promise<Response> },
  sockets: Set<TrackedSocket>,
  actor: { readonly identity: string; readonly clientId: string },
  extra: { headers?: Record<string, string>; query?: string } = {}
): Promise<TrackedSocket> {
  const serverWs = makeTrackedSocket();
  sockets.add(serverWs);
  const url = `https://room.test/?topic=ephemeral-room:g1&module=ephemeral-room${extra.query ?? ''}`;
  const headers = {
    Upgrade: 'websocket',
    'x-actor-id': actor.identity,
    'x-actor-client-id': actor.clientId,
    ...extra.headers,
  };
  const response = await whilePairIs(serverWs.ws, () =>
    instance.fetch(new Request(url, { headers }))
  );
  expect(response.status).toBe(101);
  await flushMicrotasks();
  return serverWs;
}

function createDoRig(startMs = 1_000) {
  const kv = new MemoryKv();
  const { clock, timers } = createHarnessClock({ startMs });
  const sockets = new Set<TrackedSocket>();
  const state = createDoState(kv, sockets);
  let seq = 0;
  const RoomObject = createDurableObjectAdapter({
    modules: [ephemeralModule],
    clock,
    timers,
    createId: () => `id-${String((seq += 1))}`,
    telemetry: () => ({ flushWith: () => undefined }),
  });
  let instance = new RoomObject(state, {});
  return {
    kv,
    clock,
    sockets,
    hibernate: async () => {
      await flushMicrotasks();
      instance = new RoomObject(state, {});
    },
    connectRaw: (
      identity: string,
      clientId: string,
      extra: { headers?: Record<string, string>; query?: string } = {}
    ) => openRigSocket(instance, sockets, { identity, clientId }, extra),
    close: async (tracked: TrackedSocket) => {
      sockets.delete(tracked);
      await instance.webSocketClose?.(tracked.ws, 1000, 'bye');
      await flushMicrotasks();
    },
    wakeWithPing: async (tracked: TrackedSocket) => {
      await instance.webSocketMessage?.(
        tracked.ws,
        JSON.stringify({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.ping })
      );
      await flushMicrotasks();
    },
    readSavedPresence: () => readSavedPresence(kv),
    get instance() {
      return instance;
    },
    setInstanceFromSockets(existing: readonly TrackedSocket[]) {
      sockets.clear();
      for (const s of existing) {
        if (s.tags.length === 0) s.tags.push(ephemeralModule.name);
        sockets.add(s);
      }
      instance = new RoomObject(state, {});
    },
  };
}

describe('readConnectedAt backward compatibility', () => {
  test.each<[string, unknown, { readonly connectedAt?: number }]>([
    ['missing', undefined, {}],
    ['negative', -1, {}],
    ['float', 1.5, {}],
    ['string', '999', {}],
    ['NaN', Number.NaN, {}],
    ['zero', 0, { connectedAt: 0 }],
    ['safe integer', 12_345, { connectedAt: 12_345 }],
  ])('handles %s connectedAt without failing', (_label, value, expected) => {
    expect(readConnectedAt({ connectedAt: value })).toEqual(expected);
  });
});

describe('ephemeral join presence on Durable Objects: hibernation', () => {
  test('writes zero events and zero KV rows across joins and hibernation wake', async () => {
    const rig = createDoRig(1_000);
    const alice = await rig.connectRaw('alice', 'a-1', {
      headers: { 'x-connected-at': '42' },
      query: '&connectedAt=42',
    });
    expect(readRoomSocketAttachment(alice.ws)?.connectedAt).toBe(1_000);
    rig.clock.advance(500);
    await rig.connectRaw('bob', 'b-1');
    expect(rig.readSavedPresence()).toEqual([]);
    expect(rig.kv.puts).toBe(0);

    await rig.hibernate();
    await rig.wakeWithPing(alice);
    expect(rig.readSavedPresence()).toEqual([]);
    expect(rig.kv.puts).toBe(0);
  });

  test('stamps pre-hibernation join and post-hibernation disconnect accurately', async () => {
    const rig = createDoRig(1_000);
    await rig.connectRaw('alice', 'a-1');
    rig.clock.advance(1_000);
    const bob = await rig.connectRaw('bob', 'b-1');
    expect(rig.kv.puts).toBe(0);

    await rig.hibernate();
    rig.clock.advance(5_000);
    await rig.close(bob);
    expect(rig.readSavedPresence()).toEqual([
      {
        alice: { here: true, since: 1_000 },
        bob: { here: false, since: 7_000 },
      },
    ]);
  });

  test('records last-socket disconnect after hibernation and preserves late-join anti-snipe timestamp', async () => {
    const rig = createDoRig(1_000);
    const bob = await rig.connectRaw('bob', 'b-1');
    await rig.hibernate();
    rig.clock.advance(4_000);
    await rig.close(bob);
    expect(rig.readSavedPresence()).toEqual([
      { bob: { here: false, since: 5_000 } },
    ]);

    rig.clock.advance(70_000);
    await rig.connectRaw('alice', 'a-1');
    expect(rig.readSavedPresence()).toEqual([
      { bob: { here: false, since: 5_000 } },
      {
        bob: { here: false, since: 5_000 },
        alice: { here: true, since: 75_000 },
      },
    ]);
  });
});

describe('ephemeral join presence on Durable Objects: hostile attachments', () => {
  test.each<[string, unknown]>([
    ['missing', undefined],
    ['negative', -1],
    ['float', 1.5],
    ['string', '999'],
    ['NaN', Number.NaN],
  ])(
    'keeps legacy socket alive on %s connectedAt and falls back to nowMs',
    async (_label, badValue) => {
      const rig = createDoRig(10_000);
      const alice = makeTrackedSocket();
      writeRoomSocketAttachment(alice.ws, {
        connId: 'c-alice',
        identityRaw: 'alice',
        clientId: 'a-1',
        moduleName: ephemeralModule.name,
        topic: 'ephemeral-room:g1',
        traceparent: null,
        grants: [],
      });
      const rawAlice = alice.getAttachment();
      if (badValue !== undefined && isRecord(rawAlice)) {
        alice.setAttachment({ ...rawAlice, connectedAt: badValue });
      }
      const bob = makeTrackedSocket();
      writeRoomSocketAttachment(bob.ws, {
        connId: 'c-bob',
        identityRaw: 'bob',
        clientId: 'b-1',
        moduleName: ephemeralModule.name,
        topic: 'ephemeral-room:g1',
        traceparent: null,
        grants: [],
        connectedAt: 2_000,
      });
      rig.setInstanceFromSockets([alice, bob]);
      await rig.wakeWithPing(alice);
      expect(alice.closed).toEqual([]);
      expect(rig.kv.puts).toBe(0);

      rig.clock.advance(5_000);
      await rig.close(bob);
      expect(rig.readSavedPresence()).toEqual([
        {
          alice: { here: true, since: 15_000 },
          bob: { here: false, since: 15_000 },
        },
      ]);
    }
  );
});

describe('ephemeral join presence on Durable Objects: takeover and expiry', () => {
  test('writes nothing on same-clientId takeover or extra tab close and keeps min connectedAt', async () => {
    const rig = createDoRig(1_000);
    await rig.connectRaw('alice', 'a-1');
    rig.clock.advance(2_000);
    const bob = await rig.connectRaw('bob', 'b-1');
    rig.clock.advance(5_000);
    const aliceTab2 = await rig.connectRaw('alice', 'a-2');
    expect(rig.kv.puts).toBe(0);

    await rig.close(aliceTab2);
    expect(rig.kv.puts).toBe(0);

    rig.clock.advance(2_000);
    await rig.connectRaw('bob', 'b-1');
    expect(rig.kv.puts).toBe(0);
    expect(bob.closed).toEqual([{ code: 4000, reason: 'session taken over' }]);
    const latestBob = [...rig.sockets]
      .filter((s) => readRoomSocketAttachment(s.ws)?.identityRaw === 'bob')
      .at(-1);
    expect(latestBob).toBeDefined();
    if (latestBob === undefined) throw new Error('missing bob socket');
    expect(latestBob.ws).not.toBe(bob.ws);

    await rig.connectRaw('alice', 'a-3');
    expect(rig.kv.puts).toBe(0);

    await rig.close(latestBob);
    expect(rig.readSavedPresence()).toEqual([
      {
        alice: { here: true, since: 1_000 },
        bob: { here: false, since: 10_000 },
      },
    ]);
  });

  test('evicts expired hibernated socket with 4001 and records player away', async () => {
    const rig = createDoRig(5_000);
    const bob = makeTrackedSocket();
    writeRoomSocketAttachment(bob.ws, {
      connId: 'c-bob',
      identityRaw: 'bob',
      clientId: 'b-1',
      moduleName: ephemeralModule.name,
      topic: 'ephemeral-room:g1',
      traceparent: null,
      grants: ['session-until:4000'],
      connectedAt: 1_000,
    });
    rig.setInstanceFromSockets([bob]);
    await rig.instance.webSocketClose?.(bob.ws, 1000, 'wake');
    await flushMicrotasks();
    expect(bob.closed).toEqual([{ code: 4001, reason: 'session expired' }]);
    expect(rig.readSavedPresence()).toEqual([
      { bob: { here: false, since: 5_000 } },
    ]);
  });
});
