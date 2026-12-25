import {
  type ActorDefinition,
  actorEntry,
  openActor,
} from '@platform/async-shared/actor';
import type { Timers } from '@platform/clock-shared/types';
import {
  isMessageEnvelope,
  isPlainRecord,
} from '@platform/message-shared/message';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import { RoomEventWithheld } from '@platform/room-shared/private-events';
import type { LogEntry } from '@platform/room-shared/types';

// Only the sparse set of non-reducing offsets crosses back. Application
// reducers and optimistic effects remain on the owning RoomClient.
function replaySkips(entries: readonly unknown[]): number[] {
  const skips: number[] = [];
  for (const [index, entry] of entries.entries()) {
    if (!isPlainRecord(entry) || !isMessageEnvelope(entry['event']))
      throw new Error(
        'persisted committed entry must carry a valid message envelope'
      );
    if (entry['seq'] !== index + 1)
      throw new Error('persisted committed log must be contiguous from seq 1');
    if (
      RoomCacheInvalidated.is(entry['event']) ||
      RoomEventWithheld.is(entry['event'])
    )
      skips.push(index);
  }
  return skips;
}

const replay: ActorDefinition<readonly unknown[], number[]> = {
  name: 'room-replay',
  input: Array.isArray,
  output: (value): value is number[] =>
    Array.isArray(value) &&
    value.every(
      (index) =>
        typeof index === 'number' && Number.isSafeInteger(index) && index >= 0
    ),
  create: () => replaySkips,
};
export default actorEntry(replay);

export async function prepareReplay(
  entries: readonly LogEntry[],
  timers: Timers
): Promise<ReadonlySet<number>> {
  if (entries.length < 512) return new Set(replaySkips(entries));
  try {
    const actor = openActor(replay);
    try {
      if (actor.remote) {
        const timeout = timers.setTimeout(actor.stop, 1000);
        try {
          return new Set(await actor.ask(entries));
        } finally {
          timers.clearTimeout(timeout);
        }
      }
    } finally {
      actor.stop();
    }
  } catch {
    // Validate again locally before allowing recovery to erase a corrupt log.
  }
  return new Set(replaySkips(entries));
}
