import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  createMessageNamespace,
  type Message,
} from '@platform/message-shared/message';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { type LogEntry, ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { AlarmKv } from './alarm-kv';
import { attachable, whilePairIs } from './dialled-line';
import { connectionsThatHold } from './holders';
import { MemoryKv } from './memory-kv';
import { type Line, PhoneLink } from './phone-link';
import { RoomObjectWorld } from './room-object-world';
import { startRoomProcess } from './room-process';
import { lastWord, movesIn, Played, play, playInTurn, turns } from './turns';

const TOPIC = 'chess-match:deferred-1';
const matchNs = createMessageNamespace('turns');
const Opened = matchNs('opened', (v): v is { readonly id: string } =>
  Boolean(v && typeof v === 'object' && 'id' in v)
);
const LIVE_TYPE = asKeyword('chess-match/live');
const ERASED_TYPE = asKeyword('chess-match/game-changed');

const singleUseTurns = {
  ...turns,
  isSingleUseOpening: (payload: Message) => Opened.is(payload),
  decide(
    state: Parameters<typeof turns.decide>[0],
    command: Parameters<typeof turns.decide>[1],
    identity: Parameters<typeof turns.decide>[2]
  ) {
    if (identity === ROOM_SERVICE_IDENTITY && Opened.is(command.payload)) {
      return { ok: true as const, events: [command.payload] };
    }
    return turns.decide(state, command, identity);
  },
  reduce(
    state: Parameters<typeof turns.reduce>[0],
    event: Parameters<typeof turns.reduce>[1]
  ) {
    if (Opened.is(event)) return { ...state, [Opened.type]: event.payload.id };
    return turns.reduce(state, event);
  },
};

function openingEntry(): LogEntry {
  return {
    seq: 1,
    event: Opened({ id: 'g-1' }),
    actor: { id: ROOM_SERVICE_IDENTITY, clientId: 'scheduler' },
  };
}

function moveEntry(seq: number, ends = false): LogEntry {
  return {
    seq,
    event: Played({ at: seq - 1, ends }),
    actor: { id: seq % 2 === 0 ? 'alice' : 'bob', clientId: 'c1' },
  };
}

async function seedOpening(world: RoomObjectWorld) {
  const response = await world.serve({
    operation: 'send',
    commandId: 'opening-1',
    payload: Opened({ id: 'g-1' }),
    isLast: false,
    mayBegin: true,
  });
  expect(response.ok).toBe(true);
}

function startSingleUseProcess() {
  const kv = new AlarmKv();
  const lines: WebSocket[] = [];
  const { clock, timers } = createHarnessClock({ startMs: 1_800_000_000_000 });
  const proc = startRoomProcess({
    module: singleUseTurns,
    kv,
    clock,
    timers,
    createId: () => 'c-1',
    state: {
      acceptWebSocket: (ws) => lines.push(ws),
      getWebSockets: () => lines,
      blockConcurrencyWhile: (work) => work(),
      waitUntil: () => undefined,
    },
  });
  const upgrade = () => {
    const serverWs = attachable(
      () => line,
      () => undefined
    );
    const phone = new PhoneLink(
      'alice',
      'alice-phone',
      () => line,
      () => undefined
    );
    const line: Line = {
      server: serverWs,
      phone,
      tags: [],
      isOpen: true,
      isDeaf: false,
    };
    return whilePairIs(serverWs, () =>
      proc.object.fetch(
        new Request(
          `https://room.internal/room?module=${String(singleUseTurns.name)}&topic=${TOPIC}`,
          {
            headers: {
              Upgrade: 'websocket',
              'x-actor-id': 'alice',
              'x-actor-client-id': 'alice-phone',
            },
          }
        )
      )
    );
  };
  return { proc, upgrade };
}

test('a 70-ply match uses 3 KV writes total (Move 1 + End + Forget)', async () => {
  const world = new RoomObjectWorld(singleUseTurns, TOPIC);
  await seedOpening(world);
  expect(world.kv.rowsWritten).toBe(0);
  expect(world.kv.values.size).toBe(0);

  const alice = await world.enter('alice');
  const bob = await world.enter('bob');
  expect(alice.room.confirmed.read()[Opened.type]).toBe('g-1');
  expect(bob.room.confirmed.read()[Opened.type]).toBe('g-1');
  expect(world.kv.rowsWritten).toBe(0);

  await playInTurn(world, [alice, bob], 69);
  expect(world.kv.rowsWritten).toBe(1);

  await play(world, bob, { ends: true });
  expect(world.kv.rowsWritten).toBe(2);

  const finish = await lastWord(world, 70, { id: 'finish-1' });
  expect(finish.ok).toBe(true);
  expect(world.kv.rowsWritten).toBe(3);
  expect(world.kv.values.size).toBe(0);
  expect(world.failures).toEqual([]);
});

test('an unstarted abort skips both the opening put and the forget delete', async () => {
  const world = new RoomObjectWorld(singleUseTurns, TOPIC);
  await seedOpening(world);
  const alice = await world.enter('alice');
  expect(alice.room.confirmed.read()[Opened.type]).toBe('g-1');
  expect(world.kv.rowsWritten).toBe(0);

  const abort = await lastWord(world, 0, { id: 'abort-1' });
  expect(abort.ok).toBe(true);
  expect(world.kv.rowsWritten).toBe(0);
  expect(world.kv.values.size).toBe(0);
  expect(world.failures).toEqual([]);
});

test('a deferred opening that wrote auxiliary reaction/topic rows still deletes all storage and alarm on abort', async () => {
  const world = new RoomObjectWorld(singleUseTurns, TOPIC);
  await seedOpening(world);
  const alice = await world.enter('alice');
  expect(alice.room.confirmed.read()[Opened.type]).toBe('g-1');

  const prefix = `room.do.v3.${String(singleUseTurns.name)}.`;
  await world.kv.put(`${prefix}reaction-limit.alice`, { count: 1, next: 500 });
  await world.kv.put(`${prefix}topic`, TOPIC);
  await world.kv.setAlarm(world.clock.now() + 60_000);
  expect(world.kv.values.size).toBe(2);
  expect(world.kv.alarm).not.toBeNull();

  const abort = await lastWord(world, 0, { id: 'abort-aux-1' });
  expect(abort.ok).toBe(true);
  expect(world.kv.values.size).toBe(0);
  expect(world.kv.alarm).toBeNull();
  expect(world.failures).toEqual([]);
});

test('hibernation before Move 1 restores the deferred opening from socket attachments with 0 KV writes', async () => {
  const world = new RoomObjectWorld(singleUseTurns, TOPIC);
  await seedOpening(world);
  const alice = await world.enter('alice');
  const bob = await world.enter('bob');
  expect(world.kv.rowsWritten).toBe(0);

  expect(await world.sleep()).toBe(true);
  expect(world.kv.rowsWritten).toBe(0);

  await play(world, alice);
  expect(world.kv.rowsWritten).toBe(1);
  expect(movesIn(alice.room.state.read())).toBe(1);
  expect(movesIn(bob.room.state.read())).toBe(1);
  expect(alice.room.state.read()[Opened.type]).toBe('g-1');
  expect(world.failures).toEqual([]);
});

test('upgrade sets x-room-empty header when the room is empty and omits it once seeded', async () => {
  const { proc, upgrade } = startSingleUseProcess();
  const emptyRes = await upgrade();
  expect(emptyRes.headers.get('x-room-empty')).toBe('1');

  const seedRes = await proc.object.fetch(
    new Request(
      `https://room.internal/room-service?module=${String(singleUseTurns.name)}&topic=${TOPIC}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'send',
          commandId: 'opening-1',
          payload: Opened({ id: 'g-1' }),
          isLast: false,
          mayBegin: true,
        }),
      }
    )
  );
  expect(seedRes.ok).toBe(true);

  const seededRes = await upgrade();
  expect(seededRes.headers.get('x-room-empty')).toBeNull();
});

test('putDedupOutcome and interrupted Move 1 handle deferred opening cleanly', async () => {
  const kv = new MemoryKv();
  const storage = new DurableObjectRoomStorage(
    kv,
    undefined,
    connectionsThatHold()
  );
  await storage.commitCommands(
    TOPIC,
    [{ commandId: 'open-1', entries: [openingEntry()] }],
    { mayWait: false, mayDefer: true }
  );
  expect(kv.puts).toBe(0);
  expect(await storage.getLastSeq(TOPIC)).toBe(1);
  expect(await storage.getDedupOutcome(TOPIC, 'open-1')).toEqual({
    kind: 'committed',
    entries: [openingEntry()],
  });

  kv.failPutNumber = 1;
  await expect(
    storage.commitCommands(
      TOPIC,
      [{ commandId: 'm1', entries: [moveEntry(2)] }],
      { mayWait: true }
    )
  ).rejects.toThrow('interrupted write');
  kv.failPutNumber = null;
  expect(await storage.getLastSeq(TOPIC)).toBe(1);

  await storage.putDedupOutcome(TOPIC, 'bad-1', {
    kind: 'rejected',
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'illegal' },
  });
  expect(kv.puts).toBeGreaterThanOrEqual(2);
  expect(
    (await new DurableObjectRoomStorage(kv).loadEventsAfter(TOPIC, 0)).map(
      (e) => e.seq
    )
  ).toEqual([1]);
});

test('replaceLiveState and eraseIdentity flush deferred opening before writing', async () => {
  const kv2 = new MemoryKv();
  const s2 = new DurableObjectRoomStorage(
    kv2,
    undefined,
    connectionsThatHold()
  );
  await s2.commitCommands(
    TOPIC,
    [{ commandId: 'open-2', entries: [openingEntry()] }],
    { mayWait: false, mayDefer: true }
  );
  expect(
    await s2.replaceLiveState(TOPIC, 1, { type: LIVE_TYPE, payload: {} }, 1)
  ).toBe(true);
  expect(
    await new DurableObjectRoomStorage(kv2).loadEventsAfter(TOPIC, 0)
  ).toHaveLength(1);

  const kv3 = new MemoryKv();
  const s3 = new DurableObjectRoomStorage(
    kv3,
    undefined,
    connectionsThatHold()
  );
  await s3.commitCommands(
    TOPIC,
    [{ commandId: 'open-3', entries: [openingEntry()] }],
    { mayWait: false, mayDefer: true }
  );
  await s3.eraseIdentity(
    TOPIC,
    { identity: 'alice', replacement: 'deleted:1' },
    {
      commandId: 'erase-1',
      entry: { seq: 2, event: { type: ERASED_TYPE, payload: {} } },
    }
  );
  expect(
    (await new DurableObjectRoomStorage(kv3).loadEventsAfter(TOPIC, 0)).map(
      (e) => e.seq
    )
  ).toEqual([1, 2]);
});
