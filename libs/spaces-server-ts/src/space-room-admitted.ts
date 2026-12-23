import { takesPartInSpace } from '@libs/permissions-shared-ts/space-roles';
import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import type { RoomAdmittedCtx } from '@libs/sub-shared-ts/server';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { spaceIdOf } from './space-room-grants';
import { membershipNow } from './space-seat-revision';

export function tellRoomOfAdmittedSeat(
  rooms: RoomServicePort
): (ctx: RoomAdmittedCtx) => Promise<void> {
  return async ({ db, topic, actor, grants }) => {
    const spaceId = spaceIdOf(topic);
    if (spaceId === null || !takesPartInSpace(grants)) return;
    const { memberId } = actor;
    const { isMember, revision } = await membershipNow(db, {
      spaceId,
      memberId,
    });
    if (!isMember) return;
    await rooms.send(
      spaceRoomTopic(spaceId),
      `space-seat-seen:${memberId}:${String(revision)}`,
      ApplySpaceMembership({ memberId, change: 'joined', revision })
    );
  };
}
