import { groupRosterByParticipant } from '@pkgs/collab-root-shared-ts/group-roster';
import { type Accessor, createMemo } from 'solid-js';
import { useSpaceRoomClientId } from './space-room-context';
import { useConnectedSpaceRoster } from './use-connected-space-roster';
import { useSpacePeople } from './use-space-people';

export function useSpaceParticipants(): Accessor<
  ReturnType<typeof groupRosterByParticipant>
> {
  const roster = useConnectedSpaceRoster();
  const selfClientId = useSpaceRoomClientId();
  return createMemo(() => groupRosterByParticipant(roster(), selfClientId()));
}

export function useSpacePresenceFaces(
  participants: ReturnType<typeof useSpaceParticipants>
) {
  const people = useSpacePeople(() =>
    participants().map((person) => person.id)
  );
  return createMemo(() =>
    participants().map(({ id, clients }) => ({
      id,
      deviceCount: new Set(clients.map((client) => client.clientId)).size,
      person: people().find((person) => person.id === id) ?? null,
    }))
  );
}
