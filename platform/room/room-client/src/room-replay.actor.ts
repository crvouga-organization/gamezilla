import {
  type ActorDefinition,
  actorEntry,
  openRemoteActor,
} from '@platform/actor-shared/actor';
import type { Timers } from '@platform/clock-shared/types';
import {
  isMessageEnvelope,
  isPlainRecord,
} from '@platform/message-shared/message';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import type { ClientRoomStorage } from '@platform/room-shared/core-storage';
import { RoomEventWithheld } from '@platform/room-shared/private-events';
import type { LogEntry } from '@platform/room-shared/types';
import {
  appendCommitted,
  rebase,
  resetCommitted,
  takeUpCommands,
} from './room-client-core';
import type { StateEnv } from './room-client-wire';
import type { RoomInbox } from './room-inbox';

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

const OFFLOAD_ENTRIES = 512;

async function prepareReplay(
  entries: readonly LogEntry[],
  timers: Timers
): Promise<ReadonlySet<number>> {
  if (entries.length < OFFLOAD_ENTRIES) return new Set(replaySkips(entries));
  const skips = await remoteReplay(entries, timers).catch(() => null);
  return new Set(skips ?? replaySkips(entries));
}

async function remoteReplay(
  entries: readonly LogEntry[],
  timers: Timers
): Promise<number[] | null> {
  const actor = openRemoteActor(replay);
  if (!actor) return null;
  try {
    const timeout = timers.setTimeout(actor.stop, 1000);
    try {
      return await actor.ask(entries);
    } finally {
      timers.clearTimeout(timeout);
    }
  } finally {
    actor.stop();
  }
}

export async function restoreRoom(
  core: StateEnv['core'],
  storage: ClientRoomStorage,
  timers: Timers,
  inbox: RoomInbox | null = null
) {
  async function hydrate() {
    const { lastSeq, entries, unsaved = null } = await storage.loadCommitted();
    const atRisk = await storage.loadQueued();
    resetCommitted(core);
    if (entries.length === 0) core.lastSeq = Math.max(0, Math.floor(lastSeq));
    else {
      const restored =
        entries.length >= OFFLOAD_ENTRIES
          ? await inbox?.restore(entries).catch(() => undefined)
          : undefined;
      if (restored) appendCommitted(core, entries, undefined, restored);
      else {
        const skips = inbox
          ? new Set(replaySkips(entries))
          : await prepareReplay(entries, timers);
        appendCommitted(core, entries, skips);
      }
    }
    takeUpCommands(core, { atRisk, unsaved });
    rebase(core);
  }
  try {
    await hydrate();
  } catch {
    inbox?.reset();
    try {
      await storage.resetCommitted();
      await hydrate();
    } catch {
      inbox?.reset();
      resetCommitted(core);
      core.queue.length = 0;
      rebase(core);
    }
  }
}
