import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import {
  spaceRoomFounded,
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@libs/spaces-shared-ts/space-withdrawal';
import type { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { OutboxConsumerCtx } from '@pkgs/outbox-shared-ts/types';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { SpaceBlockRelation } from './space-restrictions';
import { refreshSpaceRestrictions } from './space-restrictions';

type Membership = ReturnType<typeof spaceRoomMembershipChanged>['payload'];

export function registerSpaceWithdrawal(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort,
  relation: SpaceBlockRelation | null = null
): void {
  const apply = async (ctx: OutboxConsumerCtx, payload: Membership) => {
    const sent = await rooms.send(
      spaceRoomTopic(payload.spaceId),
      `space-membership:${payload.id}`,
      ApplySpaceMembership({
        memberId: payload.memberId,
        change: payload.change,
        ...(payload.by === undefined ? {} : { by: payload.by }),
      })
    );
    if (payload.change === 'joined' && relation !== null)
      await refreshSpaceRestrictions({
        tx: ctx.tx,
        rooms,
        relation,
        spaceId: payload.spaceId,
        commandId: `space-restrictions:${payload.id}`,
        sent,
      });
    if (payload.change !== 'joined')
      await rooms.disconnect(
        spaceRoomTopic(payload.spaceId),
        payload.change === 'stopped' || payload.change === 'ended'
          ? null
          : payload.memberId
      );
  };
  registry.register({
    id: 'spaces-room-founding',
    delivery: 'unshared',
    on: spaceRoomFounded,
    handler: (ctx, founded) => apply(ctx, { ...founded, change: 'joined' }),
  });
  registry.register({
    id: 'spaces-room-join',
    on: spaceRoomJoined,
    handler: (ctx, joined) => apply(ctx, { ...joined, change: 'joined' }),
  });
  registry.register({
    id: 'spaces-room-membership',
    on: spaceRoomMembershipChanged,
    handler: apply,
  });
}
