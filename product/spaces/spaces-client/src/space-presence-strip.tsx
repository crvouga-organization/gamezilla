import { groupRosterByParticipant } from '@platform/collab-shared/group-roster';
import type { RoomActor } from '@platform/room-shared/types';
import { type Accessor, createMemo } from 'solid-js';
import type { SpacePresenceFace } from './space-presence-strip-view';
import { useSpaceRoomClientId } from './space-room-context';
import { useConnectedSpaceRoster } from './use-connected-space-roster';
import { useSpacePeople } from './use-space-people';

export function useSpaceParticipants(): Accessor<readonly RoomActor[]> {
  const roster = useConnectedSpaceRoster();
  const selfClientId = useSpaceRoomClientId();
  return createMemo(() =>
    groupRosterByParticipant(roster(), selfClientId()).flatMap((participant) =>
      participant.clients.slice(0, 1)
    )
  );
}

export function useSpacePresenceFaces(
  clients: ReturnType<typeof useSpaceParticipants>
): () => readonly SpacePresenceFace[] {
  const people = useSpacePeople(() => clients().map((client) => client.id));
  return createMemo((): readonly SpacePresenceFace[] => {
    const byId = new Map(people().map((person) => [person.id, person]));
    return clients().map((actor) => ({
      actor,
      person: byId.get(actor.id) ?? null,
    }));
  });
}
