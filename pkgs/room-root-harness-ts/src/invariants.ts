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
    'diagnostics' | 'persistence'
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

type TopicSnapshot = NonNullable<
  ReturnType<InMemoryRoomStorage['exportTopic']>
>;

function checkDedup({
  dedup = {},
  entries,
}: TopicSnapshot): RoomInvariantViolation | null {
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

async function checkDurableQueue(
  { key, clientStorage }: RoomClientInvariantSlot,
  room: NonNullable<RoomClientInvariantSlot['room']>
): Promise<RoomInvariantViolation | null> {
  const stored = clientStorage.loadQueued();
  const memory = room.diagnostics.pendingIds();
  const durable = (await stored).map(({ id }) => id);
  return durable.length === memory.length &&
    durable.every((id, i) => id === memory[i])
    ? null
    : {
        invariant: 'durable-queue-matches-memory',
        detail: `key=${key} durable=[${durable.join(',')}] memory=[${memory.join(',')}]`,
      };
}

async function checkClient(
  slot: RoomClientInvariantSlot
): Promise<RoomInvariantViolation | null> {
  const { crashed, room } = slot;
  if (crashed || room === null) return null;
  if ((await checkDurableQueue(slot, room)) === null) return null;
  await room.persistence.flush();
  return checkDurableQueue(slot, room);
}

type RoomUnderCheck<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
> = {
  readonly module: RoomModule<S, C, E, string>;
  readonly storage: InMemoryRoomStorage;
  readonly topic: string;
  readonly server: RoomServer<S, C, E, string>;
};

function checkServer<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>({
  module,
  storage,
  topic,
  server,
}: RoomUnderCheck<S, C, E>): RoomInvariantViolation | null {
  const stored = storage.exportTopic(topic);
  const entries = stored?.entries ?? [];
  const broken =
    checkLog(entries) ?? (stored === null ? null : checkDedup(stored));
  if (broken !== null) return broken;
  try {
    const logHash = module.hash(foldLog(module, entries));
    const liveHash = module.hash(server.getCommittedState());
    return liveHash === logHash
      ? null
      : {
          invariant: 'live-vs-log',
          detail: `live=${liveHash} log=${logHash}`,
        };
  } catch (err) {
    return {
      invariant: 'live-vs-log',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function checkRoomInvariants<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  args: RoomUnderCheck<S, C, E> & {
    readonly clients?: readonly RoomClientInvariantSlot[];
  }
): Promise<RoomInvariantViolation | null> {
  if (checkServer(args) !== null) {
    await args.server.readCommittedState();
    const broken = checkServer(args);
    if (broken !== null) return broken;
  }
  for (const client of args.clients ?? []) {
    const broken = await checkClient(client);
    if (broken !== null) return broken;
  }
  return null;
}
