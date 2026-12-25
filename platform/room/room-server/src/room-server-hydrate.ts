import { Assert } from '@platform/assert-shared/assert';
import { present } from '@platform/assert-shared/present';
import { isMessageEnvelope } from '@platform/message-shared/message';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type { RoomState } from '@platform/room-shared/types';
import type { RoomDispatch } from './room-server-dispatch';

const crash: Assert = Assert.crash();

export async function loadRoomSnapshot<S extends RoomState, Identity>(
  module: Pick<RoomDispatch<S, Identity>, 'initial' | 'reduce'>,
  storage: RoomStorage,
  topic: string
) {
  const entries = await storage.loadEventsAfter(topic, 0);
  let state = module.initial();
  for (const entry of entries) {
    crash.ok(
      isMessageEnvelope(entry.event),
      'Tiger: stored room events must be Message envelopes with wire-valid type',
      { event: entry.event }
    );
    if (!RoomCacheInvalidated.is(entry.event))
      state = module.reduce(state, entry.event);
  }
  const lastSeq =
    entries.length > 0
      ? present(entries[entries.length - 1], 'entries[entries.length - 1]').seq
      : await storage.getLastSeq(topic);
  return { state, lastSeq };
}
