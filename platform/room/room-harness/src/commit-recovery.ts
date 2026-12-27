import type { RoomCommandPayload } from '@platform/room-shared/types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type { RoomHarness } from './harness';

export type QueuedRoomChange = {
  readonly person: string;
  readonly id: string;
  readonly payload: RoomCommandPayload;
};

export function pendingRoomChangeIds(
  s: RoomHarness,
  person: string
): readonly string[] {
  const room = s.kit.clients.get(person)?.room();
  if (room === undefined || room === null)
    throw new Error(`No app for ${person}`);
  return room.diagnostics.pendingIds();
}

class InterruptedCommit extends Error {}

export const stopAsRoomChangeCounts = defineAction<
  RoomHarness,
  [QueuedRoomChange]
>({
  name: 'stopAsRoomChangeCounts',
  pool: false,
  act: async (s, change) => {
    const storage = s.kit.storage;
    const original = storage.commitCommand;
    storage.commitCommand = async (topic, id, entries) => {
      await original.call(storage, topic, id, entries);
      if (id === change.id)
        s.kit.faultFired('stopAsRoomChangeCounts', [assertJsonValue(change)]);
      throw new InterruptedCommit('room stopped before confirming');
    };
    try {
      await s.kit.server.injectCommand({
        id: change.id,
        identity: change.person,
        payload: change.payload,
      });
    } catch (error) {
      if (!(error instanceof InterruptedCommit)) throw error;
    } finally {
      storage.commitCommand = original;
    }
    await s.kit.serverCrash();
  },
});
