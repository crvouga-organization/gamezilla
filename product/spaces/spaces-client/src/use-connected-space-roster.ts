import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import type { RoomActor } from '@platform/room-shared/types';
import { useMyId } from '@product/auth-client/use-current-user';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { type Accessor, createMemo } from 'solid-js';
import { idsThroughDrops, useRosterThroughDrops } from './ids-through-drops';
import {
  useHasSpaceRoomSession,
  useSpaceRoomClientId,
  useSpaceRoomSessionId,
} from './space-room-context';
import { SpaceField, useSpaceColumn } from './use-space-column';
import {
  SPACE_ROOM_NAME,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from './use-space-room-selector';

export function useConnectedSpaceRoster(): Accessor<readonly RoomActor[]> {
  const connections = useNamedRoomRoster(SPACE_ROOM_NAME);
  const connected = useSpaceRoomStatusField('isConnected');
  const synced = useSpaceRoomStatusField('isSynced');
  const live = () => connected() && synced();
  const spaceId = useSpaceRoomSessionId();
  if (!useHasSpaceRoomSession())
    return createMemo(() => (live() ? connections() : []));
  const seats = useSpaceRoomSelector(SpaceMembersRoomAttr.seats.from);
  const host = useSpaceColumn(() => spaceId() ?? '', SpaceField.hostMemberId);
  const roster = useRosterThroughDrops({
    roster: connections,
    seats,
    hostId: host.value,
    live,
  });
  const myId = useMyId();
  const clientId = useSpaceRoomClientId();
  const people = createMemo(() => {
    const hostId = host.value();
    if (host.isLoading() || hostId === null) return [];
    if (!live()) {
      const client = clientId();
      return hostId === myId() && client !== null
        ? [{ id: hostId, clientId: client }]
        : [];
    }
    if (!roster().some((actor) => actor.id === hostId)) return [];
    return roster().filter(
      (actor) =>
        isViewingSpaceClient(actor.clientId) &&
        (actor.id === hostId || Object.hasOwn(seats(), actor.id))
    );
  });
  const ids = idsThroughDrops(() => people().map((person) => person.id), live);
  // The ownProfile session query already follows the viewer.
  useSyncedProfiles(() => ids().filter((id) => id !== myId()));
  return people;
}
