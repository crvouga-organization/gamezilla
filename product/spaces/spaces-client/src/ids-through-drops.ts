import type { RoomActor } from '@platform/room-shared/types';
import type { SpaceSeatsMap } from '@product/spaces-shared/space-members-messages';
import { type Accessor, createMemo } from 'solid-js';
import { useConfirmedAbsences } from './use-confirmed-host-absence';

export function idsThroughDrops(
  ids: Accessor<readonly string[]>,
  live: Accessor<boolean>
): Accessor<readonly string[]> {
  return createMemo<readonly string[]>((known) =>
    live() ? ids() : (known ?? [])
  );
}

export function useRosterThroughDrops(input: {
  readonly roster: Accessor<readonly RoomActor[]>;
  readonly seats: Accessor<SpaceSeatsMap>;
  readonly hostId: Accessor<string | null>;
  readonly live: Accessor<boolean>;
}): Accessor<readonly RoomActor[]> {
  const missing = createMemo(() => {
    if (!input.live()) return [];
    const here = new Set(input.roster().map((actor) => actor.id));
    return Object.keys(input.seats()).filter((id) => !here.has(id));
  });
  const missed = useConfirmedAbsences(missing, input.hostId);
  return createMemo<readonly RoomActor[]>((before = []) => {
    const now = input.roster();
    const dropped = new Set(missing());
    for (const id of missed()) dropped.delete(id);
    const held = before.filter((actor) => dropped.has(actor.id));
    return held.length > 0 ? [...now, ...held] : now;
  });
}
