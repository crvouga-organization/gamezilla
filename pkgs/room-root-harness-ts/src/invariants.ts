import type { InMemoryClientStorage } from '@pkgs/room-adapter-memory-shared-ts/client-storage';
import type { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import type { RoomClient } from '@pkgs/room-root-client-ts/room-client';
import type { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import { canonicalRoomJson } from '@pkgs/room-root-shared-ts/hash-room-state';
import type { TigerInvariant } from '@pkgs/room-root-shared-ts/tiger-invariants';
import type {
  LogEntry,
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import { foldLog } from './wait-for-idle';

export type RoomInvariantViolation = {
  readonly invariant: TigerInvariant;
  readonly detail: string;
};

export type RoomClientInvariantSlot = {
  readonly key: string;
  readonly room: Pick<
    RoomClient<RoomState, RoomCommandPayload, RoomEvent, string>,
    'diagnostics'
  > | null;
  readonly clientStorage: InMemoryClientStorage;
  readonly crashed: boolean;
};

function checkLog(entries: readonly LogEntry[]): RoomInvariantViolation | null {
  let expected = 1;
  for (const entry of entries) {
    if (entry.seq !== expected)
      return {
        invariant: 'log-seq-contiguity',
        detail: `expect ${expected} got ${entry.seq}`,
      };
    expected += 1;
  }
  return null;
}

function checkDedup(
  storage: InMemoryRoomStorage,
  topic: string,
  entries: readonly LogEntry[]
): RoomInvariantViolation | null {
  const dedup = storage.exportTopic(topic)?.dedup;
  if (!dedup) return null;
  for (const [commandId, outcome] of Object.entries(dedup)) {
    if (outcome.kind !== 'committed') continue;
    for (const entry of outcome.entries) {
      const live = entries[entry.seq - 1];
      if (
        !live ||
        (live !== entry && canonicalRoomJson(live) !== canonicalRoomJson(entry))
      )
        return {
          invariant: 'command-id-dedup-stable',
          detail: `commandId=${commandId} seq=${entry.seq} ${live ? 'differs from' : 'missing from'} log`,
        };
    }
  }
  return null;
}

export async function checkDurableQueueMatchesMemory(
  slots: readonly RoomClientInvariantSlot[]
): Promise<RoomInvariantViolation | null> {
  for (const slot of slots) {
    if (slot.crashed || slot.room === null) continue;
    const durable = await slot.clientStorage.loadQueued();
    const memory = slot.room.diagnostics.pendingIds();
    const durableIds = durable.map((q) => q.id);
    if (
      durableIds.length !== memory.length ||
      durableIds.some((id, i) => id !== memory[i])
    ) {
      return {
        invariant: 'durable-queue-matches-memory',
        detail: `key=${slot.key} durable=[${durableIds.join(',')}] memory=[${memory.join(',')}]`,
      };
    }
  }
  return null;
}

export async function checkRoomInvariants<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(args: {
  readonly module: RoomModule<S, C, E, string>;
  readonly storage: InMemoryRoomStorage;
  readonly topic: string;
  readonly server: RoomServer<S, C, E, string>;
  readonly seed: bigint;
  readonly clients?: readonly RoomClientInvariantSlot[];
}): Promise<RoomInvariantViolation | null> {
  const entries = await args.storage.loadEventsAfter(args.topic, 0);
  const contig = checkLog(entries);
  if (contig !== null) return contig;

  const dedup = checkDedup(args.storage, args.topic, entries);
  if (dedup !== null) return dedup;

  if (args.clients !== undefined) {
    const queue = await checkDurableQueueMatchesMemory(args.clients);
    if (queue !== null) return queue;
  }

  try {
    const logHash = args.module.hash(foldLog(args.module, entries));
    const liveHash = args.module.hash(args.server.getCommittedState());
    if (liveHash !== logHash) {
      return {
        invariant: 'live-vs-log',
        detail: `live=${liveHash} log=${logHash}`,
      };
    }
  } catch (err) {
    return {
      invariant: 'live-vs-log',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  return null;
}
