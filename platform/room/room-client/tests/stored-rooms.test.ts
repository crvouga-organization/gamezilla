import { beforeEach, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Message } from '@platform/message-shared/message';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import {
  ROOMS_ALWAYS_KEPT,
  STORED_ROOMS_BUDGET,
} from '@platform/room-client/stored-rooms';

const DEVICE = 'device-1';
const QUARTER = Math.ceil(STORED_ROOMS_BUDGET / 4);

const device = { kv: new KvImplInMemory() };
beforeEach(() => {
  device.kv = new KvImplInMemory();
});

const message = (text: string): Message => ({
  type: asKeyword('test/said'),
  payload: { text },
});

function roomStorage(room: string) {
  const keys = keyValueRoomClientKeywords(room, DEVICE);
  return new KeyValueClientRoomStorage(device.kv, keys.committed, keys.queue);
}

async function storeRoom(room: string, size = QUARTER) {
  const storage = roomStorage(room);
  await storage.appendCommitted([{ seq: 1, event: message('x'.repeat(size)) }]);
  await storage.saveQueued([]);
  return storage;
}

const isStored = async (room: string): Promise<boolean> =>
  (await roomStorage(room).loadCommitted()).entries.length > 0;

async function openMoreRoomsThanAreAlwaysKept(): Promise<void> {
  for (let index = 0; index < ROOMS_ALWAYS_KEPT; index += 1)
    await roomStorage(`later-${String(index)}`).freeSpace();
}

async function fillPastTheBudget(): Promise<void> {
  for (const room of ['big-1', 'big-2', 'big-3', 'big-4', 'big-5'])
    await storeRoom(room);
  await roomStorage('now').freeSpace();
}

test('rooms opened longest ago give up their copies until the rest fit', async () => {
  for (const room of ['first', 'second', 'third', 'fourth', 'fifth'])
    await (await storeRoom(room)).freeSpace();
  expect(await isStored('first')).toBe(true);
  await openMoreRoomsThanAreAlwaysKept();

  expect(await isStored('first')).toBe(false);
  expect(await isStored('second')).toBe(false);
  expect(await isStored('third')).toBe(true);
  expect(await isStored('fourth')).toBe(true);
  expect(await isStored('fifth')).toBe(true);
  const { committed, queue } = keyValueRoomClientKeywords('first', DEVICE);
  expect(await device.kv.get(committed)).toBeNull();
  expect(await device.kv.get(queue)).toBeNull();
});

test('nothing is removed while every room fits', async () => {
  await storeRoom('old');
  await openMoreRoomsThanAreAlwaysKept();
  expect(await isStored('old')).toBe(true);
});

test('the room being opened keeps its copy even when it alone is too big', async () => {
  const storage = await storeRoom('huge', STORED_ROOMS_BUDGET + 1);
  await storage.freeSpace();
  expect(await isStored('huge')).toBe(true);
});

test('a room with commands that were never sent keeps everything', async () => {
  const storage = await storeRoom('unsent');
  await storage.saveQueued([{ id: 'c1', ts: 1, payload: message('mine') }]);
  await fillPastTheBudget();
  expect(await isStored('unsent')).toBe(true);
  expect(await roomStorage('unsent').loadQueued()).toHaveLength(1);
});

test('commands another tab of the room has not sent also keep it', async () => {
  await storeRoom('two-tabs');
  const other = keyValueRoomClientKeywords('two-tabs', 'device-2');
  await new KeyValueClientRoomStorage(
    device.kv,
    other.committed,
    other.queue
  ).saveQueued([{ id: 'c1', ts: 1, payload: message('mine') }]);
  await fillPastTheBudget();
  expect(await isStored('two-tabs')).toBe(true);
});

test('a room holding entries the server has not saved keeps them', async () => {
  const storage = roomStorage('unsaved');
  await storage.appendCommitted(
    [{ seq: 1, event: message('x'.repeat(QUARTER)) }],
    { after: 0, ids: ['c1'], seal: 'sealed' }
  );
  await fillPastTheBudget();
  expect(await isStored('unsaved')).toBe(true);
});

test('a room with an unfinished game to resume keeps it', async () => {
  const storage = await storeRoom('resumable');
  await storage.replaceLiveState(1, message('half way'));
  await fillPastTheBudget();
  expect(await isStored('resumable')).toBe(true);
  expect(await roomStorage('resumable').loadLiveState()).not.toBeNull();
});

test('logs in formats nothing reads any more are removed', async () => {
  const retired = [
    'room.sold/committed',
    'room.sold/committed-kv2',
    'room.sold/committed-kv2-live',
  ].map((key) => asKeyword(key));
  const others = ['room.sold/queue', 'spaces.local-solo/v1'].map((key) =>
    asKeyword(key)
  );
  for (const key of [...retired, ...others]) await device.kv.put(key, {});
  await roomStorage('now').freeSpace();
  for (const key of retired) expect(await device.kv.get(key)).toBeNull();
  for (const key of others) expect(await device.kv.get(key)).toEqual({});
});
