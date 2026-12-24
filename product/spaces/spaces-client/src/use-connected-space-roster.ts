import { useMyId } from '@product/auth-client/use-current-user';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import type { RoomActor } from '@platform/room-shared/types';
import { type Accessor, createMemo } from 'solid-js';
import { idsThroughDrops } from './ids-through-drops';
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
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const connected = useSpaceRoomStatusField('isConnected');
  const synced = useSpaceRoomStatusField('isSynced');
  const spaceId = useSpaceRoomSessionId();
  if (!useHasSpaceRoomSession())
    return createMemo(() => (connected() && synced() ? roster() : []));
  const seats = useSpaceRoomSelector(SpaceMembersRoomAttr.seats.from);
  const host = useSpaceColumn(() => spaceId() ?? '', SpaceField.hostMemberId);
  const myId = useMyId();
  const clientId = useSpaceRoomClientId();
  const people = createMemo(() => {
    const hostId = host.value();
    if (host.isLoading() || hostId === null) return [];
    if (!connected() || !synced()) {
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
  useSyncedProfiles(
    idsThroughDrops(
      () => people().map((person) => person.id),
      () => connected() && synced()
    )
  );
  return people;
}
