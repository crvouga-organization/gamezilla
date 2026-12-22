import { expect, test } from 'bun:test';
import { createDurableObjectAdapter } from '@pkgs/room-adapter-durable-object-server-ts/adapter';
import { DurableObjectRoomStorage } from '@pkgs/room-adapter-durable-object-shared-ts/storage';
import { roomDoKeyNs } from '@pkgs/room-adapter-durable-object-shared-ts/storage-keys';
import type { DurableObjectInstanceState } from '@pkgs/room-adapter-durable-object-shared-ts/types';
import { defineRoom } from '@pkgs/room-root-shared-ts/module';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import {
  assertRoomModuleName,
  type RoomCommandPayload,
  type RoomEvent,
  type RoomState,
} from '@pkgs/room-root-shared-ts/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@pkgs/room-root-shared-ts/wire';
import { fakeHibernatableSocket } from './fake-socket';
import { MemoryKv } from './memory-kv';

type EventType = RoomEvent['type'];

function isEventType(value: string): value is EventType {
  return /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/.test(value);
}

function makeEventType(value: string): EventType {
  if (!isEventType(value)) throw new Error(`invalid event type: ${value}`);
  return value;
}

const MODULE_NAME = assertRoomModuleName('chess-match');
const COUNT_KEY = makeEventType('chess-match/moves');
const OUTCOME_KEY = makeEventType('chess-match/outcome');
const PLAY_MOVE_TYPE = makeEventType('chess-match/play-move');
const MOVE_APPLIED_TYPE = makeEventType('chess-match/move-applied');

function makePlayMove(outcome: string): RoomCommandPayload {
  return { type: PLAY_MOVE_TYPE, payload: { outcome } };
}

function makeMoveApplied(revision: number, outcome: string): RoomEvent {
  return { type: MOVE_APPLIED_TYPE, payload: { revision, outcome } };
}

function readOutcome(payload: unknown): string | null {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'outcome' in payload &&
    typeof payload.outcome === 'string'
  ) {
    return payload.outcome;
  }
  return null;
}

function readRevision(payload: unknown): number | null {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'revision' in payload &&
    typeof payload.revision === 'number'
  ) {
    return payload.revision;
  }
  return null;
}

const chessMatchTestModule = defineRoom<
  RoomState,
  RoomCommandPayload,
  RoomEvent,
  string
>({
  name: MODULE_NAME,
  initial: () => ({ [COUNT_KEY]: 0, [OUTCOME_KEY]: 'ongoing' }),
  decide(state, command) {
    if (command.payload.type !== PLAY_MOVE_TYPE)
      return { ok: true, events: [] };
    const outcome = readOutcome(command.payload.payload) ?? 'ongoing';
    const current = Number(state[COUNT_KEY] ?? 0);
    return {
      ok: true,
      events: [makeMoveApplied(current + 1, outcome)],
    };
  },
  reduce(state, event) {
    if (event.type !== MOVE_APPLIED_TYPE) return state;
    const revision = readRevision(event.payload);
    const outcome = readOutcome(event.payload);
    if (revision === null || outcome === null) return state;
    return {
      ...state,
      [COUNT_KEY]: revision,
      [OUTCOME_KEY]: outcome,
    };
  },
});

class AlarmMemoryKv extends MemoryKv {
  alarm: number | null = null;
  eventPuts = 0;

  async getAlarm(): Promise<number | null> {
    return this.alarm;
  }

  async setAlarm(ms: number): Promise<void> {
    this.alarm = ms;
  }

  async deleteAlarm(): Promise<void> {
    this.alarm = null;
  }

  override async put(key: string, value: unknown): Promise<void>;
  override async put(entries: Record<string, unknown>): Promise<void>;
  override async put(
    key: string | Record<string, unknown>,
    value?: unknown
  ): Promise<void> {
    const keys = typeof key === 'string' ? [key] : Object.keys(key);
    if (keys.some((k) => k.startsWith(roomDoKeyNs(MODULE_NAME).eventPrefix))) {
      this.eventPuts += 1;
    }
    if (typeof key === 'string') return super.put(key, value);
    return super.put(key);
  }
}

function makeSocket(onSend: (raw: string) => void) {
  const socket = fakeHibernatableSocket(
    {
      connId: 'conn-alice',
      identityRaw: 'alice',
      clientId: 'client-1',
      moduleName: MODULE_NAME,
      topic: 'chess-match:g1',
      traceparent: null,
      grants: [],
    },
    [],
    []
  );
  socket.send = (raw) => onSend(String(raw));
  return socket;
}

function bufferedMoveStorage(object: DurableObjectInstanceState) {
  return new DurableObjectRoomStorage(object.storage, MODULE_NAME, {
    maxBufferedEvents: 20,
    shouldDefer: (entries) =>
      entries.every(({ event }) => readOutcome(event.payload) === 'ongoing'),
  });
}

function createHarness({ buffered }: { readonly buffered: boolean }) {
  const kv = new AlarmMemoryKv();
  const waitUntilWork: Promise<unknown>[] = [];
  const savedWhenConfirmed: number[] = [];
  const ws = makeSocket((raw) => {
    if (JSON.parse(raw).kind === ROOM_WIRE_KIND.committed)
      savedWhenConfirmed.push(kv.eventPuts);
  });
  const state: DurableObjectInstanceState = {
    storage: kv,
    acceptWebSocket: () => undefined,
    getWebSockets: () => [ws],
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: (work) => {
      waitUntilWork.push(work);
    },
  };
  const now = 100_000;
  const RoomObject = createDurableObjectAdapter({
    modules: [chessMatchTestModule],
    clock: { now: () => now },
    createId: () => 'gen-id',
    telemetry: () => ({ flushWith: () => undefined }),
    serviceIdentity: ROOM_SERVICE_IDENTITY,
    ...(buffered ? { createStorage: bufferedMoveStorage } : {}),
  });
  const room = new RoomObject(state, {});
  const sendMove = (id: string, outcome = 'ongoing') =>
    room.webSocketMessage?.(
      ws,
      JSON.stringify({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.command,
        id,
        ts: now,
        payload: makePlayMove(outcome),
      })
    );
  const drainWaitUntil = () =>
    Promise.all(waitUntilWork.splice(0, waitUntilWork.length));
  const restart = () => new RoomObject(state, {});
  return {
    room,
    kv,
    ws,
    sendMove,
    drainWaitUntil,
    savedWhenConfirmed,
    restart,
  };
}

// regression: confirmed-match-move-lost-on-restart
test('every move is saved before either player is told it was played', async () => {
  const h = createHarness({ buffered: false });
  for (let i = 1; i <= 3; i++) await h.sendMove(`m-${String(i)}`);
  await h.drainWaitUntil();
  expect(h.savedWhenConfirmed).toEqual([1, 2, 3]);
  expect(h.kv.alarm).toBeNull();
});

// regression: confirmed-match-move-lost-on-restart
test('a match dropped from memory comes back with every confirmed move', async () => {
  const h = createHarness({ buffered: false });
  await h.sendMove('m-1');
  await h.sendMove('m-2');
  const response = await h.restart().fetch(
    new Request(
      `https://room.internal/room-service?module=${MODULE_NAME}&topic=chess-match:g1`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'read' }),
      }
    )
  );
  expect(JSON.stringify(await response.json())).toContain(`"${COUNT_KEY}":2`);
});

test('flushes buffered moves on alarm()', async () => {
  const h = createHarness({ buffered: true });
  for (let i = 1; i <= 5; i++) await h.sendMove(`m-${String(i)}`);
  expect(h.kv.eventPuts).toBe(0);

  await h.room.alarm?.();
  expect(h.kv.eventPuts).toBe(1);

  const persisted = await new DurableObjectRoomStorage(
    h.kv,
    MODULE_NAME
  ).loadEventsAfter('chess-match:g1', 0);
  expect(persisted).toHaveLength(5);
});

test('flushes buffered moves on webSocketClose via waitUntil', async () => {
  const h = createHarness({ buffered: true });
  await h.sendMove('m-1');
  await h.sendMove('m-2');
  await h.sendMove('m-3');
  await h.drainWaitUntil();
  expect(h.kv.eventPuts).toBe(0);

  h.room.webSocketClose?.(h.ws, 1000, 'bye');
  await h.drainWaitUntil();
  expect(h.kv.eventPuts).toBe(1);

  const persisted = await new DurableObjectRoomStorage(
    h.kv,
    MODULE_NAME
  ).loadEventsAfter('chess-match:g1', 0);
  expect(persisted).toHaveLength(3);
});

test('flushes buffered moves on webSocketError via waitUntil', async () => {
  const h = createHarness({ buffered: true });
  await h.sendMove('m-1');
  await h.sendMove('m-2');
  await h.drainWaitUntil();
  expect(h.kv.eventPuts).toBe(0);

  await h.room.webSocketError?.(h.ws, new Error('socket dropped'));
  await h.drainWaitUntil();
  expect(h.kv.eventPuts).toBe(1);

  const persisted = await new DurableObjectRoomStorage(
    h.kv,
    MODULE_NAME
  ).loadEventsAfter('chess-match:g1', 0);
  expect(persisted).toHaveLength(2);
});

test('flushes buffered moves on /room-service fetch before returning', async () => {
  const h = createHarness({ buffered: true });
  for (let i = 1; i <= 4; i++) {
    await h.sendMove(`m-${String(i)}`);
  }
  await h.drainWaitUntil();
  expect(h.kv.eventPuts).toBe(0);

  const response = await h.room.fetch(
    new Request(
      `https://room.internal/room-service?module=${MODULE_NAME}&topic=chess-match:g1`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'read' }),
      }
    )
  );
  expect(response.status).toBe(200);
  expect(h.kv.eventPuts).toBe(1);

  const persisted = await new DurableObjectRoomStorage(
    h.kv,
    MODULE_NAME
  ).loadEventsAfter('chess-match:g1', 0);
  expect(persisted).toHaveLength(4);
});

test('flushes buffered moves immediately when a terminal move commits', async () => {
  const h = createHarness({ buffered: true });
  for (let i = 1; i <= 4; i++) {
    await h.sendMove(`m-${String(i)}`);
  }
  expect(h.kv.eventPuts).toBe(0);

  await h.sendMove('m-5-mate', 'white');
  expect(h.kv.eventPuts).toBe(1);

  const persisted = await new DurableObjectRoomStorage(
    h.kv,
    MODULE_NAME
  ).loadEventsAfter('chess-match:g1', 0);
  expect(persisted).toHaveLength(5);
});
