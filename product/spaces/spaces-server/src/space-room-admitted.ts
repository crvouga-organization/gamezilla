import { takesPartInSpace } from '@product/permissions-shared/space-roles';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';
import type { RoomAdmittedCtx } from '@product/app-module-shared/server';
import type { RoomServicePort } from '@platform/room-shared/room-service';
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
