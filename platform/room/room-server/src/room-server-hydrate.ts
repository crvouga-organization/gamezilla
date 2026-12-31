import { Assert } from '@platform/assert-shared/assert';
import { present } from '@platform/assert-shared/present';
import {
  isMessageEnvelope,
  type Message,
} from '@platform/message-shared/message';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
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

export async function restoreRoomLiveState<
  S extends RoomState,
  C extends RoomCommandPayload,
>(args: {
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly state: S;
  readonly lastSeq: number;
  readonly recover: (state: S, payload: Message) => C | null;
  readonly inject: (id: string, payload: C) => Promise<void>;
}): Promise<void> {
  const saved = await args.storage.loadLiveState(args.topic);
  if (saved === null || saved.atSeq > args.lastSeq) return;
  const command = args.recover(args.state, saved.payload);
  if (command !== null)
    await args.inject(`live:recover:${args.lastSeq}`, command);
}
