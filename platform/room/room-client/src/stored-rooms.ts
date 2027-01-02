import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import { asKeyword, type Keyword } from '@platform/keyword-shared/keyword';
import type { Kv } from '@platform/kv-shared/interface';
import { RoomStorageAttr } from './storage-attributes';

export const STORED_ROOMS_BUDGET = 2_000_000;
export const ROOMS_ALWAYS_KEPT = 20;

const MAX_ROOMS_REMEMBERED = 200;
const OPENED_KEY = asKeyword('room.opened/v1');
const Opened = createAttrNamespace('room', 'client', 'opened').array(
  'rooms',
  (value): readonly string[] =>
    Array.isArray(value)
      ? value.filter((room): room is string => typeof room === 'string')
      : []
);

const RETIRED_LOG = /^room\.s[a-z0-9]+\/committed(?:-kv2)?(?:-live)?$/;
const ROOM_PART =
  /^(room\.s[a-z0-9]+)(?:\.[a-z0-9.]+)?\/(committed-kv3|queue-kv2)(-seg-\d+|-live)?$/;

type StoredRoom = {
  size: number;
  readonly manifests: Keyword[];
  readonly segments: Keyword[];
  readonly queues: Keyword[];
  hasCheckpoint: boolean;
};

function roomIn(key: string): string {
  return key.slice(0, key.indexOf('/'));
}

function groupStoredRooms(
  sizes: ReadonlyMap<string, number>
): Map<string, StoredRoom> {
  const rooms = new Map<string, StoredRoom>();
  for (const [key, size] of sizes) {
    const [, name, kind, part = ''] = ROOM_PART.exec(key) ?? [];
    if (name === undefined) continue;
    const room = rooms.get(name) ?? {
      size: 0,
      manifests: [],
      segments: [],
      queues: [],
      hasCheckpoint: false,
    };
    rooms.set(name, room);
    if (kind === 'queue-kv2') {
      room.queues.push(asKeyword(key));
      continue;
    }
    room.size += size;
    if (part === '-live') room.hasCheckpoint = true;
    else if (part === '') room.manifests.push(asKeyword(key));
    else room.segments.push(asKeyword(key));
  }
  return rooms;
}

async function isOnlyACopy(tx: Kv, room: StoredRoom): Promise<boolean> {
  if (room.hasCheckpoint || room.manifests.length === 0) return false;
  for (const key of room.manifests) {
    const manifest = await tx.get(key);
    if (manifest === null || RoomStorageAttr.unsaved.key in manifest)
      return false;
  }
  for (const key of room.queues) {
    const commands = (await tx.get(key))?.[RoomStorageAttr.commands.key];
    if (!Array.isArray(commands) || commands.length > 0) return false;
  }
  return true;
}

async function removeCopy(kv: Kv, room: StoredRoom): Promise<boolean> {
  return kv.tx(async (tx) => {
    if (!(await isOnlyACopy(tx, room))) return false;
    for (const key of [...room.manifests, ...room.segments, ...room.queues])
      await tx.zap(key);
    return true;
  });
}

async function removeOldestCopies(
  kv: Kv,
  rooms: ReadonlyMap<string, StoredRoom>,
  opened: readonly string[]
): Promise<void> {
  let total = 0;
  for (const { size } of rooms.values()) total += size;
  if (total <= STORED_ROOMS_BUDGET) return;
  const kept = new Set(opened.slice(-ROOMS_ALWAYS_KEPT));
  const oldestFirst = [...rooms]
    .filter(([name]) => !kept.has(name))
    .sort(([a], [b]) => opened.indexOf(a) - opened.indexOf(b));
  for (const [, room] of oldestFirst) {
    if (total <= STORED_ROOMS_BUDGET) return;
    if (await removeCopy(kv, room).catch(() => false)) total -= room.size;
  }
}

async function readOpened(kv: Kv): Promise<readonly string[]> {
  const stored = await kv.get(OPENED_KEY);
  return stored === null ? [] : Opened.from(stored);
}

const openedLast = (
  opened: readonly string[],
  name: string
): readonly string[] => [...opened.filter((room) => room !== name), name];

/**
 * Keeps the room logs on this device within a budget. A log is a copy of what
 * the server keeps, so the rooms opened longest ago give theirs up first. A
 * room keeps everything while it holds something only this device has.
 */
export async function freeStoredRooms(
  kv: Kv,
  openRoom: Keyword
): Promise<void> {
  if (kv.sizes === undefined) return;
  const sizes = kv.sizes();
  for (const key of sizes.keys())
    if (RETIRED_LOG.test(key)) await kv.zap(asKeyword(key));
  const name = roomIn(openRoom);
  await removeOldestCopies(
    kv,
    groupStoredRooms(sizes),
    openedLast(await readOpened(kv), name)
  );
  await kv.tx(async (tx) => {
    const opened = openedLast(await readOpened(tx), name);
    await tx.put(OPENED_KEY, Opened(opened.slice(-MAX_ROOMS_REMEMBERED)));
  });
}
