import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { RoomAdmittedCtx } from '@product/app-module-shared/server';
import { takesPartInSpace } from '@product/permissions-shared/space-roles';
import { readSpaceMembership } from '@product/space-membership-shared/stored-space-presence';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';
import { spaceIdOf } from './space-room-grants';
import { memberSeatRevision } from './space-seat-revision';

export function tellRoomOfAdmittedSeat(
  rooms: Pick<RoomServicePort, 'send'>
): (ctx: RoomAdmittedCtx) => Promise<void> {
  return async ({ db, topic, actor, grants }) => {
    const spaceId = spaceIdOf(topic);
    if (spaceId === null || !takesPartInSpace(grants)) return;
    const { memberId } = actor;
    const seat = await readSpaceMembership(db, spaceId, actor);
    if (seat === undefined || seat.joined_id === null) return;
    const revision = memberSeatRevision(seat.departures ?? 0);
    await rooms.send(
      spaceRoomTopic(spaceId),
      `space-seat-seen:${memberId}:${String(revision)}`,
      ApplySpaceMembership({ memberId, change: 'joined', revision })
    );
  };
}
