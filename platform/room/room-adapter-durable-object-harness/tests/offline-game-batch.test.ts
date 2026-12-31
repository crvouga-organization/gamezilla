import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createDurableObjectAdapter } from '@platform/room-adapter-durable-object-server/adapter';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import { roomDoKeyNs } from '@platform/room-adapter-durable-object-shared/storage-keys';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import { RoomClient } from '@platform/room-client/room-client';
import {
  AddOne,
  gameRoomModule,
  readTally,
  TallyChanged,
} from '@platform/room-harness/game-room';
import type { ClientRoomStorage } from '@platform/room-shared/core-storage';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { ClientTransport } from '@platform/room-shared/transport';
import { AlarmKv } from './alarm-kv';
import { fakeHibernatableSocket } from './fake-socket';

const TOPIC = 'game-room:solo';

class NothingKept implements ClientRoomStorage {
  loadCommitted = async () => ({ lastSeq: 0, entries: [] });
  appendCommitted = async () => undefined;
  resetCommitted = async () => undefined;
  loadQueued = async () => [];
  saveQueued = async () => undefined;
  loadLiveState = async () => null;
  replaceLiveState = async () => true;
}

function roomObject(kv: AlarmKv) {
  const sent: unknown[] = [];
  const socket = fakeHibernatableSocket(
    {
      connId: 'conn-white',
      identityRaw: 'white',
      clientId: 'client-white',
      moduleName: gameRoomModule.name,
      topic: TOPIC,
      traceparent: null,
      grants: [],
    },
    sent
  );
  const state: DurableObjectInstanceState = {
    storage: kv,
    acceptWebSocket: () => undefined,
    getWebSockets: () => [socket],
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: () => undefined,
  };
  let ids = 0;
  const RoomObject = createDurableObjectAdapter({
    modules: [gameRoomModule],
    clock: createHarnessClock().clock,
    createId: () => `id-${String((ids += 1))}`,
    telemetry: () => ({ flushWith: () => undefined }),
    serviceIdentity: ROOM_SERVICE_IDENTITY,
  });
  const room = new RoomObject(state, {});
  const told = (frame: unknown): Promise<void> =>
    Promise.resolve(room.webSocketMessage?.(socket, JSON.stringify(frame)));
  return { sent, told };
}

function link(object: ReturnType<typeof roomObject>) {
  const readers = new Set<(raw: unknown) => void>();
  const opened: (() => void)[] = [];
  const messages: unknown[] = [];
  let connected = false;
  let work = Promise.resolve();
  const transport: ClientTransport = {
    get isConnected() {
      return connected;
    },
    connect: () => undefined,
    destroy: () => undefined,
    sendJson: (frame) => {
      messages.push(frame);
      work = work.then(async () => {
        await object.told(frame);
        for (const raw of object.sent.splice(0))
          for (const read of readers) read(raw);
      });
    },
    subscribe: (read) => {
      readers.add(read);
      return () => readers.delete(read);
    },
    onHandlers: ({ onOpen }) => {
      if (onOpen !== undefined) opened.push(onOpen);
      return () => undefined;
    },
  };
  const settle = async (): Promise<void> => {
    let answered = -1;
    for (
      let round = 0;
      round < 1_000 && answered < messages.length;
      round += 1
    ) {
      answered = messages.length;
      await work;
    }
    expect(answered).toBe(messages.length);
  };
  return {
    transport,
    messages,
    open: async (): Promise<void> => {
      connected = true;
      for (const notify of opened) notify();
      await settle();
    },
  };
}

test('a game played away from the room reaches it as one message and is kept in one row', async () => {
  const kv = new AlarmKv();
  const connection = link(roomObject(kv));
  let commands = 0;
  const room = await RoomClient.open({
    ...createHarnessClock(),
    topic: TOPIC,
    module: gameRoomModule,
    storage: new NothingKept(),
    transport: connection.transport,
    identity: 'white',
    createId: () => `move-${String((commands += 1))}`,
  });
  for (let move = 0; move < 80; move += 1) room.command(AddOne({}));
  const before = new Set(kv.values.keys());
  await connection.open();
  expect(room.diagnostics.pendingIds()).toEqual([]);
  expect(readTally(room.confirmed.read())).toBe(80);
  expect(connection.messages).toMatchObject([
    { kind: 'sync' },
    { kind: 'commands' },
  ]);
  const ns = roomDoKeyNs(gameRoomModule.name);
  const added = [...kv.values.keys()].filter((key) => !before.has(key));
  expect(added.filter((key) => key === ns.singleLog)).toHaveLength(1);
  expect(added.filter((key) => key.startsWith(ns.eventPrefix))).toEqual([]);
  expect(
    await new DurableObjectRoomStorage(kv, gameRoomModule.name).loadEventsAfter(
      TOPIC,
      0
    )
  ).toHaveLength(80);
  room.close();
});

test('commands that are too large for one row together are kept in several, each with whole commands', async () => {
  const kv = new AlarmKv();
  const storage = new DurableObjectRoomStorage(kv);
  await storage.getLastSeq('room:one');
  const before = kv.rowsWritten;
  const note = 'x'.repeat(100_000);
  const commits = Array.from({ length: 6 }, (_, index) => ({
    commandId: `command-${String(index)}`,
    entries: [1, 2].map((part) => ({
      seq: index * 2 + part,
      event: { ...TallyChanged({ by: 1 }), payload: { by: 1, note } },
    })),
  }));
  await storage.commitCommands('room:one', commits);
  expect(kv.rowsWritten - before).toBe(3);
  const reopened = new DurableObjectRoomStorage(kv);
  expect(await reopened.loadEventsAfter('room:one', 5, 2)).toHaveLength(2);
  for (const { commandId, entries } of commits)
    expect(await reopened.getDedupOutcome('room:one', commandId)).toEqual({
      kind: 'committed',
      entries,
    });
});
