import type { RoomState } from '@platform/room-shared/types';
import {
  isPresentSpaceClient,
  spaceDeviceClientId,
} from '@product/spaces-device-shared/space-presence-client-id';
import type { HeldGame } from '@product/spaces-shared/game';
import { ClassroomBoard } from '@product/spaces-shared/games-room-attributes';
import {
  evaluateSpaceCloseRisk,
  type SpaceCloseRisk,
} from '@product/spaces-shared/space-close-policy';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-commands';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { useHeldGameOf } from './space-module-context';
import {
  type SpaceOpenRoomEntry,
  useOptionalSpaceOpenRooms,
} from './space-open-rooms-store';

function resolveViewerId(
  entry: SpaceOpenRoomEntry,
  state: RoomState,
  isHost: boolean,
  explicitViewerId?: string
): string | null {
  if (explicitViewerId !== undefined && explicitViewerId.length > 0) {
    return explicitViewerId;
  }
  const ownDevice = spaceDeviceClientId(entry.clientId);
  const matching = entry.room.roster
    .read()
    .find((actor) => spaceDeviceClientId(actor.clientId) === ownDevice);
  if (matching !== undefined) return matching.id;
  if (isHost) return SpaceMembersRoomAttr.hostMemberId.from(state);
  return null;
}

export function evaluateOpenRoomCloseRisk(
  entry: SpaceOpenRoomEntry | null,
  heldGameOf: (state: RoomState) => HeldGame | null,
  options: { readonly isHost: boolean; readonly viewerId?: string | undefined }
): SpaceCloseRisk {
  if (entry === null) {
    return evaluateSpaceCloseRisk({
      isHost: options.isHost,
      otherPresentMemberIds: [],
      heldGameId: null,
      hasActiveLesson: false,
      hasUnconfirmedChanges: false,
    });
  }
  const state = entry.room.state.read();
  const viewerId = resolveViewerId(
    entry,
    state,
    options.isHost,
    options.viewerId
  );
  const otherPresentMemberIds = entry.room.roster
    .read()
    .filter(
      (actor) =>
        isPresentSpaceClient(actor.clientId) &&
        (viewerId === null || actor.id !== viewerId)
    )
    .map((actor) => actor.id);
  const held = heldGameOf(state);
  const heldGameId = held === null ? null : (held.game ?? 'active');
  const hasActiveLesson = ClassroomBoard.from(state) !== null;
  const hasUnconfirmedChanges = entry.room.unconfirmed
    .read()
    .some(({ payload }) => SpaceDeviceCommand.is(payload));
  return evaluateSpaceCloseRisk({
    isHost: options.isHost,
    otherPresentMemberIds,
    heldGameId,
    hasActiveLesson,
    hasUnconfirmedChanges,
  });
}

export function useReadSpaceCloseRisk(): (
  spaceId: string,
  options: { readonly isHost: boolean; readonly viewerId?: string | undefined }
) => SpaceCloseRisk {
  const rooms = useOptionalSpaceOpenRooms();
  const heldGameOf = useHeldGameOf();
  return (spaceId, options) =>
    evaluateOpenRoomCloseRisk(
      rooms?.getEntry(spaceId) ?? null,
      heldGameOf,
      options
    );
}
