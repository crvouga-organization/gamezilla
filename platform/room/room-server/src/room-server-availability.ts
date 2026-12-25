import { Assert } from '@platform/assert-shared/assert';
import type { CommitArgs } from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomEvent, RoomState } from '@platform/room-shared/types';
import type { RoomDispatch } from './room-server-dispatch';

const crash: Assert = Assert.crash();

export async function planAvailabilityCommit<
  S extends RoomState,
  Identity,
>(args: {
  readonly module: Pick<
    RoomDispatch<S, Identity>['connections'],
    'availabilityChange'
  >;
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly state: S;
  readonly available: boolean;
  readonly now: number;
  readonly lastSeq: number;
}): Promise<CommitArgs<RoomEvent> | null> {
  const change = args.module.availabilityChange?.(
    args.state,
    args.available,
    args.now
  );
  if (change === null || change === undefined) return null;
  const commandId = `availability:${String(args.now)}:${String(args.lastSeq + 1)}`;
  const existingOutcome = await args.storage.getDedupOutcome(
    args.topic,
    commandId
  );
  crash.ok(
    existingOutcome === null,
    'availability command id was already decided',
    { commandId }
  );
  return {
    actor: { id: ROOM_SERVICE_IDENTITY, clientId: 'host' },
    commandId,
    events: change.events,
    effects: change.effects ?? [],
  };
}
