import { Assert } from '@platform/assert-shared/assert';
import { isMessageEnvelope } from '@platform/message-shared/message';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import type {
  LogEntry,
  RoomActor,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';

const crash: Assert = Assert.crash();

export function requireEvents(events: readonly RoomEvent[]): void {
  crash.ok(events.length > 0, 'handle must produce events on success');
  for (const event of events)
    crash.ok(
      isMessageEnvelope(event),
      'Tiger: room events must be Message envelopes with wire-valid type',
      { event }
    );
}

export function committedRoomEntries<E extends RoomEvent>(args: {
  readonly events: readonly E[];
  readonly base: number;
  readonly actor: RoomActor;
  readonly ts: number;
}): LogEntry<E>[] {
  requireEvents(args.events);
  return args.events.map((event, index) => ({
    seq: args.base + index + 1,
    event,
    actor: args.actor,
    ts: args.ts,
  }));
}

export function reduceCommittedEntries<S extends RoomState>(
  module: { reduce(state: S, event: RoomEvent): S },
  state: S,
  entries: readonly LogEntry[]
): S {
  let next = state;
  for (const entry of entries)
    if (!RoomCacheInvalidated.is(entry.event))
      next = module.reduce(next, entry.event);
  return next;
}
