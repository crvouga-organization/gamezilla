import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createMessageNamespace } from '@platform/message-shared/message';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { putRoomAway, roomsWithKept } from '@platform/room-server/kept-rooms';
import type {
  RoomSendOptions,
  RoomServicePort,
} from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';

const GAMES = asKeyword('river/games');
const SEATS = asKeyword('river/seats');
const WINNER = asKeyword('river/winner');
const TOPIC = 'space:river';
const FILE = 'rooms/space/river.json';
const Stop = createMessageNamespace('kept-rooms')(
  'stop',
  (value): value is Record<string, never> => typeof value === 'object'
);
const LAST = ['stop-1', Stop({})] as const;

function unused(): never {
  throw new Error('not part of putting a room away');
}

function roomsHolding(first: RoomState) {
  let state = first;
  const sent: (RoomSendOptions | undefined)[] = [];
  const rooms: RoomServicePort = {
    read: () => Promise.resolve(structuredClone(state)),
    send: (_topic, _id, _payload, options) => {
      sent.push(options);
      const last = structuredClone(state);
      if (options?.isLast === true) state = {};
      return Promise.resolve({ ok: true, state: last });
    },
    eraseIdentity: (_topic, identity, replacement) => {
      const erased = JSON.parse(
        JSON.stringify(state).replaceAll(identity, replacement)
      );
      if (
        typeof erased !== 'object' ||
        erased === null ||
        Array.isArray(erased)
      )
        throw new Error('Expected an erased room');
      state = Object.fromEntries(Object.entries(erased));
      return Promise.resolve();
    },
    sendAndDisconnect: unused,
    hasAuthority: unused,
    setAvailability: unused,
    disconnect: unused,
  };
  return {
    rooms,
    sent,
    now: () => state,
    change: (next: RoomState) => {
      state = next;
    },
  };
}

test('a room put away leaves its last state in a file, and reading finds it there', async () => {
  const files = new ObjectStoreImplInMemory();
  const state = { [GAMES]: ['one', 'two'] };
  const room = roomsHolding(state);
  await putRoomAway({
    rooms: room.rooms,
    files,
    topic: TOPIC,
    state,
    lastCommand: LAST,
  });
  expect(room.sent).toEqual([{ isLast: true }]);
  expect(room.now()).toEqual({});
  expect(await room.rooms.read(TOPIC)).toEqual({});
  expect(await roomsWithKept(room.rooms, files).read(TOPIC)).toEqual(state);
});

test('a room that changed while it was put away keeps the change', async () => {
  const files = new ObjectStoreImplInMemory();
  const room = roomsHolding({ [GAMES]: ['one', 'two'] });
  await putRoomAway({
    rooms: room.rooms,
    files,
    topic: TOPIC,
    state: { [GAMES]: ['one'] },
    lastCommand: LAST,
  });
  expect(await roomsWithKept(room.rooms, files).read(TOPIC)).toEqual({
    [GAMES]: ['one', 'two'],
  });
});

test('a room whose file cannot be written stays as it is', async () => {
  const files = new ObjectStoreImplInMemory();
  files.put = () => Promise.reject(new Error('the file store is away'));
  const state = { [GAMES]: ['one'] };
  const room = roomsHolding(state);
  await expect(
    putRoomAway({
      rooms: room.rooms,
      files,
      topic: TOPIC,
      state,
      lastCommand: LAST,
    })
  ).rejects.toThrow('the file store is away');
  expect(room.sent).toEqual([]);
  expect(room.now()).toEqual(state);
});

test('a person is renamed in the room and in its file', async () => {
  const files = new ObjectStoreImplInMemory();
  const state = { [SEATS]: { alice: 1 }, [WINNER]: 'alice' };
  const room = roomsHolding(state);
  await putRoomAway({
    rooms: room.rooms,
    files,
    topic: TOPIC,
    state,
    lastCommand: LAST,
  });
  room.change({ [SEATS]: { alice: 2 } });
  await roomsWithKept(room.rooms, files).eraseIdentity(TOPIC, 'alice', 'gone');
  expect(room.now()).toEqual({ [SEATS]: { gone: 2 } });
  const kept: unknown = JSON.parse((await readUtf8(files, FILE)) ?? 'null');
  expect(kept).toEqual({ [SEATS]: { gone: 1 }, [WINNER]: 'gone' });
});

test('a room never put away is read and renamed as before, and gets no file', async () => {
  const files = new ObjectStoreImplInMemory();
  const room = roomsHolding({ [WINNER]: 'alice' });
  const rooms = roomsWithKept(room.rooms, files);
  await rooms.eraseIdentity(TOPIC, 'alice', 'gone');
  expect(await rooms.read(TOPIC)).toEqual({ [WINNER]: 'gone' });
  expect(await files.listKeys()).toEqual([]);
  expect(roomsWithKept(room.rooms, undefined)).toBe(room.rooms);
});

test('a kept store is dual-written, read before files, and renamed alongside files', async () => {
  const files = new ObjectStoreImplInMemory();
  const rows = new Map<string, RoomState>();
  const kept = {
    read: async (topic: string) => rows.get(topic) ?? null,
    put: async (topic: string, state: RoomState) => {
      rows.set(topic, structuredClone(state));
    },
  };
  const state = { [SEATS]: { alice: 1 }, [WINNER]: 'alice' };
  const room = roomsHolding(state);
  await putRoomAway({
    rooms: room.rooms,
    files,
    kept,
    topic: TOPIC,
    state,
    lastCommand: LAST,
  });
  expect(rows.get(TOPIC)).toEqual(state);
  expect(JSON.parse((await readUtf8(files, FILE)) ?? 'null')).toEqual(state);

  rows.set(TOPIC, { [SEATS]: { alice: 9 }, [WINNER]: 'alice' });
  expect(await roomsWithKept(room.rooms, files, kept).read(TOPIC)).toEqual({
    [SEATS]: { alice: 9 },
    [WINNER]: 'alice',
  });

  await roomsWithKept(room.rooms, files, kept).eraseIdentity(
    TOPIC,
    'alice',
    'gone'
  );
  expect(rows.get(TOPIC)).toEqual({ [SEATS]: { gone: 9 }, [WINNER]: 'gone' });
  expect(JSON.parse((await readUtf8(files, FILE)) ?? 'null')).toEqual({
    [SEATS]: { gone: 1 },
    [WINNER]: 'gone',
  });
});
