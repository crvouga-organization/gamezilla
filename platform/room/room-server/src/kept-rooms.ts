import { assert } from '@platform/assert-shared/singleton';
import { isPlainRecord, type Message } from '@platform/message-shared/message';
import { readUtf8, writeUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  eraseRoomIdentity,
  type RoomIdentityErasure,
  type RoomServicePort,
} from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';

function keyOf(topic: string): string {
  assert.nonEmptyString(topic, 'a kept room is known by its topic');
  return `rooms/${topic.replace(':', '/')}.json`;
}

async function readKept(
  files: ObjectStore,
  topic: string
): Promise<RoomState | null> {
  const text = await readUtf8(files, keyOf(topic));
  if (text === null) return null;
  const state: unknown = JSON.parse(text);
  return isPlainRecord(state) ? state : assert.fail('a kept room is a state');
}

function keep(
  files: ObjectStore,
  topic: string,
  state: RoomState
): Promise<void> {
  return writeUtf8(
    files,
    keyOf(topic),
    JSON.stringify(state),
    'application/json'
  );
}

export type KeptRoomStore = {
  read(topic: string): Promise<RoomState | null>;
  put(topic: string, state: RoomState): Promise<void>;
  eraseIdentity?(topic: string, erasure: RoomIdentityErasure): Promise<void>;
};

async function rename(
  files: ObjectStore,
  topic: string,
  erasure: RoomIdentityErasure
): Promise<void> {
  const state = await readKept(files, topic);
  if (state !== null)
    await keep(files, topic, eraseRoomIdentity(state, erasure));
}

async function renameKept(
  kept: KeptRoomStore,
  topic: string,
  erasure: RoomIdentityErasure
): Promise<void> {
  if (kept.eraseIdentity !== undefined) {
    await kept.eraseIdentity(topic, erasure);
    return;
  }
  const state = await kept.read(topic);
  if (state !== null) await kept.put(topic, eraseRoomIdentity(state, erasure));
}

async function persistKept(
  files: ObjectStore,
  kept: KeptRoomStore | undefined,
  topic: string,
  state: RoomState
): Promise<void> {
  await keep(files, topic, state);
  if (kept !== undefined) await kept.put(topic, state);
}

export async function putRoomAway({
  rooms,
  files,
  kept,
  topic,
  state,
  lastCommand: [commandId, payload],
}: {
  readonly rooms: Pick<RoomServicePort, 'send'>;
  readonly files: ObjectStore;
  readonly kept?: KeptRoomStore | undefined;
  readonly topic: string;
  readonly state: RoomState;
  readonly lastCommand: readonly [commandId: string, payload: Message];
}): Promise<void> {
  await persistKept(files, kept, topic, state);
  const last = await rooms.send(topic, commandId, payload, { isLast: true });
  if (last.ok && JSON.stringify(last.state) !== JSON.stringify(state))
    await persistKept(files, kept, topic, last.state);
}

export function roomsWithKept(
  rooms: RoomServicePort,
  files: ObjectStore | undefined,
  kept?: KeptRoomStore | undefined
): RoomServicePort {
  if (files === undefined && kept === undefined) return rooms;
  return {
    ...rooms,
    read: async (topic) =>
      (kept === undefined ? null : await kept.read(topic)) ??
      (files === undefined ? null : await readKept(files, topic)) ??
      (await rooms.read(topic)),
    eraseIdentity: async (topic, identity, replacement) => {
      await rooms.eraseIdentity(topic, identity, replacement);
      if (kept !== undefined)
        await renameKept(kept, topic, { identity, replacement });
      if (files !== undefined)
        await rename(files, topic, { identity, replacement });
    },
  };
}
