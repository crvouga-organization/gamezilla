import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import type { RoomIdentityErasure } from '@platform/room-shared/room-service';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { LogEntry } from '@platform/room-shared/types';

export async function eraseRoomIdentity(args: {
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly erasure: RoomIdentityErasure;
  readonly now: number;
  readonly tip: () => Promise<number>;
  readonly committed: (entry: LogEntry) => Promise<void>;
}): Promise<void> {
  const commandId = `erasure:${args.erasure.replacement}`;
  const tip = await args.tip();
  if (tip === 0) return;
  if ((await args.storage.getDedupOutcome(args.topic, commandId)) !== null)
    return;
  const entry: LogEntry = {
    seq: tip + 1,
    event: RoomCacheInvalidated({}),
    ts: args.now,
    actor: { id: ROOM_SERVICE_IDENTITY, clientId: 'service' },
  };
  await args.storage.eraseIdentity(args.topic, args.erasure, {
    commandId,
    entry,
  });
  await args.committed(entry);
}
